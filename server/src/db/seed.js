import bcrypt from 'bcryptjs';
import { db, logActivity } from './index.js';
import { ROLES, COMPLAINT_STATUS, COMPLAINT_STEP_INDEX } from '../lib/constants.js';

function upsertUser({ name, email, password, role, vendorName, initials }) {
  const existing = db.prepare('SELECT id FROM rct_users WHERE email = ?').get(email);
  if (existing) return existing.id;
  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      'INSERT INTO rct_users (name, email, password_hash, role, vendor_name, initials) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(name, email, hash, role, vendorName || null, initials);
  return info.lastInsertRowid;
}

const empId = upsertUser({
  name: 'Ananya Rao',
  email: 'emp@irc.local',
  password: 'Employee@123',
  role: ROLES.EMPLOYEE,
  initials: 'EM',
});

const adminId = upsertUser({
  name: 'Infra Network Admin',
  email: 'admin@irc.local',
  password: 'Admin@123',
  role: ROLES.NETWORK_ADMIN,
  initials: 'NA',
});
// Primary Network Admin — sees every ticket/request for oversight, unlike
// other Network Admin accounts which are scoped to unassigned + their own.
db.prepare('UPDATE rct_users SET is_primary_admin = 1 WHERE id = ?').run(adminId);

const vendorId = upsertUser({
  name: 'Dell Tech Support',
  email: 'vendor@irc.local',
  password: 'Vendor@123',
  role: ROLES.VENDOR,
  vendorName: 'Dell Tech Support',
  initials: 'DT',
});

// A second Network Admin team member — lets money-related approvals
// (software request cost, hardware repair cost) actually be assigned to
// someone other than the primary admin, for testing that gate.
const accountantId = upsertUser({
  name: 'Accountant Employee',
  email: 'accountant@irc.local',
  password: 'Accountant@123',
  role: ROLES.NETWORK_ADMIN,
  initials: 'AE',
});

const hasComplaints = db.prepare('SELECT COUNT(*) AS c FROM syn_service_desk_ticket').get().c > 0;
if (!hasComplaints) {
  const now = new Date().toISOString();
  const insertComplaint = db.prepare(`
    INSERT INTO syn_service_desk_ticket
      (ticket_no, party_id, party_name, asset_serial, category, severity_id, description, status_id, step_index, resolved_at_l1, vendor_name, logged_date, last_updated_date)
    VALUES (@ticket_no, @party_id, @party_name, @asset_serial, @category, @severity_id, @description, @status_id, @step_index, @resolved_at_l1, @vendor_name, @logged_date, @last_updated_date)
  `);
  const insertLog = db.prepare(
    'INSERT INTO syn_ticket_status_history (ticket_id, event_date, event_text) VALUES (?, ?, ?)'
  );

  const c1 = insertComplaint.run({
    ticket_no: 'SD-2291',
    party_id: empId,
    party_name: 'Ananya Rao',
    asset_serial: 'DELL-LAT5420-88213',
    category: 'Battery / Power',
    severity_id: 'Medium',
    description:
      'Battery drains from 100% to 20% within roughly 90 minutes of unplugged use; started after last BIOS update.',
    status_id: COMPLAINT_STATUS.L1_REVIEW,
    step_index: COMPLAINT_STEP_INDEX[COMPLAINT_STATUS.L1_REVIEW],
    resolved_at_l1: 0,
    vendor_name: null,
    logged_date: '2026-09-05 09:14',
    last_updated_date: now,
  });
  insertLog.run(c1.lastInsertRowid, '2026-09-05 09:14', 'Complaint logged by Ananya Rao.');
  insertLog.run(c1.lastInsertRowid, '2026-09-05 11:02', 'Picked up for review by Network Admin.');

  const c2 = insertComplaint.run({
    ticket_no: 'SD-2288',
    party_id: empId,
    party_name: 'Rohit Verma',
    asset_serial: 'DELL-XPS15-90211',
    category: 'Hardware Failure',
    severity_id: 'High',
    description:
      'Device fails to POST — no display output, power LED blinks 3 times in a repeating pattern. Suspected motherboard fault.',
    status_id: COMPLAINT_STATUS.VENDOR_ASSIGNED,
    step_index: COMPLAINT_STEP_INDEX[COMPLAINT_STATUS.VENDOR_ASSIGNED],
    resolved_at_l1: 0,
    vendor_name: 'Dell Tech Support',
    logged_date: '2026-09-03 16:40',
    last_updated_date: now,
  });
  insertLog.run(c2.lastInsertRowid, '2026-09-03 16:40', 'Complaint logged by Rohit Verma.');
  insertLog.run(c2.lastInsertRowid, '2026-09-04 08:20', 'Reviewed by Network Admin — hardware fault suspected.');
  insertLog.run(c2.lastInsertRowid, '2026-09-04 10:05', 'Escalated to vendor — assigned to Dell Tech Support.');

  logActivity('<b>SD-2288</b> escalated to <b>Dell Tech Support</b>.');
}

const hasAssets = db.prepare('SELECT COUNT(*) AS c FROM syn_asset').get().c > 0;
if (!hasAssets) {
  const insertAsset = db.prepare(`
    INSERT INTO syn_asset
      (serial_number, make_name, model_name, category, assigned_party_id, assigned_party_name, status_id, vendor_name, monthly_rent, purchase_date, notes, created_date)
    VALUES (@serial_number, @make_name, @model_name, @category, @assigned_party_id, @assigned_party_name, @status_id, @vendor_name, @monthly_rent, @purchase_date, @notes, @created_date)
  `);
  const now = new Date().toISOString();
  insertAsset.run({
    serial_number: 'DELL-LAT5420-88213',
    make_name: 'Dell',
    model_name: 'Latitude 5420',
    category: 'Laptop',
    assigned_party_id: empId,
    assigned_party_name: 'Ananya Rao',
    status_id: 'Active',
    vendor_name: 'Dell Tech Support',
    monthly_rent: 1450,
    purchase_date: '2025-03-01',
    notes: 'Rented under corporate leasing program.',
    created_date: now,
  });
  insertAsset.run({
    serial_number: 'DELL-XPS15-90211',
    make_name: 'Dell',
    model_name: 'XPS 15',
    category: 'Laptop',
    assigned_party_id: null,
    assigned_party_name: 'Rohit Verma',
    status_id: 'In Repair',
    vendor_name: 'Dell Tech Support',
    monthly_rent: 1800,
    purchase_date: '2024-11-15',
    notes: null,
    created_date: now,
  });
  insertAsset.run({
    serial_number: 'LEN-T14-77120',
    make_name: 'Lenovo',
    model_name: 'ThinkPad T14',
    category: 'Laptop',
    assigned_party_id: null,
    assigned_party_name: 'Meera Iyer',
    status_id: 'Active',
    vendor_name: 'Lenovo Hardware Partner',
    monthly_rent: 1200,
    purchase_date: '2025-01-20',
    notes: null,
    created_date: now,
  });
}

const hasWifi = db.prepare('SELECT COUNT(*) AS c FROM syn_wifi_circuit').get().c > 0;
if (!hasWifi) {
  const insertWifi = db.prepare(`
    INSERT INTO syn_wifi_circuit (site_name, provider_name, plan_name, monthly_cost, bandwidth, contract_end_date, notes, created_date)
    VALUES (@site_name, @provider_name, @plan_name, @monthly_cost, @bandwidth, @contract_end_date, @notes, @created_date)
  `);
  const now = new Date().toISOString();
  insertWifi.run({ site_name: 'HQ — Hyderabad', provider_name: 'ACT Fibernet', plan_name: 'Business 500', monthly_cost: 6500, bandwidth: '500 Mbps', contract_end_date: '2027-03-31', notes: 'Primary office circuit.', created_date: now });
  insertWifi.run({ site_name: 'HQ — Backup Link', provider_name: 'Airtel Business', plan_name: 'Failover 200', monthly_cost: 3200, bandwidth: '200 Mbps', contract_end_date: '2027-01-15', notes: 'Automatic failover.', created_date: now });
}

const hasProjects = db.prepare('SELECT COUNT(*) AS c FROM syn_project').get().c > 0;
let projA, projB;
if (!hasProjects) {
  const now = new Date().toISOString();
  projA = db.prepare('INSERT INTO syn_project (project_name, description, created_date) VALUES (?, ?, ?)').run('Synapse Platform', 'Core Synapse workflow & ticketing product.', now).lastInsertRowid;
  projB = db.prepare('INSERT INTO syn_project (project_name, description, created_date) VALUES (?, ?, ?)').run('UnicBill', 'POS billing product.', now).lastInsertRowid;
} else {
  const rows = db.prepare('SELECT project_id, project_name FROM syn_project').all();
  projA = rows.find((r) => r.project_name === 'Synapse Platform')?.project_id;
  projB = rows.find((r) => r.project_name === 'UnicBill')?.project_id;
}

const hasServers = db.prepare('SELECT COUNT(*) AS c FROM syn_server').get().c > 0;
if (!hasServers && projA) {
  const insertServer = db.prepare(`
    INSERT INTO syn_server (project_id, project_name, server_name, provider_name, spec_text, environment_id, monthly_cost, notes, created_date)
    VALUES (@project_id, @project_name, @server_name, @provider_name, @spec_text, @environment_id, @monthly_cost, @notes, @created_date)
  `);
  const now = new Date().toISOString();
  insertServer.run({ project_id: projA, project_name: 'Synapse Platform', server_name: 'synapse-app-01', provider_name: 'DigitalOcean', spec_text: '4 vCPU / 8GB', environment_id: 'Production', monthly_cost: 4800, notes: null, created_date: now });
  insertServer.run({ project_id: projA, project_name: 'Synapse Platform', server_name: 'synapse-db-01', provider_name: 'DigitalOcean', spec_text: 'Managed Postgres, 2 vCPU / 4GB', environment_id: 'Production', monthly_cost: 3200, notes: null, created_date: now });
  if (projB) {
    insertServer.run({ project_id: projB, project_name: 'UnicBill', server_name: 'unicbill-app-01', provider_name: 'DigitalOcean', spec_text: '2 vCPU / 4GB', environment_id: 'Production', monthly_cost: 2400, notes: null, created_date: now });
  }
}

const hasVendors = db.prepare('SELECT COUNT(*) AS c FROM syn_vendor').get().c > 0;
if (!hasVendors) {
  const insertVendor = db.prepare(`
    INSERT INTO syn_vendor (vendor_name, specialty, contact_name, phone, email, notes, created_date)
    VALUES (@vendor_name, @specialty, @contact_name, @phone, @email, @notes, @created_date)
  `);
  const now = new Date().toISOString();
  insertVendor.run({ vendor_name: 'Dell Tech Support', specialty: 'Laptop Repair', contact_name: 'Vikram Shah', phone: '+91 98200 11223', email: 'support@dell-partner.example', notes: null, created_date: now });
  insertVendor.run({ vendor_name: 'Lenovo Hardware Partner', specialty: 'Laptop Repair', contact_name: 'Priya Nair', phone: '+91 98450 33221', email: 'care@lenovo-partner.example', notes: null, created_date: now });
  insertVendor.run({ vendor_name: 'AppleCare Corporate', specialty: 'Laptop Repair', contact_name: null, phone: null, email: 'corporate@applecare.example', notes: null, created_date: now });
}

const hasSoftware = db.prepare('SELECT COUNT(*) AS c FROM syn_software_request').get().c > 0;
if (!hasSoftware) {
  const now = new Date().toISOString();
  const createdAt = now.slice(0, 16).replace('T', ' ');
  const info = db
    .prepare(
      `INSERT INTO syn_software_request
        (request_no, party_id, party_name, software_name, justification, estimated_cost, status_id, decided_by_party_name, decided_date, decline_reason, provisioned_date, created_date)
       VALUES ('', ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, ?)`
    )
    .run(empId, 'Ananya Rao', 'Adobe Photoshop', 'Needed for marketing asset editing on the campaign team.', 1675, 'Requested', createdAt);
  db.prepare('UPDATE syn_software_request SET request_no = ? WHERE request_id = ?').run(`SD-${100 + info.lastInsertRowid}`, info.lastInsertRowid);
}

console.log('Seed complete. Demo accounts:');
console.log('  Employee:      emp@irc.local        / Employee@123');
console.log('  Network Admin: admin@irc.local      / Admin@123');
console.log('  Network Admin: accountant@irc.local / Accountant@123');
console.log('  Vendor:        vendor@irc.local      / Vendor@123');
void adminId;
void vendorId;
void accountantId;
