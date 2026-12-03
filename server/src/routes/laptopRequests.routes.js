import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, logActivity, nextServiceDeskNumber } from '../db/index.js';
import { publicLaptopRequest } from '../lib/serialize.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ROLES, LAPTOP_REQUEST_STATUS } from '../lib/constants.js';
import { assetSerialFor } from '../lib/assetId.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.join(__dirname, '..', '..', 'uploads', 'laptop-requests');
fs.mkdirSync(uploadsDir, { recursive: true });
const upload = multer({ dest: uploadsDir, limits: { fileSize: 10 * 1024 * 1024, files: 8 } });

export const laptopRequestsRouter = Router();
laptopRequestsRouter.use(requireAuth);
laptopRequestsRouter.use(requireRole(ROLES.NETWORK_ADMIN, ROLES.VENDOR));

function findByRequestNo(requestNo) {
  return db.prepare('SELECT * FROM syn_laptop_request WHERE request_no = ?').get(requestNo);
}

function withPhotos(row) {
  if (!row) return null;
  const photos = db
    .prepare('SELECT * FROM syn_laptop_request_photo WHERE request_id = ? ORDER BY photo_id ASC')
    .all(row.request_id);
  return publicLaptopRequest(row, photos);
}

laptopRequestsRouter.get('/', (req, res) => {
  const rows =
    req.user.role === ROLES.VENDOR
      ? db.prepare('SELECT * FROM syn_laptop_request WHERE vendor_name = ? ORDER BY request_id DESC').all(req.user.vendor_name || '')
      : db.prepare('SELECT * FROM syn_laptop_request ORDER BY request_id DESC').all();
  res.json({ requests: rows.map(withPhotos) });
});

// Creation only captures who needs a laptop and how Network Admin can reach
// them — no device details yet. It lands in the Network Admin's own queue
// (status Assessment) so they can follow up, gather requirements, and then
// either assign an available asset from inventory or send config details to
// a vendor.
laptopRequestsRouter.post('/', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { assignedEmployeeId, contactNumber, designation, requestType, workLocation } = req.body || {};
  if (!assignedEmployeeId) return res.status(400).json({ error: 'assignedEmployeeId is required' });
  if (!contactNumber?.trim()) return res.status(400).json({ error: 'contactNumber is required' });
  if (!designation?.trim()) return res.status(400).json({ error: 'designation is required' });
  if (!requestType?.trim()) return res.status(400).json({ error: 'requestType is required' });
  if (!workLocation?.trim()) return res.status(400).json({ error: 'workLocation is required' });

  const employee = db.prepare("SELECT id, name FROM rct_users WHERE id = ? AND role = 'RCT_EMPLOYEE'").get(assignedEmployeeId);
  if (!employee) return res.status(400).json({ error: 'Unknown employee' });

  const requestNo = `LR-${nextServiceDeskNumber()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO syn_laptop_request
      (request_no, assigned_party_id, assigned_party_name, vendor_name, status_id, created_date, contact_number, designation, request_type, work_location)
     VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
  ).run(
    requestNo,
    employee.id,
    employee.name,
    LAPTOP_REQUEST_STATUS.ASSESSMENT,
    now,
    contactNumber.trim(),
    designation.trim(),
    requestType.trim(),
    workLocation.trim()
  );

  logActivity(`New laptop request for <b>${employee.name}</b> logged (<b>${requestNo}</b>) — under assessment.`, req.user);

  res.status(201).json({ request: withPhotos(findByRequestNo(requestNo)) });
});

// Network Admin has checked with a vendor (offline), decided on a config, and
// is now dispatching the request to them.
laptopRequestsRouter.post('/:requestNo/assign', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { vendorName, laptopDetails } = req.body || {};
  if (!vendorName?.trim()) return res.status(400).json({ error: 'vendorName is required' });
  if (!laptopDetails?.trim()) return res.status(400).json({ error: 'laptopDetails is required' });

  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (request.status_id !== LAPTOP_REQUEST_STATUS.ASSESSMENT) {
    return res.status(409).json({ error: 'Request is not awaiting assessment' });
  }

  db.prepare('UPDATE syn_laptop_request SET status_id = ?, vendor_name = ?, laptop_details = ? WHERE request_id = ?').run(
    LAPTOP_REQUEST_STATUS.ASSIGNED,
    vendorName.trim(),
    laptopDetails.trim(),
    request.request_id
  );

  logActivity(`<b>${request.request_no}</b> — dispatch requested from <b>${vendorName.trim()}</b>.`, req.user);

  res.json({ request: withPhotos(findByRequestNo(req.params.requestNo)) });
});

// Alternative resolution path from Assessment — Network Admin directly hands
// over an existing available asset from Company Assets, so there's no vendor
// dispatch to wait for. This closes the request immediately.
laptopRequestsRouter.post('/:requestNo/assign-from-inventory', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { assetId } = req.body || {};
  if (!assetId) return res.status(400).json({ error: 'assetId is required' });

  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (request.status_id !== LAPTOP_REQUEST_STATUS.ASSESSMENT) {
    return res.status(409).json({ error: 'Request is not awaiting assessment' });
  }

  const asset = db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(assetId);
  if (!asset) return res.status(404).json({ error: 'Unknown asset' });
  if (asset.status_id === 'Delisted') return res.status(409).json({ error: 'This asset has been delisted' });
  if (asset.assigned_party_id) return res.status(409).json({ error: 'This asset is already assigned to someone' });

  const now = new Date().toISOString();
  db.prepare("UPDATE syn_asset SET assigned_party_id = ?, assigned_party_name = ?, status_id = 'Active' WHERE asset_id = ?").run(
    request.assigned_party_id,
    request.assigned_party_name,
    asset.asset_id
  );
  db.prepare(
    `UPDATE syn_laptop_request
     SET status_id = ?, fulfilled_date = ?, fulfilled_asset_serial = ?, closed_date = ?, closed_by_party_id = ?, closed_by_party_name = ?
     WHERE request_id = ?`
  ).run(LAPTOP_REQUEST_STATUS.CLOSED, now, asset.serial_number, now, req.user.id, req.user.name, request.request_id);

  logActivity(
    `<b>${request.request_no}</b> — assigned <b>${asset.serial_number}</b> from inventory to <b>${request.assigned_party_name}</b> and closed by <b>${req.user.name}</b>.`,
    req.user
  );

  res.json({ request: withPhotos(findByRequestNo(req.params.requestNo)) });
});

// Network Admin confirms the employee has received the vendor-dispatched
// laptop and closes the request out.
laptopRequestsRouter.post('/:requestNo/close', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (request.status_id !== LAPTOP_REQUEST_STATUS.FULFILLED) {
    return res.status(409).json({ error: 'Request must be fulfilled by the vendor before it can be closed' });
  }

  db.prepare(
    'UPDATE syn_laptop_request SET status_id = ?, closed_date = ?, closed_by_party_id = ?, closed_by_party_name = ? WHERE request_id = ?'
  ).run(LAPTOP_REQUEST_STATUS.CLOSED, new Date().toISOString(), req.user.id, req.user.name, request.request_id);

  logActivity(`<b>${request.request_no}</b> — closed by <b>${req.user.name}</b> after confirming delivery.`, req.user);

  res.json({ request: withPhotos(findByRequestNo(req.params.requestNo)) });
});

laptopRequestsRouter.post(
  '/:requestNo/fulfill',
  requireRole(ROLES.VENDOR),
  upload.array('photos', 8),
  (req, res) => {
    const request = findByRequestNo(req.params.requestNo);
    if (!request) return res.status(404).json({ error: 'Not found' });
    if (request.vendor_name !== req.user.vendor_name) {
      return res.status(403).json({ error: 'Not assigned to your vendor queue' });
    }
    if (request.status_id !== LAPTOP_REQUEST_STATUS.ASSIGNED) {
      return res.status(409).json({ error: 'This request has already been fulfilled or is not yet assigned' });
    }

    const { trackingDetails, comments, makeModel, ram, ssd, processor, generation, adaptor } = req.body || {};
    if (!trackingDetails?.trim()) return res.status(400).json({ error: 'trackingDetails is required' });
    if (!req.files || req.files.length === 0) return res.status(400).json({ error: 'At least one photo is required' });
    // Network team request: the vendor must fully specify the unit they're
    // dispatching, not just describe it in free text — same fields a Network
    // Admin would be required to think about (though not forced to fill) on
    // a direct Add Asset.
    for (const [field, label] of [
      [makeModel, 'makeModel'],
      [ram, 'ram'],
      [ssd, 'ssd'],
      [processor, 'processor'],
      [generation, 'generation'],
      [adaptor, 'adaptor'],
    ]) {
      if (!field?.trim()) return res.status(400).json({ error: `${label} is required` });
    }

    const now = new Date().toISOString();
    const insertPhoto = db.prepare(
      'INSERT INTO syn_laptop_request_photo (request_id, photo_filename, original_name, uploaded_date) VALUES (?, ?, ?, ?)'
    );
    for (const file of req.files) {
      insertPhoto.run(request.request_id, file.filename, file.originalname, now);
    }

    db.prepare(
      'UPDATE syn_laptop_request SET status_id = ?, tracking_details = ?, vendor_comments = ?, fulfilled_date = ? WHERE request_id = ?'
    ).run(LAPTOP_REQUEST_STATUS.FULFILLED, trackingDetails.trim(), comments?.trim() || null, now, request.request_id);

    // Maps the dispatched laptop to the employee as a real Asset record, so it
    // shows up in "assets allocated to me" — e.g. when that employee raises a
    // hardware ticket and picks which of their devices it's about. The vendor
    // enters the same Make & Model / spec fields a Network Admin would enter
    // for a direct Add Asset, so both creation paths produce equally-complete
    // records (Network team request, 2026-09-19).
    const assetInfo = db
      .prepare(
        `INSERT INTO syn_asset
          (serial_number, make_name, model_name, category, assigned_party_id, assigned_party_name, status_id, vendor_name, notes, created_date, ram, ssd, processor, generation, adaptor)
         VALUES (?, ?, NULL, 'Laptop', ?, ?, 'Active', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        `PENDING-${Date.now()}`,
        makeModel?.trim() || null,
        request.assigned_party_id,
        request.assigned_party_name,
        request.vendor_name,
        request.laptop_details,
        now,
        ram?.trim() || null,
        ssd?.trim() || null,
        processor?.trim() || null,
        generation?.trim() || null,
        adaptor?.trim() || null
      );
    const assetSerial = assetSerialFor('Laptop', assetInfo.lastInsertRowid);
    db.prepare('UPDATE syn_asset SET serial_number = ? WHERE asset_id = ?').run(assetSerial, assetInfo.lastInsertRowid);

    logActivity(`<b>${request.request_no}</b> — dispatch confirmed by <b>${req.user.vendor_name}</b>, tracking shared. Asset <b>${assetSerial}</b> mapped to <b>${request.assigned_party_name}</b>.`, req.user);

    res.json({ request: withPhotos(findByRequestNo(req.params.requestNo)) });
  }
);

laptopRequestsRouter.get('/:requestNo/photos/:filename', (req, res) => {
  const request = findByRequestNo(req.params.requestNo);
  if (!request) return res.status(404).json({ error: 'Not found' });
  if (req.user.role === ROLES.VENDOR && request.vendor_name !== req.user.vendor_name) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const photo = db
    .prepare('SELECT * FROM syn_laptop_request_photo WHERE request_id = ? AND photo_filename = ?')
    .get(request.request_id, req.params.filename);
  if (!photo) return res.status(404).json({ error: 'Photo not found' });
  res.sendFile(path.join(uploadsDir, photo.photo_filename));
});
