import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, logActivity, nextServiceDeskNumber } from '../db/index.js';
import { publicSoftwareRequest } from '../lib/serialize.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ROLES, SOFTWARE_STATUS } from '../lib/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.join(__dirname, '..', '..', 'uploads', 'software');
fs.mkdirSync(uploadsDir, { recursive: true });
const upload = multer({ dest: uploadsDir, limits: { fileSize: 10 * 1024 * 1024, files: 3 } });

export const softwareRouter = Router();
softwareRouter.use(requireAuth);
softwareRouter.use(requireRole(ROLES.EMPLOYEE, ROLES.NETWORK_ADMIN));

function findByRequestNo(requestNo) {
  return db.prepare('SELECT * FROM syn_software_request WHERE request_no = ?').get(requestNo);
}

function withAttachments(row) {
  if (!row) return null;
  const attachments = db
    .prepare('SELECT * FROM syn_software_attachment WHERE request_id = ? ORDER BY attachment_id ASC')
    .all(row.request_id);
  return publicSoftwareRequest(row, attachments);
}

softwareRouter.get('/', (req, res) => {
  let rows;
  if (req.user.role === ROLES.EMPLOYEE) {
    rows = db.prepare('SELECT * FROM syn_software_request WHERE party_id = ? ORDER BY request_id DESC').all(req.user.id);
  } else if (req.user.is_primary_admin) {
    rows = db.prepare('SELECT * FROM syn_software_request ORDER BY request_id DESC').all();
  } else {
    rows = db
      .prepare(
        'SELECT * FROM syn_software_request WHERE assigned_approver_party_id IS NULL OR assigned_approver_party_id = ? ORDER BY request_id DESC'
      )
      .all(req.user.id);
  }
  res.json({ requests: rows.map(withAttachments) });
});

// Network Admin can also file a software request — for themself, or on
// behalf of an employee via onBehalfOfId.
softwareRouter.post('/', requireRole(ROLES.EMPLOYEE, ROLES.NETWORK_ADMIN), upload.array('photos', 3), (req, res) => {
  const { softwareName, justification, estimatedCost, onBehalfOfId } = req.body || {};
  if (!softwareName?.trim() || !justification?.trim()) {
    return res.status(400).json({ error: 'softwareName and justification are required' });
  }

  let partyId = req.user.id;
  let partyName = req.user.name;
  if (req.user.role === ROLES.NETWORK_ADMIN && onBehalfOfId) {
    const employee = db.prepare("SELECT id, name FROM rct_users WHERE id = ? AND role = 'RCT_EMPLOYEE'").get(onBehalfOfId);
    if (!employee) return res.status(400).json({ error: 'Unknown employee' });
    partyId = employee.id;
    partyName = employee.name;
  }

  const createdAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const info = db
    .prepare(
      `INSERT INTO syn_software_request
        (request_no, party_id, party_name, software_name, justification, estimated_cost, status_id, created_date)
       VALUES ('', ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      partyId,
      partyName,
      softwareName.trim(),
      justification.trim(),
      estimatedCost ? Number(estimatedCost) : null,
      SOFTWARE_STATUS.REQUESTED,
      createdAt
    );

  const requestNo = `SD-${nextServiceDeskNumber()}`;
  db.prepare('UPDATE syn_software_request SET request_no = ? WHERE request_id = ?').run(requestNo, info.lastInsertRowid);

  if (req.files?.length) {
    const insertAttachment = db.prepare(
      'INSERT INTO syn_software_attachment (request_id, photo_filename, original_name, uploaded_date) VALUES (?, ?, ?, ?)'
    );
    for (const file of req.files) {
      insertAttachment.run(info.lastInsertRowid, file.filename, file.originalname, new Date().toISOString());
    }
  }

  const onBehalf = req.user.role === ROLES.NETWORK_ADMIN && partyId !== req.user.id;
  logActivity(
    onBehalf
      ? `New software request <b>${requestNo}</b> (${softwareName.trim()}) submitted on behalf of <b>${partyName}</b>.`
      : `New software request <b>${requestNo}</b> (${softwareName.trim()}) submitted.`,
    req.user
  );

  res.status(201).json({ request: withAttachments(findByRequestNo(requestNo)) });
});

softwareRouter.get('/:requestNo/attachments/:filename', (req, res) => {
  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (req.user.role === ROLES.EMPLOYEE && request.party_id !== req.user.id) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const photo = db
    .prepare('SELECT * FROM syn_software_attachment WHERE request_id = ? AND photo_filename = ?')
    .get(request.request_id, req.params.filename);
  if (!photo) return res.status(404).json({ error: 'Photo not found' });
  res.sendFile(path.join(uploadsDir, photo.photo_filename));
});

// Money-related requests must be assigned to a specific Network Admin before
// anyone can approve/decline them — that person becomes the one accountable
// for the spend decision. Free requests (no estimated cost) skip this
// entirely: any admin can approve, install, and close in one step.
function hasCost(request) {
  return request.estimated_cost != null && request.estimated_cost > 0;
}

function requireAssignee(request, req, res) {
  if (!hasCost(request)) return true;
  if (request.assigned_approver_party_id !== req.user.id) {
    res.status(403).json({
      error: request.assigned_approver_party_name
        ? `This request is assigned to ${request.assigned_approver_party_name} — only they can decide it.`
        : 'Assign this request to a Network Admin before it can be approved or declined.',
    });
    return false;
  }
  return true;
}

softwareRouter.post('/:requestNo/assign', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { approverId } = req.body || {};
  if (!approverId) return res.status(400).json({ error: 'approverId is required' });

  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (request.status_id !== SOFTWARE_STATUS.REQUESTED) return res.status(409).json({ error: 'Request already decided' });

  const approver = db.prepare("SELECT id, name FROM rct_users WHERE id = ? AND role = 'RCT_NETWORK_ADMIN'").get(approverId);
  if (!approver) return res.status(400).json({ error: 'Unknown Network Admin' });

  db.prepare('UPDATE syn_software_request SET assigned_approver_party_id = ?, assigned_approver_party_name = ? WHERE request_id = ?').run(
    approver.id,
    approver.name,
    request.request_id
  );
  logActivity(`<b>${request.request_no}</b> (${request.software_name}) assigned to <b>${approver.name}</b> for approval.`, req.user);

  res.json({ request: withAttachments(findByRequestNo(req.params.requestNo)) });
});

softwareRouter.post('/:requestNo/approve', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (request.status_id !== SOFTWARE_STATUS.REQUESTED) return res.status(409).json({ error: 'Request already decided' });
  if (!requireAssignee(request, req, res)) return;

  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  if (hasCost(request)) {
    db.prepare(
      'UPDATE syn_software_request SET status_id = ?, decided_by_party_id = ?, decided_by_party_name = ?, decided_date = ? WHERE request_id = ?'
    ).run(SOFTWARE_STATUS.APPROVED, req.user.id, req.user.name, now, request.request_id);
    logActivity(`<b>${request.request_no}</b> (${request.software_name}) approved by <b>${req.user.name}</b>.`, req.user);
  } else {
    // No cost involved — approve, install, and close in one step. Still
    // attribute it to whoever acted, so it stays out of other admins' lists.
    db.prepare(
      'UPDATE syn_software_request SET status_id = ?, decided_by_party_id = ?, decided_by_party_name = ?, decided_date = ?, provisioned_date = ?, assigned_approver_party_id = ?, assigned_approver_party_name = ? WHERE request_id = ?'
    ).run(SOFTWARE_STATUS.PROVISIONED, req.user.id, req.user.name, now, now, req.user.id, req.user.name, request.request_id);
    logActivity(`<b>${request.request_no}</b> (${request.software_name}) approved and installed by <b>${req.user.name}</b> — no cost involved.`, req.user);
  }

  res.json({ request: withAttachments(findByRequestNo(req.params.requestNo)) });
});

softwareRouter.post('/:requestNo/decline', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { reason } = req.body || {};
  if (!reason?.trim()) return res.status(400).json({ error: 'A reason is required' });

  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (request.status_id !== SOFTWARE_STATUS.REQUESTED) return res.status(409).json({ error: 'Request already decided' });
  if (!requireAssignee(request, req, res)) return;

  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  db.prepare(
    'UPDATE syn_software_request SET status_id = ?, decided_by_party_id = ?, decided_by_party_name = ?, decided_date = ?, decline_reason = ? WHERE request_id = ?'
  ).run(SOFTWARE_STATUS.DECLINED, req.user.id, req.user.name, now, reason.trim(), request.request_id);
  logActivity(`<b>${request.request_no}</b> (${request.software_name}) declined.`, req.user);

  res.json({ request: withAttachments(findByRequestNo(req.params.requestNo)) });
});

softwareRouter.post('/:requestNo/provision', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (request.status_id !== SOFTWARE_STATUS.APPROVED) return res.status(409).json({ error: 'Request must be approved first' });

  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  db.prepare('UPDATE syn_software_request SET status_id = ?, provisioned_date = ? WHERE request_id = ?').run(
    SOFTWARE_STATUS.PROVISIONED,
    now,
    request.request_id
  );
  logActivity(`<b>${request.request_no}</b> (${request.software_name}) provisioned.`, req.user);

  res.json({ request: withAttachments(findByRequestNo(req.params.requestNo)) });
});
