import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, logActivity, nextServiceDeskNumber } from '../db/index.js';
import { publicComplaint, publicComment } from '../lib/serialize.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ROLES, COMPLAINT_STATUS, COMPLAINT_STEP_INDEX, COMPLAINT_TERMINAL, SLA_PAUSE_STATUSES } from '../lib/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.join(__dirname, '..', '..', 'uploads', 'tickets');
fs.mkdirSync(uploadsDir, { recursive: true });
const upload = multer({ dest: uploadsDir, limits: { fileSize: 10 * 1024 * 1024, files: 3 } });

export const complaintsRouter = Router();
complaintsRouter.use(requireAuth);

function findByTicketNo(ticketNo) {
  return db.prepare('SELECT * FROM syn_service_desk_ticket WHERE ticket_no = ?').get(ticketNo);
}

function withAttachments(row) {
  if (!row) return null;
  const attachments = db
    .prepare('SELECT * FROM syn_ticket_attachment WHERE ticket_id = ? ORDER BY attachment_id ASC')
    .all(row.ticket_id);
  return publicComplaint(row, attachments);
}

function addLog(ticketId, event) {
  db.prepare('INSERT INTO syn_ticket_status_history (ticket_id, event_date, event_text) VALUES (?, ?, ?)').run(
    ticketId,
    new Date().toISOString(),
    event
  );
}

function addComment(ticketId, user, body) {
  db.prepare(
    'INSERT INTO syn_ticket_comment (ticket_id, author_party_id, author_party_name, author_role_id, comment_text, created_date) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(ticketId, user.id, user.name, user.role, body, new Date().toISOString());
}

function setStatus(ticket, status, extra = {}) {
  const now = new Date();
  const fields = ['status_id = ?', 'step_index = ?', 'last_updated_date = ?'];
  const params = [status, COMPLAINT_STEP_INDEX[status], now.toISOString()];
  if (extra.vendorName !== undefined) {
    fields.push('vendor_name = ?');
    params.push(extra.vendorName);
  }
  if (extra.costAmount !== undefined) {
    fields.push('cost_amount = ?');
    params.push(extra.costAmount);
  }
  if (extra.resolvedAtL1 !== undefined) {
    fields.push('resolved_at_l1 = ?');
    params.push(extra.resolvedAtL1 ? 1 : 0);
  }
  // Attribute whichever Network Admin took this action as the ticket's owner —
  // not just formal cost-approval assignment — so a non-primary admin's queue
  // only shows tickets that are unassigned, assigned to them, or that they
  // themselves have already triaged/actioned (see GET / below).
  if (extra.owner !== undefined) {
    fields.push('assigned_approver_party_id = ?', 'assigned_approver_party_name = ?');
    params.push(extra.owner.id, extra.owner.name);
  }

  // SLA clock bookkeeping: pause while blocked on someone else's decision
  // (cost/replacement/reassignment approval, parts delay), resume otherwise.
  const wasPaused = SLA_PAUSE_STATUSES.has(ticket.status_id);
  const willBePaused = SLA_PAUSE_STATUSES.has(status);
  if (!wasPaused && willBePaused) {
    fields.push('pause_started_date = ?');
    params.push(now.toISOString());
  } else if (wasPaused && !willBePaused) {
    const pausedSince = new Date(ticket.pause_started_date || now);
    const addedMs = Math.max(0, now.getTime() - pausedSince.getTime());
    fields.push('paused_ms = ?', 'pause_started_date = NULL');
    params.push((ticket.paused_ms || 0) + addedMs);
  }

  params.push(ticket.ticket_id);
  db.prepare(`UPDATE syn_service_desk_ticket SET ${fields.join(', ')} WHERE ticket_id = ?`).run(...params);
}

// Non-primary Network Admins (e.g. Accountant) only see a ticket if it's
// unassigned, formally assigned to them (cost approval), or they're the one
// who last triaged/actioned it (resolve-l1/escalate/reject/reassign/
// replacement decision — see the `owner` extra passed into setStatus above).
// Same rule as software.routes.js's GET / for Software Requests.
function isHiddenFromAdmin(ticket, user) {
  return ticket.assigned_approver_party_id != null && ticket.assigned_approver_party_id !== user.id;
}

function canView(ticket, user) {
  return (
    (user.role === ROLES.NETWORK_ADMIN && (user.is_primary_admin || !isHiddenFromAdmin(ticket, user))) ||
    (user.role === ROLES.EMPLOYEE && ticket.party_id === user.id) ||
    (user.role === ROLES.VENDOR && ticket.vendor_name === user.vendor_name)
  );
}

// Shared guard for every vendor-initiated transition: ticket must exist,
// not already be closed, and be assigned to the calling vendor.
function loadForVendorAction(req, res) {
  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) {
    res.status(404).json({ error: 'Not found' });
    return null;
  }
  if (COMPLAINT_TERMINAL.has(ticket.status_id)) {
    res.status(409).json({ error: 'Ticket is already closed' });
    return null;
  }
  if (ticket.vendor_name !== req.user.vendor_name) {
    res.status(403).json({ error: 'Not assigned to your vendor queue' });
    return null;
  }
  return ticket;
}

function loadForAdminAction(req, res, expectedStatus) {
  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) {
    res.status(404).json({ error: 'Not found' });
    return null;
  }
  if (expectedStatus && ticket.status_id !== expectedStatus) {
    res.status(409).json({ error: `Ticket is not in "${expectedStatus}"` });
    return null;
  }
  return ticket;
}

complaintsRouter.get('/', (req, res) => {
  const { role, id, vendor_name: vendorName } = req.user;
  let rows;
  if (role === ROLES.EMPLOYEE) {
    rows = db.prepare('SELECT * FROM syn_service_desk_ticket WHERE party_id = ? ORDER BY ticket_id DESC').all(id);
  } else if (role === ROLES.VENDOR) {
    rows = vendorName
      ? db.prepare('SELECT * FROM syn_service_desk_ticket WHERE vendor_name = ? ORDER BY ticket_id DESC').all(vendorName)
      : [];
  } else {
    rows = db.prepare('SELECT * FROM syn_service_desk_ticket ORDER BY ticket_id DESC').all();
    if (!req.user.is_primary_admin) rows = rows.filter((t) => !isHiddenFromAdmin(t, req.user));
  }
  res.json({ complaints: rows.map(withAttachments) });
});

complaintsRouter.get('/:ticketNo/log', (req, res) => {
  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  if (!canView(ticket, req.user)) return res.status(403).json({ error: 'Forbidden' });

  const log = db
    .prepare('SELECT event_date AS ts, event_text AS event FROM syn_ticket_status_history WHERE ticket_id = ? ORDER BY history_id ASC')
    .all(ticket.ticket_id);
  res.json({ log });
});

complaintsRouter.get('/:ticketNo/comments', (req, res) => {
  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  if (!canView(ticket, req.user)) return res.status(403).json({ error: 'Forbidden' });

  const comments = db
    .prepare('SELECT * FROM syn_ticket_comment WHERE ticket_id = ? ORDER BY comment_id ASC')
    .all(ticket.ticket_id);
  res.json({ comments: comments.map(publicComment) });
});

complaintsRouter.post('/:ticketNo/comments', requireRole(ROLES.VENDOR, ROLES.NETWORK_ADMIN), (req, res) => {
  const { body } = req.body || {};
  if (!body?.trim()) return res.status(400).json({ error: 'Comment body is required' });

  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  if (!canView(ticket, req.user)) return res.status(403).json({ error: 'Forbidden' });

  addComment(ticket.ticket_id, req.user, body.trim());
  const comments = db
    .prepare('SELECT * FROM syn_ticket_comment WHERE ticket_id = ? ORDER BY comment_id ASC')
    .all(ticket.ticket_id);
  res.status(201).json({ comments: comments.map(publicComment) });
});

// Network Admin can also log a ticket — for themself, or on behalf of an
// employee (e.g. reported over phone/in person) via onBehalfOfId.
complaintsRouter.post('/', requireRole(ROLES.EMPLOYEE, ROLES.NETWORK_ADMIN), upload.array('photos', 3), (req, res) => {
  const { serial, category, severity, description, onBehalfOfId } = req.body || {};
  if (!category || !severity) return res.status(400).json({ error: 'category and severity are required' });

  let partyId = req.user.id;
  let partyName = req.user.name;
  if (req.user.role === ROLES.NETWORK_ADMIN && onBehalfOfId) {
    const employee = db.prepare("SELECT id, name FROM rct_users WHERE id = ? AND role = 'RCT_EMPLOYEE'").get(onBehalfOfId);
    if (!employee) return res.status(400).json({ error: 'Unknown employee' });
    partyId = employee.id;
    partyName = employee.name;
  }

  const now = new Date();
  const loggedAt = now.toISOString().slice(0, 16).replace('T', ' ');
  const info = db
    .prepare(
      `INSERT INTO syn_service_desk_ticket
        (ticket_no, party_id, party_name, asset_serial, category, severity_id, description, status_id, step_index, resolved_at_l1, vendor_name, logged_date, last_updated_date)
       VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`
    )
    .run(
      partyId,
      partyName,
      serial?.trim() || 'UNSPECIFIED-SERIAL',
      category,
      severity,
      description?.trim() || 'No description provided.',
      COMPLAINT_STATUS.LOGGED,
      COMPLAINT_STEP_INDEX[COMPLAINT_STATUS.LOGGED],
      loggedAt,
      now.toISOString()
    );

  const ticketNo = `SD-${nextServiceDeskNumber()}`;
  db.prepare('UPDATE syn_service_desk_ticket SET ticket_no = ? WHERE ticket_id = ?').run(ticketNo, info.lastInsertRowid);

  if (req.files?.length) {
    const insertAttachment = db.prepare(
      'INSERT INTO syn_ticket_attachment (ticket_id, photo_filename, original_name, uploaded_date) VALUES (?, ?, ?, ?)'
    );
    for (const file of req.files) {
      insertAttachment.run(info.lastInsertRowid, file.filename, file.originalname, now.toISOString());
    }
  }

  const onBehalf = req.user.role === ROLES.NETWORK_ADMIN && partyId !== req.user.id;
  addLog(info.lastInsertRowid, onBehalf ? `Complaint logged by Network Admin on behalf of ${partyName}.` : 'Complaint logged.');
  logActivity(
    onBehalf
      ? `New complaint <b>${ticketNo}</b> logged on behalf of <b>${partyName}</b> (${category}, ${severity}).`
      : `New complaint <b>${ticketNo}</b> logged (${category}, ${severity}).`,
    req.user
  );

  res.status(201).json({ complaint: withAttachments(findByTicketNo(ticketNo)) });
});

complaintsRouter.get('/:ticketNo/attachments/:filename', (req, res) => {
  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  if (!canView(ticket, req.user)) return res.status(403).json({ error: 'Forbidden' });

  const photo = db
    .prepare('SELECT * FROM syn_ticket_attachment WHERE ticket_id = ? AND photo_filename = ?')
    .get(ticket.ticket_id, req.params.filename);
  if (!photo) return res.status(404).json({ error: 'Photo not found' });
  res.sendFile(path.join(uploadsDir, photo.photo_filename));
});

// ---------------------------------------------------------------------------
// Network Admin: triage (from Logged / L1 Review)
// ---------------------------------------------------------------------------

complaintsRouter.post('/:ticketNo/resolve-l1', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  if (COMPLAINT_TERMINAL.has(ticket.status_id)) return res.status(409).json({ error: 'Ticket is already closed' });

  setStatus(ticket, COMPLAINT_STATUS.RESOLVED, { resolvedAtL1: true, owner: { id: req.user.id, name: req.user.name } });
  addLog(ticket.ticket_id, 'Resolved directly by Network Admin.');
  logActivity(`<b>${ticket.ticket_no}</b> resolved by Network Admin.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/escalate', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { vendor } = req.body || {};
  if (!vendor) return res.status(400).json({ error: 'vendor is required' });

  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  if (COMPLAINT_TERMINAL.has(ticket.status_id)) return res.status(409).json({ error: 'Ticket is already closed' });

  setStatus(ticket, COMPLAINT_STATUS.VENDOR_ASSIGNED, { vendorName: vendor, owner: { id: req.user.id, name: req.user.name } });
  addLog(ticket.ticket_id, `Escalated to vendor — assigned to ${vendor}.`);
  logActivity(`<b>${ticket.ticket_no}</b> escalated to <b>${vendor}</b>.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/reject', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { reason } = req.body || {};
  if (!reason?.trim()) return res.status(400).json({ error: 'A reason is required to reject a ticket' });

  const ticket = findByTicketNo(req.params.ticketNo);
  if (!ticket) return res.status(404).json({ error: 'Not found' });
  if (![COMPLAINT_STATUS.LOGGED, COMPLAINT_STATUS.L1_REVIEW].includes(ticket.status_id)) {
    return res.status(409).json({ error: 'Only tickets still in triage can be rejected' });
  }

  setStatus(ticket, COMPLAINT_STATUS.REJECTED, { owner: { id: req.user.id, name: req.user.name } });
  addLog(ticket.ticket_id, `Rejected by Network Admin — ${reason.trim()}`);
  addComment(ticket.ticket_id, req.user, reason.trim());
  logActivity(`<b>${ticket.ticket_no}</b> rejected by Network Admin.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

// ---------------------------------------------------------------------------
// Vendor: work the ticket
// ---------------------------------------------------------------------------

complaintsRouter.post('/:ticketNo/advance', requireRole(ROLES.VENDOR), (req, res) => {
  const { next } = req.body || {};
  if (![COMPLAINT_STATUS.IN_REPAIR, COMPLAINT_STATUS.RESOLVED].includes(next)) {
    return res.status(400).json({ error: 'next must be "In Repair" or "Resolved"' });
  }
  const ticket = loadForVendorAction(req, res);
  if (!ticket) return;

  setStatus(ticket, next);
  addLog(
    ticket.ticket_id,
    next === COMPLAINT_STATUS.IN_REPAIR ? 'Unit received, repair started.' : 'Repair complete — ticket resolved.'
  );
  logActivity(`<b>${ticket.ticket_no}</b> marked <b>${next}</b> by ${req.user.vendor_name}.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/quote-cost', requireRole(ROLES.VENDOR), (req, res) => {
  const { amount, note } = req.body || {};
  const cost = Number(amount);
  if (!cost || cost <= 0) return res.status(400).json({ error: 'A valid cost amount is required' });

  const ticket = loadForVendorAction(req, res);
  if (!ticket) return;

  setStatus(ticket, COMPLAINT_STATUS.COST_APPROVAL, { costAmount: cost });
  // Each new cost quote starts a fresh approval cycle — clear any assignment
  // left over from a previous decline so it has to be assigned again.
  db.prepare('UPDATE syn_service_desk_ticket SET assigned_approver_party_id = NULL, assigned_approver_party_name = NULL WHERE ticket_id = ?').run(
    ticket.ticket_id
  );
  addLog(ticket.ticket_id, `Vendor quoted repair cost of ₹${cost.toLocaleString('en-IN')} — awaiting admin approval.`);
  if (note?.trim()) addComment(ticket.ticket_id, req.user, note.trim());
  logActivity(`<b>${ticket.ticket_no}</b> — vendor quoted ₹${cost.toLocaleString('en-IN')}, awaiting approval.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/await-parts', requireRole(ROLES.VENDOR), (req, res) => {
  const { note } = req.body || {};
  const ticket = loadForVendorAction(req, res);
  if (!ticket) return;
  if (ticket.status_id !== COMPLAINT_STATUS.IN_REPAIR) {
    return res.status(409).json({ error: 'Ticket must be In Repair to pause for parts' });
  }

  setStatus(ticket, COMPLAINT_STATUS.AWAITING_PARTS);
  addLog(ticket.ticket_id, 'Repair paused — awaiting spare part.');
  if (note?.trim()) addComment(ticket.ticket_id, req.user, note.trim());
  logActivity(`<b>${ticket.ticket_no}</b> paused — awaiting spare part.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/resume-repair', requireRole(ROLES.VENDOR), (req, res) => {
  const ticket = loadForVendorAction(req, res);
  if (!ticket) return;
  if (ticket.status_id !== COMPLAINT_STATUS.AWAITING_PARTS) {
    return res.status(409).json({ error: 'Ticket is not awaiting parts' });
  }

  setStatus(ticket, COMPLAINT_STATUS.IN_REPAIR);
  addLog(ticket.ticket_id, 'Part received — repair resumed.');
  logActivity(`<b>${ticket.ticket_no}</b> repair resumed.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/recommend-replacement', requireRole(ROLES.VENDOR), (req, res) => {
  const { reason } = req.body || {};
  if (!reason?.trim()) return res.status(400).json({ error: 'A reason is required' });

  const ticket = loadForVendorAction(req, res);
  if (!ticket) return;
  if (![COMPLAINT_STATUS.VENDOR_ASSIGNED, COMPLAINT_STATUS.IN_REPAIR, COMPLAINT_STATUS.AWAITING_PARTS].includes(ticket.status_id)) {
    return res.status(409).json({ error: 'Replacement can only be recommended while work is in progress' });
  }

  setStatus(ticket, COMPLAINT_STATUS.REPLACEMENT_RECOMMENDED);
  addLog(ticket.ticket_id, 'Vendor recommends replacement — unit cannot be repaired.');
  addComment(ticket.ticket_id, req.user, reason.trim());
  logActivity(`<b>${ticket.ticket_no}</b> — vendor recommends replacement.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/request-reassignment', requireRole(ROLES.VENDOR), (req, res) => {
  const { reason } = req.body || {};
  if (!reason?.trim()) return res.status(400).json({ error: 'A reason is required' });

  const ticket = loadForVendorAction(req, res);
  if (!ticket) return;
  if (![COMPLAINT_STATUS.VENDOR_ASSIGNED, COMPLAINT_STATUS.IN_REPAIR, COMPLAINT_STATUS.AWAITING_PARTS].includes(ticket.status_id)) {
    return res.status(409).json({ error: 'Reassignment can only be requested while work is in progress' });
  }

  setStatus(ticket, COMPLAINT_STATUS.REASSIGNMENT_REQUESTED);
  addLog(ticket.ticket_id, `${req.user.vendor_name} cannot service this asset — requested reassignment.`);
  addComment(ticket.ticket_id, req.user, reason.trim());
  logActivity(`<b>${ticket.ticket_no}</b> — vendor requested reassignment.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

// ---------------------------------------------------------------------------
// Network Admin: decisions on vendor-raised branches
// ---------------------------------------------------------------------------

// A vendor-quoted repair cost always involves money, so — unlike software
// requests — this assignment gate is unconditional whenever a ticket is in
// Cost Approval Pending.
function requireCostAssignee(ticket, req, res) {
  if (ticket.assigned_approver_party_id !== req.user.id) {
    res.status(403).json({
      error: ticket.assigned_approver_party_name
        ? `This cost is assigned to ${ticket.assigned_approver_party_name} — only they can decide it.`
        : 'Assign this cost to a Network Admin before it can be approved or declined.',
    });
    return false;
  }
  return true;
}

complaintsRouter.post('/:ticketNo/assign-approver', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { approverId } = req.body || {};
  if (!approverId) return res.status(400).json({ error: 'approverId is required' });

  const ticket = loadForAdminAction(req, res, COMPLAINT_STATUS.COST_APPROVAL);
  if (!ticket) return;

  const approver = db.prepare("SELECT id, name FROM rct_users WHERE id = ? AND role = 'RCT_NETWORK_ADMIN'").get(approverId);
  if (!approver) return res.status(400).json({ error: 'Unknown Network Admin' });

  db.prepare('UPDATE syn_service_desk_ticket SET assigned_approver_party_id = ?, assigned_approver_party_name = ? WHERE ticket_id = ?').run(
    approver.id,
    approver.name,
    ticket.ticket_id
  );
  logActivity(`<b>${ticket.ticket_no}</b> — repair cost assigned to <b>${approver.name}</b> for approval.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

function recordCostDecision(ticket, user) {
  db.prepare(
    'UPDATE syn_service_desk_ticket SET cost_decided_by_party_id = ?, cost_decided_by_party_name = ?, cost_decided_date = ? WHERE ticket_id = ?'
  ).run(user.id, user.name, new Date().toISOString(), ticket.ticket_id);
}

complaintsRouter.post('/:ticketNo/approve-cost', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const ticket = loadForAdminAction(req, res, COMPLAINT_STATUS.COST_APPROVAL);
  if (!ticket) return;
  if (!requireCostAssignee(ticket, req, res)) return;

  setStatus(ticket, COMPLAINT_STATUS.IN_REPAIR);
  recordCostDecision(ticket, req.user);
  addLog(ticket.ticket_id, `Repair cost approved by ${req.user.name} — repair authorized.`);
  logActivity(`<b>${ticket.ticket_no}</b> — repair cost approved.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/decline-cost', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { reason } = req.body || {};
  if (!reason?.trim()) return res.status(400).json({ error: 'A reason is required' });

  const ticket = loadForAdminAction(req, res, COMPLAINT_STATUS.COST_APPROVAL);
  if (!ticket) return;
  if (!requireCostAssignee(ticket, req, res)) return;

  setStatus(ticket, COMPLAINT_STATUS.VENDOR_ASSIGNED, { costAmount: null });
  recordCostDecision(ticket, req.user);
  addLog(ticket.ticket_id, `Repair cost declined by ${req.user.name}.`);
  addComment(ticket.ticket_id, req.user, reason.trim());
  logActivity(`<b>${ticket.ticket_no}</b> — repair cost declined.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/approve-replacement', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const ticket = loadForAdminAction(req, res, COMPLAINT_STATUS.REPLACEMENT_RECOMMENDED);
  if (!ticket) return;

  setStatus(ticket, COMPLAINT_STATUS.RESOLVED, { owner: { id: req.user.id, name: req.user.name } });
  addLog(ticket.ticket_id, 'Replacement approved by Network Admin — ticket resolved.');
  logActivity(`<b>${ticket.ticket_no}</b> — replacement approved.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/reject-replacement', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { reason } = req.body || {};
  if (!reason?.trim()) return res.status(400).json({ error: 'A reason is required' });

  const ticket = loadForAdminAction(req, res, COMPLAINT_STATUS.REPLACEMENT_RECOMMENDED);
  if (!ticket) return;

  setStatus(ticket, COMPLAINT_STATUS.VENDOR_ASSIGNED, { owner: { id: req.user.id, name: req.user.name } });
  addLog(ticket.ticket_id, 'Replacement declined by Network Admin — requested repair to continue.');
  addComment(ticket.ticket_id, req.user, reason.trim());
  logActivity(`<b>${ticket.ticket_no}</b> — replacement declined, repair to continue.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});

complaintsRouter.post('/:ticketNo/reassign', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { vendor } = req.body || {};
  if (!vendor) return res.status(400).json({ error: 'vendor is required' });

  const ticket = loadForAdminAction(req, res, COMPLAINT_STATUS.REASSIGNMENT_REQUESTED);
  if (!ticket) return;

  setStatus(ticket, COMPLAINT_STATUS.VENDOR_ASSIGNED, { vendorName: vendor, owner: { id: req.user.id, name: req.user.name } });
  addLog(ticket.ticket_id, `Reassigned to ${vendor} by Network Admin.`);
  logActivity(`<b>${ticket.ticket_no}</b> reassigned to <b>${vendor}</b>.`, req.user);

  res.json({ complaint: withAttachments(findByTicketNo(req.params.ticketNo)) });
});
