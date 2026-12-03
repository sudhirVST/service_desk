import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', '..', 'irc.db');

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// rct_ tables are auth/session plumbing local to this standalone sandbox —
// when this ships inside Synapse TMS, that role is played by real OFBiz
// Party/UserLogin/SecurityGroup entities instead, so these are NOT part of
// the OFBiz port and keep their original naming.
//
// syn_ tables are the Service Desk + Infrastructure business data — named
// and shaped to mirror the OFBiz custom entities they are meant to become
// (see docs/OFBIZ_PORTING_GUIDE.md). Table name -> entity name is a
// mechanical snake_case -> PascalCase conversion (syn_service_desk_ticket ->
// SynServiceDeskTicket), and every *_id/*_date column is meant to map 1:1
// onto an OFBiz camelCase field of the same shape (ticket_id -> ticketId).
db.exec(`
CREATE TABLE IF NOT EXISTS rct_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  vendor_name TEXT,
  initials TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rct_refresh_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES rct_users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- SynServiceDeskTicket — hardware complaints.
CREATE TABLE IF NOT EXISTS syn_service_desk_ticket (
  ticket_id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_no TEXT NOT NULL UNIQUE,
  party_id INTEGER NOT NULL REFERENCES rct_users(id),
  party_name TEXT NOT NULL,
  asset_serial TEXT NOT NULL,
  category TEXT NOT NULL,
  severity_id TEXT NOT NULL,
  description TEXT NOT NULL,
  status_id TEXT NOT NULL,
  step_index INTEGER NOT NULL DEFAULT 0,
  resolved_at_l1 INTEGER NOT NULL DEFAULT 0,
  vendor_name TEXT,
  cost_amount REAL,
  paused_ms REAL NOT NULL DEFAULT 0,
  pause_started_date TEXT,
  logged_date TEXT NOT NULL,
  last_updated_date TEXT NOT NULL
);

-- SynTicketStatusHistory — the status timeline shown on the ticket drawer.
CREATE TABLE IF NOT EXISTS syn_ticket_status_history (
  history_id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES syn_service_desk_ticket(ticket_id) ON DELETE CASCADE,
  event_date TEXT NOT NULL,
  event_text TEXT NOT NULL
);

-- SynTicketComment — discussion thread between Vendor and Network Admin on
-- a ticket (cost questions, requests for more detail, etc.) — separate from
-- the status timeline in syn_ticket_status_history.
CREATE TABLE IF NOT EXISTS syn_ticket_comment (
  comment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES syn_service_desk_ticket(ticket_id) ON DELETE CASCADE,
  author_party_id INTEGER NOT NULL REFERENCES rct_users(id),
  author_party_name TEXT NOT NULL,
  author_role_id TEXT NOT NULL,
  comment_text TEXT NOT NULL,
  created_date TEXT NOT NULL
);

-- SynTicketAttachment — optional screenshot/photo attached at ticket
-- creation (e.g. an error screenshot, a photo of physical damage).
CREATE TABLE IF NOT EXISTS syn_ticket_attachment (
  attachment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES syn_service_desk_ticket(ticket_id) ON DELETE CASCADE,
  photo_filename TEXT NOT NULL,
  original_name TEXT,
  uploaded_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rct_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  text TEXT NOT NULL
);

-- Uncapped, append-only audit trail (rct_activity above is just the last 25
-- for the dashboard widget). Nothing ever updates or deletes a row here —
-- that's what "tamper-evident" means at this scale, without a separate
-- write-once log store.
CREATE TABLE IF NOT EXISTS rct_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  actor_name TEXT,
  actor_role TEXT,
  text TEXT NOT NULL
);

-- SynSoftwareRequest — paid software/license requests.
CREATE TABLE IF NOT EXISTS syn_software_request (
  request_id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_no TEXT NOT NULL UNIQUE,
  party_id INTEGER NOT NULL REFERENCES rct_users(id),
  party_name TEXT NOT NULL,
  software_name TEXT NOT NULL,
  justification TEXT NOT NULL,
  estimated_cost REAL,
  status_id TEXT NOT NULL,
  decided_by_party_name TEXT,
  decided_date TEXT,
  decline_reason TEXT,
  provisioned_date TEXT,
  created_date TEXT NOT NULL
);

-- SynSoftwareAttachment — optional screenshot/photo attached at request
-- creation (e.g. a licensing error, a quote screenshot).
CREATE TABLE IF NOT EXISTS syn_software_attachment (
  attachment_id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES syn_software_request(request_id) ON DELETE CASCADE,
  photo_filename TEXT NOT NULL,
  original_name TEXT,
  uploaded_date TEXT NOT NULL
);

-- SynAsset — Infra Database: company assets (laptops/hardware).
CREATE TABLE IF NOT EXISTS syn_asset (
  asset_id INTEGER PRIMARY KEY AUTOINCREMENT,
  serial_number TEXT NOT NULL UNIQUE,
  make_name TEXT,
  model_name TEXT,
  category TEXT NOT NULL DEFAULT 'Laptop',
  assigned_party_id INTEGER REFERENCES rct_users(id),
  assigned_party_name TEXT,
  status_id TEXT NOT NULL DEFAULT 'Active',
  vendor_name TEXT,
  monthly_rent REAL,
  purchase_date TEXT,
  notes TEXT,
  created_date TEXT NOT NULL
);

-- SynWifiCircuit — Infra Database: connectivity spend.
CREATE TABLE IF NOT EXISTS syn_wifi_circuit (
  circuit_id INTEGER PRIMARY KEY AUTOINCREMENT,
  site_name TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  plan_name TEXT,
  monthly_cost REAL NOT NULL,
  bandwidth TEXT,
  contract_end_date TEXT,
  notes TEXT,
  created_date TEXT NOT NULL
);

-- SynProject — lookup for server cost attribution.
CREATE TABLE IF NOT EXISTS syn_project (
  project_id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_name TEXT NOT NULL UNIQUE,
  description TEXT,
  created_date TEXT NOT NULL
);

-- SynServer — Infra Database: project-wise server spend.
CREATE TABLE IF NOT EXISTS syn_server (
  server_id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES syn_project(project_id),
  project_name TEXT,
  server_name TEXT NOT NULL,
  provider_name TEXT,
  spec_text TEXT,
  environment_id TEXT NOT NULL DEFAULT 'Production',
  monthly_cost REAL NOT NULL,
  notes TEXT,
  created_date TEXT NOT NULL
);

-- SynVendor — Vendor Master: the servicing companies referenced (by name)
-- from asset "Service Vendor" and from ticket escalation/reassignment.
-- Deliberately kept as a name-string reference on the tables above rather
-- than a vendor_id FK, so it doesn't ripple into the Vendor login/queue
-- matching logic on rct_users — see OFBIZ_PORTING_GUIDE.md for the note on
-- what a real OFBiz port would do differently here (Party with a VENDOR role).
CREATE TABLE IF NOT EXISTS syn_vendor (
  vendor_id INTEGER PRIMARY KEY AUTOINCREMENT,
  vendor_name TEXT NOT NULL UNIQUE,
  specialty TEXT,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  notes TEXT,
  created_date TEXT NOT NULL
);

-- SynLaptopRequest — Network Admin assigns a new/replacement laptop to an
-- employee via a vendor; the vendor fulfills by uploading proof photos and
-- delivery tracking. Distinct from SynServiceDeskTicket (which is complaints
-- about laptops employees already have) — this is the dispatch/procurement
-- side, admin-initiated rather than employee-initiated.
CREATE TABLE IF NOT EXISTS syn_laptop_request (
  request_id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_no TEXT NOT NULL UNIQUE,
  assigned_party_id INTEGER NOT NULL REFERENCES rct_users(id),
  assigned_party_name TEXT NOT NULL,
  laptop_details TEXT NOT NULL,
  vendor_name TEXT NOT NULL,
  status_id TEXT NOT NULL DEFAULT 'Assigned',
  tracking_details TEXT,
  vendor_comments TEXT,
  created_date TEXT NOT NULL,
  fulfilled_date TEXT
);

-- SynLaptopRequestPhoto — the vendor's proof-of-dispatch photos (laptop +
-- packaging), one-to-many per request.
CREATE TABLE IF NOT EXISTS syn_laptop_request_photo (
  photo_id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL REFERENCES syn_laptop_request(request_id) ON DELETE CASCADE,
  photo_filename TEXT NOT NULL,
  original_name TEXT,
  uploaded_date TEXT NOT NULL
);

-- Shared "SD-" numbering sequence across every Service Desk request type
-- (hardware tickets and software requests alike) — a single counter table so
-- SD-numbers are guaranteed unique across both, never just per-table unique.
CREATE TABLE IF NOT EXISTS syn_ticket_sequence (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  next_number INTEGER NOT NULL
);
`);

db.prepare('INSERT OR IGNORE INTO syn_ticket_sequence (id, next_number) VALUES (1, 3000)').run();

// Mints the next number in the shared SD- sequence. better-sqlite3 runs
// synchronously on a single connection, so this read-modify-write has no
// race condition to worry about within this process.
export function nextServiceDeskNumber() {
  db.prepare('UPDATE syn_ticket_sequence SET next_number = next_number + 1 WHERE id = 1').run();
  return db.prepare('SELECT next_number FROM syn_ticket_sequence WHERE id = 1').get().next_number;
}

// Idempotent column migration for a schema added after the initial release
// (better-sqlite3 has no migration framework, and CREATE TABLE IF NOT EXISTS
// above won't add columns to an existing table).
function ensureColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

// Money-related approvals (software request cost, hardware repair cost) must
// be assigned to a specific Network Admin before anyone can act on them —
// added after the initial release, so these are additive columns rather than
// part of the CREATE TABLE above.
ensureColumn('syn_software_request', 'assigned_approver_party_id', 'assigned_approver_party_id INTEGER REFERENCES rct_users(id)');
ensureColumn('syn_software_request', 'assigned_approver_party_name', 'assigned_approver_party_name TEXT');
ensureColumn('syn_service_desk_ticket', 'assigned_approver_party_id', 'assigned_approver_party_id INTEGER REFERENCES rct_users(id)');
ensureColumn('syn_service_desk_ticket', 'assigned_approver_party_name', 'assigned_approver_party_name TEXT');
// A single "primary" Network Admin sees every ticket/request for oversight;
// other Network Admin accounts (e.g. Accountant) only see items that are
// unassigned or assigned to them — see software.routes.js / complaints.routes.js.
ensureColumn('rct_users', 'is_primary_admin', 'is_primary_admin INTEGER NOT NULL DEFAULT 0');

// Asset Recovery lifecycle — a Network Admin initiates recovery of an
// assigned asset, then marks it Recovered once the physical unit is back.
// Both steps are attributed (party id + name) for audit purposes.
ensureColumn('syn_asset', 'recovery_initiated_date', 'recovery_initiated_date TEXT');
ensureColumn('syn_asset', 'recovery_initiated_by_party_id', 'recovery_initiated_by_party_id INTEGER REFERENCES rct_users(id)');
ensureColumn('syn_asset', 'recovery_initiated_by_party_name', 'recovery_initiated_by_party_name TEXT');
ensureColumn('syn_asset', 'recovered_date', 'recovered_date TEXT');
ensureColumn('syn_asset', 'recovered_by_party_id', 'recovered_by_party_id INTEGER REFERENCES rct_users(id)');
ensureColumn('syn_asset', 'recovered_by_party_name', 'recovered_by_party_name TEXT');
ensureColumn('syn_asset', 'additional_serials', 'additional_serials TEXT');

// Full attribution for money-related decisions — every approval action was
// already timestamped, but the actor was only ever recorded by name. These
// add a stored numeric user id alongside, so audit queries don't have to
// infer "who approved this" from assigned_approver_party_id (which can be
// reassigned/reused for other purposes on the same row).
ensureColumn('syn_software_request', 'decided_by_party_id', 'decided_by_party_id INTEGER REFERENCES rct_users(id)');
ensureColumn('syn_service_desk_ticket', 'cost_decided_by_party_id', 'cost_decided_by_party_id INTEGER REFERENCES rct_users(id)');
ensureColumn('syn_service_desk_ticket', 'cost_decided_by_party_name', 'cost_decided_by_party_name TEXT');
ensureColumn('syn_service_desk_ticket', 'cost_decided_date', 'cost_decided_date TEXT');
ensureColumn('rct_audit_log', 'actor_id', 'actor_id INTEGER REFERENCES rct_users(id)');

// Network team request: structured spec fields for Laptop/Mobile assets,
// captured either directly by a Network Admin (Add Asset) or by a vendor at
// laptop-request fulfillment time (same fields, so both creation paths
// produce equally-complete records). Free text, not enums — RAM/SSD/etc.
// vary too much across vendors to usefully constrain.
ensureColumn('syn_asset', 'ram', 'ram TEXT');
ensureColumn('syn_asset', 'ssd', 'ssd TEXT');
ensureColumn('syn_asset', 'processor', 'processor TEXT');
ensureColumn('syn_asset', 'generation', 'generation TEXT');
ensureColumn('syn_asset', 'adaptor', 'adaptor TEXT');

// Backfill: software requests decided before assigned_approver_party_id
// existed (e.g. the no-cost auto-approve path) left it NULL, which the
// visibility filter reads as "unassigned, visible to everyone" — attribute
// them to whoever actually decided them so they stop leaking into every
// Network Admin's list.
db.prepare(
  `UPDATE syn_software_request
   SET assigned_approver_party_id = (SELECT id FROM rct_users WHERE name = syn_software_request.decided_by_party_name),
       assigned_approver_party_name = decided_by_party_name
   WHERE assigned_approver_party_id IS NULL
     AND decided_by_party_name IS NOT NULL
     AND EXISTS (SELECT 1 FROM rct_users WHERE name = syn_software_request.decided_by_party_name)`
).run();

// Laptop requests now start in "Pending Assignment" with no vendor chosen yet
// (Network Admin checks with a vendor before dispatching) — but the original
// CREATE TABLE above has vendor_name NOT NULL. SQLite can't drop a NOT NULL
// constraint via ALTER TABLE, so rebuild the table when that's still the case;
// safe because this only ever holds demo/test data.
{
  const vendorNameCol = db.prepare("PRAGMA table_info(syn_laptop_request)").all().find((c) => c.name === 'vendor_name');
  if (vendorNameCol && vendorNameCol.notnull) {
    // syn_laptop_request_photo has a FK referencing this table by name — the
    // standard SQLite-recommended sequence for an FK-referenced table rebuild
    // is to disable FK enforcement for the duration, so the reference resolves
    // cleanly once the table exists again under the same name.
    db.pragma('foreign_keys = OFF');
    db.exec(`
      ALTER TABLE syn_laptop_request RENAME TO syn_laptop_request_old;
      CREATE TABLE syn_laptop_request (
        request_id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_no TEXT NOT NULL UNIQUE,
        assigned_party_id INTEGER NOT NULL REFERENCES rct_users(id),
        assigned_party_name TEXT NOT NULL,
        laptop_details TEXT NOT NULL,
        vendor_name TEXT,
        status_id TEXT NOT NULL DEFAULT 'Assigned',
        tracking_details TEXT,
        vendor_comments TEXT,
        created_date TEXT NOT NULL,
        fulfilled_date TEXT
      );
      INSERT INTO syn_laptop_request SELECT * FROM syn_laptop_request_old;
      DROP TABLE syn_laptop_request_old;
    `);
    // The RENAME above silently rewrote syn_laptop_request_photo's FK text to
    // point at "syn_laptop_request_old" (confirmed via PRAGMA foreign_key_check
    // after a first pass of this migration) — SQLite updates child FK
    // definitions on a parent rename, and dropping/recreating the parent under
    // its original name doesn't repoint them back. Rebuild the child table too
    // so its FK is correct again.
    db.exec(`
      ALTER TABLE syn_laptop_request_photo RENAME TO syn_laptop_request_photo_old;
      CREATE TABLE syn_laptop_request_photo (
        photo_id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL REFERENCES syn_laptop_request(request_id) ON DELETE CASCADE,
        photo_filename TEXT NOT NULL,
        original_name TEXT,
        uploaded_date TEXT NOT NULL
      );
      INSERT INTO syn_laptop_request_photo SELECT * FROM syn_laptop_request_photo_old;
      DROP TABLE syn_laptop_request_photo_old;
    `);
    db.pragma('foreign_keys = ON');
  }
}

// Independent, separately-guarded repair for the FK-rewrite side effect above
// — needed because the block above only runs once (guarded on vendor_name's
// NOT NULL flag) and a database that already went through it before this fix
// existed would otherwise be stuck with the dangling reference forever.
{
  const photoTableSql = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'syn_laptop_request_photo'").get()?.sql || '';
  if (photoTableSql.includes('syn_laptop_request_old')) {
    db.pragma('foreign_keys = OFF');
    db.exec(`
      ALTER TABLE syn_laptop_request_photo RENAME TO syn_laptop_request_photo_old;
      CREATE TABLE syn_laptop_request_photo (
        photo_id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL REFERENCES syn_laptop_request(request_id) ON DELETE CASCADE,
        photo_filename TEXT NOT NULL,
        original_name TEXT,
        uploaded_date TEXT NOT NULL
      );
      INSERT INTO syn_laptop_request_photo SELECT * FROM syn_laptop_request_photo_old;
      DROP TABLE syn_laptop_request_photo_old;
    `);
    db.pragma('foreign_keys = ON');
  }
}

// Laptop Request intake was redesigned: creation now only captures contact
// details for Network Admin follow-up (laptop_details/config is filled in
// later, only for the vendor-dispatch path) — so laptop_details must become
// nullable, and new columns are needed for the intake fields, which asset was
// used when fulfilled straight from inventory, and who closed the request.
ensureColumn('syn_laptop_request', 'contact_number', 'contact_number TEXT');
ensureColumn('syn_laptop_request', 'designation', 'designation TEXT');
ensureColumn('syn_laptop_request', 'request_type', 'request_type TEXT');
ensureColumn('syn_laptop_request', 'work_location', 'work_location TEXT');
ensureColumn('syn_laptop_request', 'fulfilled_asset_serial', 'fulfilled_asset_serial TEXT');
ensureColumn('syn_laptop_request', 'closed_date', 'closed_date TEXT');
ensureColumn('syn_laptop_request', 'closed_by_party_id', 'closed_by_party_id INTEGER REFERENCES rct_users(id)');
ensureColumn('syn_laptop_request', 'closed_by_party_name', 'closed_by_party_name TEXT');

db.prepare("UPDATE syn_laptop_request SET status_id = 'Assessment' WHERE status_id = 'Pending Assignment'").run();

{
  const laptopDetailsCol = db.prepare("PRAGMA table_info(syn_laptop_request)").all().find((c) => c.name === 'laptop_details');
  if (laptopDetailsCol && laptopDetailsCol.notnull) {
    db.pragma('foreign_keys = OFF');
    db.exec(`
      ALTER TABLE syn_laptop_request RENAME TO syn_laptop_request_old;
      CREATE TABLE syn_laptop_request (
        request_id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_no TEXT NOT NULL UNIQUE,
        assigned_party_id INTEGER NOT NULL REFERENCES rct_users(id),
        assigned_party_name TEXT NOT NULL,
        laptop_details TEXT,
        vendor_name TEXT,
        status_id TEXT NOT NULL DEFAULT 'Assessment',
        tracking_details TEXT,
        vendor_comments TEXT,
        created_date TEXT NOT NULL,
        fulfilled_date TEXT,
        contact_number TEXT,
        designation TEXT,
        request_type TEXT,
        work_location TEXT,
        fulfilled_asset_serial TEXT,
        closed_date TEXT,
        closed_by_party_id INTEGER REFERENCES rct_users(id),
        closed_by_party_name TEXT
      );
      INSERT INTO syn_laptop_request (
        request_id, request_no, assigned_party_id, assigned_party_name, laptop_details, vendor_name,
        status_id, tracking_details, vendor_comments, created_date, fulfilled_date,
        contact_number, designation, request_type, work_location, fulfilled_asset_serial,
        closed_date, closed_by_party_id, closed_by_party_name
      )
      SELECT
        request_id, request_no, assigned_party_id, assigned_party_name, laptop_details, vendor_name,
        status_id, tracking_details, vendor_comments, created_date, fulfilled_date,
        contact_number, designation, request_type, work_location, fulfilled_asset_serial,
        closed_date, closed_by_party_id, closed_by_party_name
      FROM syn_laptop_request_old;
      DROP TABLE syn_laptop_request_old;
    `);
    // Same FK-rewrite side effect as the vendor_name rebuild above — repair
    // syn_laptop_request_photo's FK back to the real table name.
    db.exec(`
      ALTER TABLE syn_laptop_request_photo RENAME TO syn_laptop_request_photo_old;
      CREATE TABLE syn_laptop_request_photo (
        photo_id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL REFERENCES syn_laptop_request(request_id) ON DELETE CASCADE,
        photo_filename TEXT NOT NULL,
        original_name TEXT,
        uploaded_date TEXT NOT NULL
      );
      INSERT INTO syn_laptop_request_photo SELECT * FROM syn_laptop_request_photo_old;
      DROP TABLE syn_laptop_request_photo_old;
    `);
    db.pragma('foreign_keys = ON');
  }
}

// One-time cleanup of the pre-OFBiz-mirror rct_ business tables, for any
// existing local irc.db that still has the old schema. A straight ALTER
// TABLE RENAME only renames the table, not its (also renamed) columns, and
// this only ever held seed/demo/test data, so the simplest safe migration is
// to drop the old table and let `npm run seed` repopulate the new one —
// nothing here is data anyone depends on keeping.
function dropIfExists(oldName) {
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(oldName);
  if (exists) db.exec(`DROP TABLE ${oldName}`);
}
dropIfExists('rct_complaint_log');
dropIfExists('rct_complaint_comments');
dropIfExists('rct_complaints');
dropIfExists('rct_software_requests');
dropIfExists('rct_assets');
dropIfExists('rct_wifi_circuits');
dropIfExists('rct_servers');
dropIfExists('rct_projects');
dropIfExists('rct_vendors');

export function logActivity(text, actor) {
  const ts = new Date().toISOString();
  db.prepare('INSERT INTO rct_activity (ts, text) VALUES (?, ?)').run(ts, text);
  db.prepare(
    'DELETE FROM rct_activity WHERE id NOT IN (SELECT id FROM rct_activity ORDER BY id DESC LIMIT 25)'
  ).run();
  db.prepare('INSERT INTO rct_audit_log (ts, actor_id, actor_name, actor_role, text) VALUES (?, ?, ?, ?, ?)').run(
    ts,
    actor?.id || null,
    actor?.name || null,
    actor?.role || null,
    text
  );
}
