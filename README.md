# VISD — Vasista Infra Service Desk

Standalone internal IT-ops app: a unified **Service Desk** (device complaints
+ paid-software requests) and an **Asset Management** register (company
assets, vendors, billing reports, and a laptop dispatch/procurement
workflow). Originally scaffolded from an `infra-release-control.html`
wireframe; structurally mirrors **Synapse** (vst-tms2.myvbiz.in) on purpose,
and its database schema is deliberately shaped to mirror Synapse's OFBiz
custom entities, so it can be ported into it later — see
[`docs/OFBIZ_PORTING_GUIDE.md`](docs/OFBIZ_PORTING_GUIDE.md) for the full spec
(kept in sync with the schema — always update it alongside any schema/route
change, so a future AI session can port this cold). Visually, VISD now
follows a newer internal design reference (`tms-today-redesign.html`, a
proposed "TMS_v2" redesign) rather than the currently-live Synapse theme —
see the porting guide's §4 design-decision note for what that means for the
port.

See the user manual (with screenshots) at [`docs/manual.html`](docs/manual.html)
(also available as [`docs/manual.pdf`](docs/manual.pdf)).

## Roles (v1 — scoped to 3, with a 4th demo seat for testing)

- **Employee** — raises device complaints and paid-software requests from one
  **Service Desk** screen (a single "+ New Request" button, pick the type,
  fields change accordingly; both types support up to 3 optional
  screenshot/photo attachments). Sees own history only, plus their own
  assigned assets (used to pick "which of my devices" when raising a
  complaint).
- **Network Admin** — triages device complaints (resolve, escalate, reject),
  approves/declines cost & replacement decisions, approves/declines/provisions
  software requests, and is the only role with access to **Asset Management**
  (company assets, the Vendor Master, billing reports, and the laptop
  dispatch/procurement workflow). A deployment can have more than one Network
  Admin account (the seed data includes a second "Accountant" seat); a
  non-primary admin's queues are scoped to unassigned items, items assigned to
  them, or items they themselves last actioned. Money-related decisions (a
  software request with a cost, or a vendor's repair-cost quote) must first be
  **assigned to a specific Network Admin** — only that person can then approve
  or decline it, and the decision is attributed (who + when) on the record
  itself; requests with no cost involved can be approved and closed directly
  by any admin.
- **Vendor** — sees repair tickets assigned to their vendor name under
  "Assigned Repairs" (works them through repair, cost quotes, parts delays,
  replacement recommendations, reassignment requests), plus a separate
  "Laptop Request" tab (a single combined list, status shown per row, "View"
  opens full details) for laptops a Network Admin has assigned to them for
  dispatch — fulfilled by uploading proof photos, delivery tracking, and
  optional comments. No access to Asset Management or to other vendors'
  tickets.

## Modules

1. **Service Desk** (Employee + Network Admin's landing page, `/service-desk`) —
   for Network Admin, a left-hand drill-down sidebar under one "Service Desk"
   parent, in this order: **Analytics**, **Asset Management**, **Device
   Problems**, **Software Requests** (Employee only sees the last two, in
   requester mode).
   - **Device Problems** (renamed from "Hardware Problems" — a device problem
     can be hardware or software-triage in nature) — branching ticket
     lifecycle (not a fixed stepper): triage → vendor escalation → cost
     approval / parts delay / replacement recommendation / vendor
     reassignment → resolved or rejected. Per-ticket comment thread between
     Vendor and Network Admin. SLA target by severity (High/Medium/Low), with
     the clock pausing while a ticket is blocked on someone else's decision.
   - **Software Requests** — a compact table (like Device Problems') with a
     status filter and search box. Network Admin approves, declines, or (once
     approved) marks provisioned. No-cost requests get a direct "Approve &
     Install" that closes them in one step; requests with a cost require
     assignment to a specific admin first.
   - **Analytics** (Network Admin only) — KPI strip (open/resolved complaints,
     total/allocated assets, pending software/cost approvals, laptop requests
     in progress, assets pending recovery), complaint status/severity
     distribution, recent activity feed, an "employees holding more than one
     laptop" callout, trend charts (monthly tickets, average ticket closure
     time, repeat-complaint detection for the same asset/month), and the full
     audit log at the very bottom of the page.
   - **Asset Management** (Network Admin only, renamed from "Infrastructure")
     — see module 2 below.
2. **Asset Management** (Network Admin only) — company asset register with:
   - **Company Assets** — **create-only** (there is no edit and no delete —
     only "Delist," a soft-status change that preserves full history for
     reporting; reassigning to a different employee is its own separate
     action, not a field edit). Add captures make/model/category, optional
     "Additional Serial Numbers" (e.g. an IMEI), and a backdatable "Asset
     Added On" date (defaults to today). Shows an "In Use" duration column and
     status as the same colored badge used everywhere else in the app.
   - **Assign Asset** — a dedicated full-list-plus-search screen (not inline
     on the assets table) for mapping assets to employees, with an "Assign"
     action opening a modal that offers a dropdown between "From Inventory"
     and "Request Vendor," plus Initiate Recovery / Mark Recovered actions for
     the Asset Recovery lifecycle (`Active` → `Recovery Initiated` → `Active`,
     unassigned, both steps attributed).
   - **Vendor Master** — with an option to create the vendor's own login on
     the spot; also an Excel bulk import/export path for the asset register
     (Download Template → fill → Import Excel; upserts by serial number).
   - **Laptop Requests** — Network Admin-initiated dispatch/procurement,
     distinct from Device Problems (employee-initiated complaints about a
     device they already have). Intake captures just contact/designation/
     type/location; the admin then either **assigns an existing asset from
     inventory** (closes the request immediately) or **requests a vendor**
     (enters laptop config + vendor here, not at intake) — the vendor then
     uploads dispatch photos, tracking details, and comments to fulfill it,
     and the admin does a final explicit "Close" to confirm delivery.
   - **Vendor Bill** and **Reports** (Monthly Billing — Vendor Wise / Active
     Employees & Assets / Pending Recovery) — a billing-period month picker,
     a company letterhead header (name/address/period), per-vendor or
     per-employee line items, and CSV export for each.
3. **Vendor's own view** — "Device Complaints" page (not under Service Desk,
   since Vendor never creates tickets), with the Assigned Repairs / Laptop
   Request sub-tabs described above.

Ticket numbering: device-problem tickets and software requests share one
`SD-` number sequence (never ambiguous about which type a number belongs to);
laptop dispatch requests use a separate `LR-` prefix.

## Run it

Backend:
```
cd server
cp .env.example .env   # then edit JWT_SECRET to a real random string
npm install
npm run seed            # creates irc.db with 4 demo users + sample data
npm run dev              # http://localhost:4000
```

Frontend:
```
cd client
npm install
npm run dev              # http://localhost:5173, proxies /api/rct to :4000
```

Demo accounts (from `npm run seed`):
| Role                    | Email                 | Password        |
|-------------------------|-----------------------|-----------------|
| Employee                | emp@irc.local         | Employee@123    |
| Network Admin           | admin@irc.local       | Admin@123       |
| Network Admin (2nd seat)| accountant@irc.local  | Accountant@123  |
| Vendor                  | vendor@irc.local      | Vendor@123      |

The second Network Admin login ("Accountant Employee") exists so the
money-approval assignment feature is actually testable end-to-end — assign a
cost decision to one admin from the other's login and confirm only the
assignee can act on it.

To reset all data, stop the server and delete `server/irc.db*` and
`server/uploads/`, then run `npm run seed` again.

## Database schema

Business-data tables are named `syn_*` and shaped (table names, column names,
the `*_id`/`*_date` split) to mirror the OFBiz custom entities they're meant
to become on the Synapse side — see
[`docs/OFBIZ_PORTING_GUIDE.md`](docs/OFBIZ_PORTING_GUIDE.md) for the full
entity-by-entity mapping and the services/roles/nav plan for that port.
Auth/session tables (`rct_users`, `rct_refresh_tokens`, `rct_activity`,
`rct_audit_log`) keep their original `rct_` naming since that's local-app
plumbing — real OFBiz `Party`/`UserLogin`/`SecurityGroup` play that role once
merged, so these are **not** part of the port.

## Porting into Synapse later

Everything is namespaced to make merging additive rather than invasive:

- **Backend**: all routes live under `/api/rct/*` (`server/src/index.js` mounts one `express.Router()` at that prefix). Mounting into Synapse's existing Express app is one `app.use('/api/rct', rctRouter)` line; no route name can collide. (The `rct_`/`RCT_` prefix is the project's original working name, kept internally after the product was renamed to VISD — renaming it everywhere would be a large mechanical change for no functional benefit.)
- **Frontend**: every CSS classname is prefixed `rct-` and every theme variable (`--rct-*`) is scoped to the `.rct-app` wrapper class instead of global `:root`, so it never touches Synapse's own design tokens or classnames. Routes live under `/service-desk`, `/infra`, `/complaints` (Vendor only) — `/software` and the old `/releases`/`/infra` paths still redirect into the right Service Desk tab for backward compatibility with old links.
- **Auth**: same shape as Synapse's — `POST /auth/login` returns `{ accessToken, user }`, refresh via an httpOnly cookie (`rct_refresh` here vs. Synapse's `synapse_refresh`), Bearer token on every request. `AuthContext.jsx` and `api/client.js` have a small, self-contained interface — swap them for Synapse's own auth context when merging, or keep both side by side if VISD stays a separate SPA mounted at a sub-path.
- Auth here is fully self-contained (local `rct_users` table with bcrypt) — it does **not** talk to OFBiz. The real port (see the porting guide) plans two new custom roles — **Network Admin** (tier `manager`) and **Vendor** (a new `vendor` tier, restricted to seeing only Service Desk) — created through Synapse's existing custom-role UI, no OFBiz code change needed for the roles themselves.
- File uploads (ticket screenshots, software-request screenshots, laptop-request dispatch photos) land in `server/uploads/{tickets,software,laptop-requests}/`, gitignored — the porting guide calls out using Synapse's existing S3 setup instead of replicating local disk storage.

## Development notes

- No git repository is initialized for this project — changes aren't version
  controlled, so be deliberate about destructive operations (the seed script
  is additive/idempotent and safe to re-run; it only inserts into tables that
  are currently empty).
- Both the backend (`node src/index.js`) and frontend (`npm run dev`, Vite)
  need to be running for the app to work; the frontend proxies `/api/rct/*`
  to `http://localhost:4000`.
