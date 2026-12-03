import { Router } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import { publicAsset, publicWifi, publicProject, publicServer, publicVendor } from '../lib/serialize.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ROLES } from '../lib/constants.js';
import { assetSerialFor } from '../lib/assetId.js';

function deriveInitials(name) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
  return initials || 'VN';
}

// Import files are parsed in memory and never written to disk — there's
// nothing to clean up and nothing sensitive lingers in ./uploads.
const uploadMemory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Make & Model is one combined column (matches the "combined entry" UI
// convention for Laptop/Mobile — bulk import has always been Laptop-only,
// see the hardcoded category below), with the five spec fields added
// alongside it (Network team request, 2026-09-19).
const ASSET_TEMPLATE_COLUMNS = [
  'Serial',
  'Make & Model',
  'Additional Serial Numbers',
  'RAM',
  'SSD',
  'Processor',
  'Generation',
  'Adaptor',
  'Assigned Employee',
  'Status',
  'Vendor',
  'Monthly Rent',
  'Purchase Date',
  'Notes',
];

export const infraRouter = Router();
infraRouter.use(requireAuth);

// Narrow carve-out: an Employee can see only the asset(s) currently assigned
// to themself — needed so the hardware-ticket form can auto-load "which of my
// devices is this about". Registered before the blanket Network-Admin gate
// below, which otherwise applies to every other /infra/* route.
infraRouter.get('/assets/mine', requireRole(ROLES.EMPLOYEE), (req, res) => {
  const rows = db
    .prepare("SELECT * FROM syn_asset WHERE assigned_party_id = ? AND status_id != 'Delisted' ORDER BY asset_id DESC")
    .all(req.user.id);
  res.json({ assets: rows.map(publicAsset) });
});

// Infra cost management and asset/wifi/server details are otherwise Network
// Admin only — Employee and Vendor have no other visibility into this data.
infraRouter.use(requireRole(ROLES.NETWORK_ADMIN));

// ---------------------------------------------------------------------------
// Employee lookup — for the "Assign Laptop" employee picker.
// ---------------------------------------------------------------------------

infraRouter.get('/employees', (req, res) => {
  const rows = db.prepare("SELECT id, name FROM rct_users WHERE role = 'RCT_EMPLOYEE' ORDER BY name ASC").all();
  res.json({ employees: rows });
});

// Network Admin team roster — for assigning money-related approvals (software
// request cost, hardware repair cost) to a specific person.
infraRouter.get('/network-admins', (req, res) => {
  const rows = db.prepare("SELECT id, name FROM rct_users WHERE role = 'RCT_NETWORK_ADMIN' ORDER BY name ASC").all();
  res.json({ networkAdmins: rows });
});

// ---------------------------------------------------------------------------
// Assets (laptops/hardware).
// ---------------------------------------------------------------------------

infraRouter.get('/assets', (req, res) => {
  const rows = db.prepare('SELECT * FROM syn_asset ORDER BY asset_id DESC').all();
  res.json({ assets: rows.map(publicAsset) });
});

infraRouter.get('/assets/template', async (req, res) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Assets');
  sheet.addRow(ASSET_TEMPLATE_COLUMNS);
  sheet.addRow([
    'DELL-LAT5420-88213',
    'DELL LATITUDE 5420',
    '',
    '16GB',
    '512GB',
    'Intel i5',
    '11th Gen',
    '65W',
    'Ananya Rao',
    'Active',
    'Dell Tech Support',
    1450,
    '2025-03-01',
    '',
  ]);
  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((col) => {
    col.width = 20;
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="asset-import-template.xlsx"');
  await workbook.xlsx.write(res);
  res.end();
});

infraRouter.post('/assets/import', uploadMemory.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file is required' });

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(req.file.buffer);
  } catch {
    return res.status(400).json({ error: 'Could not read that file — is it a valid .xlsx?' });
  }

  const sheet = workbook.worksheets[0];
  if (!sheet) return res.status(400).json({ error: 'The workbook has no sheets' });

  // model_name is always cleared here — Make & Model is one combined column
  // in this template, so a row re-imported after the old separate-columns
  // template would otherwise keep showing a stale model_name alongside the
  // new combined make_name.
  const upsert = db.prepare(`
    INSERT INTO syn_asset (serial_number, make_name, model_name, additional_serials, ram, ssd, processor, generation, adaptor, category, assigned_party_name, status_id, vendor_name, monthly_rent, purchase_date, notes, created_date)
    VALUES (@serial, @makeModel, NULL, @additionalSerials, @ram, @ssd, @processor, @generation, @adaptor, 'Laptop', @assignedEmployeeName, @status, @vendorName, @monthlyRent, @purchaseDate, @notes, @createdAt)
    ON CONFLICT(serial_number) DO UPDATE SET
      make_name = excluded.make_name, model_name = NULL, additional_serials = excluded.additional_serials, ram = excluded.ram,
      ssd = excluded.ssd, processor = excluded.processor, generation = excluded.generation, adaptor = excluded.adaptor,
      assigned_party_name = excluded.assigned_party_name, status_id = excluded.status_id, vendor_name = excluded.vendor_name,
      monthly_rent = excluded.monthly_rent, purchase_date = excluded.purchase_date, notes = excluded.notes
  `);
  const existsStmt = db.prepare('SELECT asset_id FROM syn_asset WHERE serial_number = ?');

  let inserted = 0;
  let updated = 0;
  const errors = [];
  const cell = (row, i) => {
    const v = row.getCell(i).value;
    if (v == null || v === '') return null;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (typeof v === 'object' && 'text' in v) return v.text; // rich text / hyperlink cells
    return v;
  };

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // header
    const serial = cell(row, 1)?.toString().trim();
    if (!serial) return; // skip blank rows

    const monthlyRentRaw = cell(row, 12);
    const monthlyRent = monthlyRentRaw != null && !Number.isNaN(Number(monthlyRentRaw)) ? Number(monthlyRentRaw) : null;

    const alreadyExisted = !!existsStmt.get(serial);
    try {
      upsert.run({
        serial,
        makeModel: cell(row, 2),
        additionalSerials: cell(row, 3)?.toString().slice(0, 100) ?? null,
        ram: cell(row, 4),
        ssd: cell(row, 5),
        processor: cell(row, 6),
        generation: cell(row, 7),
        adaptor: cell(row, 8),
        assignedEmployeeName: cell(row, 9),
        status: cell(row, 10) || 'Active',
        vendorName: cell(row, 11),
        monthlyRent,
        purchaseDate: cell(row, 13),
        notes: cell(row, 14),
        createdAt: new Date().toISOString(),
      });
      if (alreadyExisted) updated++;
      else inserted++;
    } catch (err) {
      errors.push(`Row ${rowNumber} (${serial}): ${err.message}`);
    }
  });

  const assets = db.prepare('SELECT * FROM syn_asset ORDER BY asset_id DESC').all().map(publicAsset);
  res.json({ inserted, updated, errors, assets });
});

// Assets are added to the company pool unassigned — assignment to an
// employee is a separate step, not part of creation — and the asset id is
// generated here from the device type rather than typed in by hand.
infraRouter.post('/assets', (req, res) => {
  const {
    category,
    make,
    model,
    status,
    vendorName,
    monthlyRent,
    purchaseDate,
    notes,
    additionalSerials,
    createdDate,
    ram,
    ssd,
    processor,
    generation,
    adaptor,
  } = req.body || {};
  const resolvedCategory = category || 'Laptop';

  const info = db
    .prepare(
      `INSERT INTO syn_asset
        (serial_number, additional_serials, make_name, model_name, category, assigned_party_id, assigned_party_name, status_id, vendor_name, monthly_rent, purchase_date, notes, created_date, ram, ssd, processor, generation, adaptor)
       VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      `PENDING-${Date.now()}`,
      additionalSerials ? String(additionalSerials).slice(0, 100) : null,
      make || null,
      model || null,
      resolvedCategory,
      status || 'Active',
      vendorName || null,
      monthlyRent ? Number(monthlyRent) : null,
      purchaseDate || null,
      notes || null,
      createdDate ? new Date(createdDate).toISOString() : new Date().toISOString(),
      ram || null,
      ssd || null,
      processor || null,
      generation || null,
      adaptor || null
    );

  const serialNumber = assetSerialFor(resolvedCategory, info.lastInsertRowid);
  db.prepare('UPDATE syn_asset SET serial_number = ? WHERE asset_id = ?').run(serialNumber, info.lastInsertRowid);

  res.status(201).json({ asset: publicAsset(db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(info.lastInsertRowid)) });
});

// Assets are never edited or deleted, for audit/security reasons — once
// created, the only lifecycle action is retiring it from active use, which
// keeps the full row (including assignment history) for future reporting.
infraRouter.post('/assets/:id/delist', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const asset = db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Not found' });
  db.prepare("UPDATE syn_asset SET status_id = 'Delisted' WHERE asset_id = ?").run(req.params.id);
  res.json({ asset: publicAsset(db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(req.params.id)) });
});

// Asset Mapping — a separate action from creation. Maps (or re-maps) an
// asset to an employee; overwrites any existing assignment.
infraRouter.post('/assets/:id/assign', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { employeeId } = req.body || {};
  if (!employeeId) return res.status(400).json({ error: 'employeeId is required' });

  const asset = db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Not found' });
  if (asset.status_id === 'Delisted') return res.status(409).json({ error: 'This asset has been delisted and can no longer be assigned' });
  if (asset.status_id === 'Recovery Initiated') return res.status(409).json({ error: 'A recovery is already in progress for this asset' });

  const employee = db.prepare("SELECT id, name FROM rct_users WHERE id = ? AND role = 'RCT_EMPLOYEE'").get(employeeId);
  if (!employee) return res.status(400).json({ error: 'Unknown employee' });

  db.prepare("UPDATE syn_asset SET assigned_party_id = ?, assigned_party_name = ?, status_id = 'Active' WHERE asset_id = ?").run(
    employee.id,
    employee.name,
    req.params.id
  );
  res.json({ asset: publicAsset(db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(req.params.id)) });
});

// Asset Recovery — step 1: Network Admin starts taking an assigned asset
// back (e.g. employee exit, device refresh). The asset stays attributed to
// its current holder while recovery is pending.
infraRouter.post('/assets/:id/initiate-recovery', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const asset = db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Not found' });
  if (!asset.assigned_party_id) return res.status(409).json({ error: 'This asset is not currently assigned to anyone' });
  if (asset.status_id !== 'Active') return res.status(409).json({ error: `Cannot initiate recovery from status "${asset.status_id}"` });

  db.prepare(
    "UPDATE syn_asset SET status_id = 'Recovery Initiated', recovery_initiated_date = ?, recovery_initiated_by_party_id = ?, recovery_initiated_by_party_name = ? WHERE asset_id = ?"
  ).run(new Date().toISOString(), req.user.id, req.user.name, req.params.id);
  res.json({ asset: publicAsset(db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(req.params.id)) });
});

// Asset Recovery — step 2: Network Admin confirms the physical unit is
// back, attributed with their own name for the audit trail. The asset
// returns to the unassigned pool.
infraRouter.post('/assets/:id/mark-recovered', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const asset = db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(req.params.id);
  if (!asset) return res.status(404).json({ error: 'Not found' });
  if (asset.status_id !== 'Recovery Initiated') return res.status(409).json({ error: 'This asset does not have a recovery in progress' });

  db.prepare(
    "UPDATE syn_asset SET status_id = 'Active', assigned_party_id = NULL, assigned_party_name = NULL, recovered_date = ?, recovered_by_party_id = ?, recovered_by_party_name = ? WHERE asset_id = ?"
  ).run(new Date().toISOString(), req.user.id, req.user.name, req.params.id);
  res.json({ asset: publicAsset(db.prepare('SELECT * FROM syn_asset WHERE asset_id = ?').get(req.params.id)) });
});

// ---------------------------------------------------------------------------
// WiFi / connectivity circuits — Network Admin only.
// ---------------------------------------------------------------------------

infraRouter.get('/wifi', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const rows = db.prepare('SELECT * FROM syn_wifi_circuit ORDER BY circuit_id DESC').all();
  res.json({ circuits: rows.map(publicWifi) });
});

infraRouter.post('/wifi', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { siteName, provider, plan, monthlyCost, bandwidth, contractEnd, notes } = req.body || {};
  if (!siteName?.trim() || !provider?.trim() || !monthlyCost) {
    return res.status(400).json({ error: 'siteName, provider and monthlyCost are required' });
  }
  const info = db
    .prepare(
      `INSERT INTO syn_wifi_circuit (site_name, provider_name, plan_name, monthly_cost, bandwidth, contract_end_date, notes, created_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(siteName.trim(), provider.trim(), plan || null, Number(monthlyCost), bandwidth || null, contractEnd || null, notes || null, new Date().toISOString());

  res.status(201).json({ circuit: publicWifi(db.prepare('SELECT * FROM syn_wifi_circuit WHERE circuit_id = ?').get(info.lastInsertRowid)) });
});

infraRouter.delete('/wifi/:id', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  db.prepare('DELETE FROM syn_wifi_circuit WHERE circuit_id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Projects (lookup for server cost attribution) — Network Admin only.
// ---------------------------------------------------------------------------

infraRouter.get('/projects', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const rows = db.prepare('SELECT * FROM syn_project ORDER BY project_name ASC').all();
  res.json({ projects: rows.map(publicProject) });
});

infraRouter.post('/projects', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { name, description } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'name is required' });
  const info = db
    .prepare('INSERT INTO syn_project (project_name, description, created_date) VALUES (?, ?, ?)')
    .run(name.trim(), description || null, new Date().toISOString());
  res.status(201).json({ project: publicProject(db.prepare('SELECT * FROM syn_project WHERE project_id = ?').get(info.lastInsertRowid)) });
});

// ---------------------------------------------------------------------------
// Servers (project-wise infra spend) — Network Admin only.
// ---------------------------------------------------------------------------

infraRouter.get('/servers', (req, res) => {
  const rows = db.prepare('SELECT * FROM syn_server ORDER BY server_id DESC').all();
  res.json({ servers: rows.map(publicServer) });
});

infraRouter.post('/servers', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { projectId, name, provider, spec, environment, monthlyCost, notes } = req.body || {};
  if (!name?.trim() || !monthlyCost) return res.status(400).json({ error: 'name and monthlyCost are required' });

  const project = projectId ? db.prepare('SELECT project_name FROM syn_project WHERE project_id = ?').get(projectId) : null;
  const info = db
    .prepare(
      `INSERT INTO syn_server (project_id, project_name, server_name, provider_name, spec_text, environment_id, monthly_cost, notes, created_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      projectId || null,
      project?.project_name || null,
      name.trim(),
      provider || null,
      spec || null,
      environment || 'Production',
      Number(monthlyCost),
      notes || null,
      new Date().toISOString()
    );

  res.status(201).json({ server: publicServer(db.prepare('SELECT * FROM syn_server WHERE server_id = ?').get(info.lastInsertRowid)) });
});

infraRouter.delete('/servers/:id', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  db.prepare('DELETE FROM syn_server WHERE server_id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Vendor Master — the servicing companies used for asset "Service Vendor"
// and complaint escalation/reassignment. Network Admin only.
// ---------------------------------------------------------------------------

infraRouter.get('/vendors', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const rows = db.prepare('SELECT * FROM syn_vendor ORDER BY vendor_name ASC').all();
  res.json({ vendors: rows.map(publicVendor) });
});

// Optionally creates the vendor's login (rct_users, role VENDOR) in the same
// request — Network Admin hands the email/password to the vendor afterward.
infraRouter.post('/vendors', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  const { name, specialty, contactName, phone, email, notes, loginEmail, loginPassword } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'name is required' });

  const existing = db.prepare('SELECT vendor_id FROM syn_vendor WHERE vendor_name = ?').get(name.trim());
  if (existing) return res.status(409).json({ error: 'A vendor with this name already exists' });

  const wantsLogin = !!(loginEmail || loginPassword);
  if (wantsLogin) {
    if (!loginEmail?.trim() || !loginPassword) {
      return res.status(400).json({ error: 'Both a login email and password are required to create vendor access' });
    }
    if (loginPassword.length < 8) {
      return res.status(400).json({ error: 'Login password must be at least 8 characters' });
    }
    const emailTaken = db.prepare('SELECT id FROM rct_users WHERE email = ?').get(loginEmail.trim().toLowerCase());
    if (emailTaken) return res.status(409).json({ error: 'That email is already in use by another account' });
  }

  const createVendor = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO syn_vendor (vendor_name, specialty, contact_name, phone, email, notes, created_date)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(name.trim(), specialty || null, contactName || null, phone || null, email || null, notes || null, new Date().toISOString());

    if (wantsLogin) {
      db.prepare(
        'INSERT INTO rct_users (name, email, password_hash, role, vendor_name, initials) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(name.trim(), loginEmail.trim().toLowerCase(), bcrypt.hashSync(loginPassword, 10), ROLES.VENDOR, name.trim(), deriveInitials(name));
    }

    return info.lastInsertRowid;
  });

  const vendorId = createVendor();
  res.status(201).json({
    vendor: publicVendor(db.prepare('SELECT * FROM syn_vendor WHERE vendor_id = ?').get(vendorId)),
    loginCreated: wantsLogin,
  });
});

infraRouter.delete('/vendors/:id', requireRole(ROLES.NETWORK_ADMIN), (req, res) => {
  db.prepare('DELETE FROM syn_vendor WHERE vendor_id = ?').run(req.params.id);
  res.json({ ok: true });
});
