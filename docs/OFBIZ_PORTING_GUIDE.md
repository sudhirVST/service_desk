# Porting Service Desk + Infrastructure into Synapse TMS (OFBiz)

**Status:** VISD (this project) has been reshaped into a testable, OFBiz-schema-shaped
reference implementation. Synapse TMS (`Tms_v2`) has **not** been touched. This
document is the spec for porting the verified logic across, kept up to date as
VISD evolves.

**Last full sync: 2026-09-19**, against the live `server/src/db/index.js` schema and
every route file, after a large batch of work since the previous sync (which only
covered through the Laptop Request workflow's *first* draft and the nav
consolidation). This sync added/corrected: the Laptop Request workflow's actual
final shape (a 4-state lifecycle with two resolution paths, not the 2-state
`Assigned`→`Fulfilled` the previous draft described), Asset Recovery, the
create-only/no-edit/no-delete asset rule, ticket/software-request photo
attachments, full money-decision attribution (`decided_by_party_id`,
`cost_decided_by_party_id/name/date`, `rct_audit_log.actor_id`), Additional
Serial Numbers + backdatable Asset Added On, Vendor Bill + Reports, the
Asset Management rename (was "Infrastructure") and its new tab set, the
Hardware→Device Problems rename, the sidebar drill-down nav restructuring, a
visual re-theme, and (same-day follow-up) the Assign-modal dropdown wording,
the reassign-only-shows-unassigned-assets fix, and button-styled row actions.
The user manual (`docs/manual.html`/`.pdf`) was fully regenerated in the same
pass — treat it as current too, not just this porting doc.

**Second same-day follow-up (Network team request):** combined Make & Model
entry for Laptop/Mobile assets, five new spec columns (RAM/SSD/Processor/
Generation/Adaptor) capturable both directly (Add Asset) and via vendor
laptop-request fulfillment, and a client-side-only "Repair History" column
(ticket count + health-dot + popup) on Company Assets. See the `SynServiceDeskAsset`
entity section (§1) and the Repair History note in §2.

**Third same-day follow-up — closing out this round of Network team
requests, session concluded 2026-09-19:**
- The five spec fields are **required** on vendor fulfillment (both
  client-side and server-side, 400 if blank) but stay **optional** on a
  direct Add Asset — see the updated `synFulfillLaptopRequest` row in §2.
- The Excel bulk-import template and import service were updated to match
  the combined Make & Model convention and carry the five spec fields too —
  see the revised template column list in §2's Infrastructure services
  table. Re-importing a row against the new template also now explicitly
  clears any stale `modelName` a pre-existing row had from the old
  separate-columns template, so Make/Model never ends up duplicated on
  display.
- Company Assets gained a plain-text **search box** (client-side, filters by
  serial/make/model/category/vendor/employee — no new service) and a
  **Refresh** button; the same Refresh button (re-running the existing data
  fetch, no new service) was added to every other listing screen too: Device
  Problems, Software Requests, Analytics, and the Vendor's Laptop Request
  list. Purely a UI affordance for manually clearing staleness — nothing to
  port on the OFBiz side beyond wiring an equivalent "reload" action into
  each screen.
- The **"Rent by Vendor" summary table and the "Monthly Rent" column were
  removed from Company Assets** (monthly rent is still fully visible and
  functional in Vendor Bill and Reports → Monthly Billing — this was a
  display-declutter on one specific screen, not a data or feature removal).
- The vendor's Laptop Request row now shows the Network Admin's free-text
  laptop config (`laptopDetails`) as a second line directly in the list, not
  only inside the "View" detail modal — purely a display change, same field.
- "Asset Added On" now displays a 12-hour local time alongside the date
  (e.g. "2026-09-19, 4:23PM"), not just the date — see the `created_date`
  note in §1's `SynServiceDeskAsset` table for the expected 5:30AM-on-backdated-rows
  artifact this produces in IST.

The user manual was regenerated once more in this same session to **v3.2**,
with fresh screenshots for every change above — it and this porting doc are
both current as of the end of this session.

**Standing instruction for whoever works on VISD next (human or AI): this
document must stay in sync with the actual code.** Whenever a schema column,
route, status value, or major UI structure changes, update the matching
section here in the same session — don't let this drift again the way it did
between the last two syncs. A future AI session should be able to open this
file cold and have everything it needs to port VISD into TMS_v2 without
re-deriving any of it from the SQLite schema or route files by hand.

## Non-negotiables

- **Nothing in existing TMS_V2 screens may break.** Every change this port makes
  is additive: new entities, new services, new proxy routes, a new nav
  section. No existing entity, service, route, permission, or component is
  modified. If a step ever seems to require touching shared code beyond the
  one documented exception (the `isVisible()` nav tweak in §3), stop and
  reconsider the approach rather than doing it.
- **Every Service Desk ticket — hardware or software — uses the `SD-` prefix**,
  drawn from one shared numbering sequence (§1, `SynServiceDeskSequence`).
  There is no `TCK-`/`SWR-` split anymore; a single SD-number space spans both
  ticket types so a number is never ambiguous about which entity it belongs to.
  Laptop dispatch requests use their own separate `LR-` prefix (see the
  `SynLaptopRequest` note in §1 for why).
- **Everything new is tagged/named as Service Desk's own** (`Syn*` entities,
  `service_desk`/`infrastructure` tab ids, `view_service_desk`/`manage_service_desk`/
  `view_infrastructure` permissions) — never reusing or repurposing an existing
  TMS type, status, or category value, even where one looks superficially
  similar (e.g. Support's ticket types). This is what makes "additive, never
  breaking" actually true rather than just a good intention.

## Why this approach

Synapse TMS is a single Express server (`server.ts`) that is a pure REST proxy in
front of Apache OFBiz 24 — there is no general-purpose SQL database on the Node
side to just "add tables to." All real business data lives in OFBiz entities,
read/written exclusively through custom OFBiz Groovy services. There was also no
way to run OFBiz locally on this machine to test against (see "Test strategy"
below), so writing untested Groovy directly was too risky.

Instead: VISD's SQLite schema and Express routes were renamed/reshaped to mirror
what the eventual OFBiz entities and services will look like — table names,
column names, and the split between "id" fields and "date" fields all follow
OFBiz's `Syn*` custom-entity conventions (see `ofbiz-backend/component/synapsetms/entitydef/SynapseEntities.xml`
in Tms_v2 for the existing style this matches). Every route's business logic
(SLA computation, the ticket status state machine, vendor escalation, Excel
import, the laptop dispatch workflow, asset lifecycle, cost/approval
attribution) was verified working end-to-end against this shape in VISD.
Porting is now a mechanical translation: each `syn_*` SQLite table becomes an
OFBiz entity with the same fields, and each Express route handler becomes an
OFBiz Groovy service with the same logic, proxied by a thin `server.ts` route
exactly like every other endpoint already is.

**Test strategy note:** this machine has 5.9GB RAM (under 1GB free at time of
writing) — not enough to run OFBiz 24 + its DB locally without destabilizing
everything else. The actual OFBiz-side implementation (entity XML + Groovy
services below) will need to be written by someone with a real OFBiz
environment (or on a machine that can run one), following this spec, and
verified there. VISD remains the executable reference for exactly how each
piece of business logic should behave — and now also has a Playwright/Python
sanity-test suite at `tests/` (see `tests/README.md`) that exercises every
major flow end-to-end against the live app; treat those scripts as executable
acceptance criteria when verifying the OFBiz-side port behaves identically.

---

## 1. Entity mapping

Table name → entity name is mechanical: `syn_service_desk_ticket` →
`SynServiceDeskTicket`. Column name → field name is mechanical: `snake_case` →
`camelCase` (`ticket_id` → `ticketId`, `logged_date` → `loggedDate`).

`rct_users` / `rct_refresh_tokens` / `rct_activity` / `rct_audit_log` are **not**
part of this port — that's auth/session plumbing VISD needed as a standalone
app. In TMS, the real OFBiz `Party` / `UserLogin` / `SecurityGroup` /
`UserLoginSecurityGroup` entities already play that role. The one exception is
`rct_users.is_primary_admin` — see the callout at the end of this section,
because it encodes a real business rule (visibility scoping across multiple
Network Admin accounts) that needs an equivalent in the OFBiz port, not just a
column to ignore.

### SynServiceDeskSequence — the shared SD- numbering counter

```xml
<entity entity-name="SynServiceDeskSequence" package-name="com.synapse.tms"
        table-name="SYN_SERVICE_DESK_SEQ">
    <field name="seqId" type="id"/>          <!-- always the literal value "1" -->
    <field name="nextNumber" type="numeric"/>
</entity>
```

One row, atomically incremented (`nextNumber = nextNumber + 1`, then read back)
every time *any* Service Desk request is minted — a hardware ticket or a
software request (laptop dispatch requests use their own separate sequence,
see the `SynLaptopRequest` note below). This is what guarantees `SD-3001`,
`SD-3002`, `SD-3003`... never collide across the two request types, even
though they live in two different entities. VISD reference:
`server/src/db/index.js`'s `nextServiceDeskNumber()` (table: `syn_ticket_sequence`,
seeded to start at 3000). Because OFBiz's entity engine has its own
`SequenceValueItem` mechanism for auto-numbering, an alternative to a
hand-rolled counter entity is to reuse that directly for a `seqName` of
`"SynServiceDesk"` — either is fine, but whichever is chosen, **both creation
services below must share the exact same sequence**, not one each.

### SynServiceDeskTicket (was `syn_service_desk_ticket`, VISD's hardware/device complaints)

Displayed in the UI as **"Device Problems"** (renamed from "Hardware Problems"
this session — device problems can be hardware OR software-triage in nature,
e.g. a driver issue). The internal tab key/route paths still literally say
`hardware` everywhere in code (only the user-facing label changed) — don't be
thrown by the mismatch when reading `ServiceDeskPage.jsx`/`Layout.jsx`.

| Column (SQLite) | Field (OFBiz) | Type | Notes |
|---|---|---|---|
| ticket_id | ticketId | numeric, PK (seq) | internal sequence PK |
| ticket_no | ticketNo | id-long-ne | `SD-` + shared sequence number, unique |
| party_id | partyId | id | requester — real OFBiz `Party.partyId` |
| party_name | partyName | name | denormalized display name |
| asset_serial | assetSerial | id | the laptop's serial number |
| category | category | short-varchar | e.g. "Battery / Power" |
| severity_id | severityId | id | Low / Medium / High |
| description | description | very-long | |
| status_id | statusId | id | see status list below |
| step_index | stepIndex | numeric | 0-4, "how far along" (see `COMPLAINT_STEP_INDEX`) |
| resolved_at_l1 | resolvedAtL1 | indicator | Y/N — resolved at triage without vendor involvement |
| vendor_name | vendorName | name | **deliberately a name string, not a vendorId FK** — see note below |
| cost_amount | costAmount | currency-precise | vendor's repair quote |
| assigned_approver_party_id | assignedApproverPartyId | id | which Network Admin the cost decision is assigned to — see the money-approval note below |
| assigned_approver_party_name | assignedApproverPartyName | name | denormalized display name; also doubles as "last admin who triaged/actioned this ticket" for non-primary-admin visibility scoping (see `setStatus()`'s `owner` param in the reference file) |
| cost_decided_by_party_id | costDecidedByPartyId | id | **added 2026-09-19** — the admin who actually approved/declined the cost, separate from `assignedApproverPartyId` above so the decision stays attributable even if that field is later reused |
| cost_decided_by_party_name | costDecidedByPartyName | name | |
| cost_decided_date | costDecidedDate | date-time | |
| paused_ms | pausedMs | numeric | accumulated SLA-clock pause time |
| pause_started_date | pauseStartedDate | date-time | null when not currently paused |
| logged_date | loggedDate | date-time | |
| last_updated_date | lastUpdatedDate | date-time | |

Status values (`status_id`): `Logged`, `L1 Review`, `L2 Vendor Assigned`, `Cost Approval Pending`,
`In Repair`, `Awaiting Parts`, `Replacement Recommended`, `Reassignment Requested`, `Resolved`, `Rejected`.
Terminal: `Resolved`, `Rejected`. SLA-pause statuses: `Cost Approval Pending`,
`Replacement Recommended`, `Reassignment Requested`, `Awaiting Parts`. Exact source: `server/src/lib/constants.js`.

**On `vendor_name` not being a FK:** a real OFBiz port would more properly model
a vendor as a `Party` with a `VENDOR` role. This was deliberately *not* done
here because it would ripple into how a Vendor's login resolves "which
tickets are mine" (today: exact string match against the servicing company's
display name) and touch the login-matching logic. Recommendation for the real
port: keep the name-string match for now (create a `SynVendorUser` join
entity — see below — instead of threading `vendorId` through the ticket), and
revisit normalizing to a true Party/VENDOR-role relationship as a later
improvement once the port is stable.

**On the money-approval assignment gate:** a ticket with a vendor-quoted repair
cost (`Cost Approval Pending`) must first be assigned to a *specific* Network
Admin (`assign-approver`) before anyone can approve or decline it — only that
person can then act. Software requests with an estimated cost work the same
way (see `SynSoftwareRequest` below). This exists so money decisions are
always individually accountable, not "any admin happened to click approve."
VISD reference: `requireCostAssignee()`/`requireAssignee()` in the respective
route files.

### SynTicketStatusHistory (was `syn_ticket_status_history`)

| Column | Field | Notes |
|---|---|---|
| history_id | historyId | PK |
| ticket_id | ticketId | FK → SynServiceDeskTicket |
| event_date | eventDate | |
| event_text | eventText | human-readable line, e.g. "Escalated to vendor — assigned to Dell Tech Support." |

This is the timeline shown in the ticket drawer's "Progress" section — append-only, never edited.

### SynTicketComment (was `syn_ticket_comment`)

| Column | Field | Notes |
|---|---|---|
| comment_id | commentId | PK |
| ticket_id | ticketId | FK |
| author_party_id | authorPartyId | |
| author_party_name | authorPartyName | |
| author_role_id | authorRoleId | the role the author was acting as when they commented |
| comment_text | commentText | |
| created_date | createdDate | |

Discussion thread between Vendor and Network Admin — separate from the status timeline.

### SynTicketAttachment (was `syn_ticket_attachment`) — **new since last sync**

| Column | Field | Notes |
|---|---|---|
| attachment_id | attachmentId | PK |
| ticket_id | ticketId | FK → SynServiceDeskTicket, cascade delete |
| photo_filename | photoFilename | stored filename (VISD: local disk; TMS should use S3, see §5) |
| original_name | originalName | filename the employee uploaded |
| uploaded_date | uploadedDate | |

Optional screenshot/photo attached at ticket creation (e.g. an error
screenshot, a photo of physical damage) — up to 3 per ticket. One-to-many,
same shape/pattern as `SynLaptopRequestPhoto` and `SynSoftwareAttachment`
below. VISD reference: `complaints.routes.js`'s `upload.array('photos', 3)`
on `POST /` and the `GET /:ticketNo/attachments/:filename` route.

### SynSoftwareRequest (was `syn_software_request`)

| Column | Field | Notes |
|---|---|---|
| request_id | requestId | PK |
| request_no | requestNo | `SD-` + shared sequence number, unique |
| party_id | partyId | requester |
| party_name | partyName | |
| software_name | softwareName | |
| justification | justification | |
| estimated_cost | estimatedCost | nullable |
| status_id | statusId | Requested / Approved / Declined / Provisioned |
| assigned_approver_party_id | assignedApproverPartyId | id | which Network Admin a cost-bearing request is assigned to — same gate as tickets, see above |
| assigned_approver_party_name | assignedApproverPartyName | name | |
| decided_by_party_id | decidedByPartyId | id | **added 2026-09-19** — the admin who approved/declined, alongside the pre-existing name field |
| decided_by_party_name | decidedByPartyName | who approved/declined |
| decided_date | decidedDate | |
| decline_reason | declineReason | |
| provisioned_date | provisionedDate | |
| created_date | createdDate | |

No-cost requests skip the assignment gate entirely — any admin can
approve-and-install in one step (sets `status_id` straight to `Provisioned`).
A cost-bearing request must be assigned first, same rule as tickets above.

### SynSoftwareAttachment (was `syn_software_attachment`) — **new since last sync**

| Column | Field | Notes |
|---|---|---|
| attachment_id | attachmentId | PK |
| request_id | requestId | FK → SynSoftwareRequest, cascade delete |
| photo_filename | photoFilename | |
| original_name | originalName | |
| uploaded_date | uploadedDate | |

Same optional-attachment pattern as `SynTicketAttachment`, up to 3 photos,
attached at request creation.

### SynLaptopRequest (was `syn_laptop_request`) — laptop dispatch/procurement

**Completely redesigned since the last sync — do not port the old
`Assigned`→`Fulfilled` two-state description if you find it anywhere else
(e.g. a stale Claude Doc); this table below is current truth.** Distinct from
`SynServiceDeskTicket`: this is Network-Admin-*initiated* (assign a
new/replacement laptop to an employee), not employee-initiated. It is now a
**4-state lifecycle with two different resolution paths** from the middle
state:

```
Assessment ──(assign-from-inventory)──────────────────► Completed
    │                                                        ▲
    └──(assign to vendor)──► Assigned ──(vendor fulfills)──► Fulfilled ──(admin closes)──┘
```

- **Assessment** — intake only. Creation captures *just* enough for the
  Network Admin to follow up by phone: which employee, contact number,
  designation, request type (Functional/Technical), work location. No device
  details yet.
- From Assessment, the admin picks one of two resolution paths:
  - **Assign from inventory** — hands over an existing unassigned, non-delisted
    asset directly. Skips `Assigned`/`Fulfilled` entirely and goes straight to
    **Completed** in one step (maps the asset to the employee and closes the
    request atomically).
  - **Assign to vendor** — *this* is where vendor name + laptop config/details
    are entered (not at intake) — moves to **Assigned**.
- **Fulfilled** — the vendor uploads tracking details + photos to confirm
  dispatch (also auto-creates a new `SynServiceDeskAsset` row mapped to the employee, so
  it shows up in their "my assets" list).
- **Completed** — a separate, explicit admin action ("Close") after the
  vendor's dispatch, confirming the employee actually received it. This is a
  deliberately separate step from `Fulfilled`, not automatic.

| Column | Field | Notes |
|---|---|---|
| request_id | requestId | PK |
| request_no | requestNo | `LR-` prefix (own sequence, separate from the shared SD- one — see note below) |
| assigned_party_id | assignedPartyId | the employee receiving the laptop |
| assigned_party_name | assignedPartyName | |
| contact_number | contactNumber | intake field — nullable only for pre-redesign rows |
| designation | designation | intake field |
| request_type | requestType | `Functional` or `Technical` |
| work_location | workLocation | free-text address |
| laptop_details | laptopDetails | **nullable** — only filled in at the "assign to vendor" step, not at intake |
| vendor_name | vendorName | **nullable** — same reason; same name-string convention as assets/tickets |
| status_id | statusId | `Assessment` → `Assigned` → `Fulfilled` → `Completed` (see diagram above) |
| tracking_details | trackingDetails | filled in by the vendor on fulfillment |
| vendor_comments | vendorComments | optional, filled in by the vendor |
| fulfilled_asset_serial | fulfilledAssetSerial | set on the assign-from-inventory path — which asset was handed over |
| closed_date | closedDate | when the request reached `Completed` |
| closed_by_party_id | closedByPartyId | which admin closed it (set on both resolution paths) |
| closed_by_party_name | closedByPartyName | |
| created_date | createdDate | |
| fulfilled_date | fulfilledDate | null until the vendor fulfills (or, on the inventory path, set at the same instant as `closed_date`) |

**Note on `LR-` vs `SD-`:** Laptop Requests are a distinct concept from Service
Desk tickets/software requests (dispatch/procurement, not a triage queue item),
so they get their own prefix and are **not** drawn from `SynServiceDeskSequence`.
Keep `LR-` separate — a Laptop Request is Infrastructure/Asset Management's
concern, not Service Desk's, even though it now lives under the same top-level
nav parent in the UI (see §4).

### SynLaptopRequestPhoto (was `syn_laptop_request_photo`)

| Column | Field | Notes |
|---|---|---|
| photo_id | photoId | PK |
| request_id | requestId | FK → SynLaptopRequest, cascade delete |
| photo_filename | photoFilename | the stored filename (VISD: local disk; TMS should use S3, see §5) |
| original_name | originalName | the filename the vendor uploaded |
| uploaded_date | uploadedDate | |

One-to-many: a vendor can attach multiple photos (laptop + packaging) per
fulfillment.

**Implementation gotcha worth knowing before touching this table's OFBiz
equivalent:** in SQLite, renaming a parent table (`ALTER TABLE ... RENAME TO`)
silently rewrites this child table's FK definition to point at the *old* name,
and simply dropping/recreating the parent under its original name does **not**
repoint it back — the child has to be rebuilt too. This bit VISD twice during
schema migrations (see the guarded rebuild blocks in `server/src/db/index.js`).
Irrelevant to OFBiz's entity engine (which doesn't have this SQLite-specific
quirk), but worth knowing if anyone re-derives migration steps from VISD's
migration history rather than just the final shape documented here.

### SynServiceDeskAsset (was `syn_asset`) — company assets (laptops/hardware)

> **Decision (2026-09-22): kept deliberately separate from TMS's own
> `FixedAsset`-based office asset tracking** (see §5). This is **not** a name
> tweak to dodge a collision — it's a decision that these are two distinct
> systems tracking two different concerns (general office fixed assets vs.
> IT Service Desk-issued devices with specs/vendor/recovery lifecycle), so
> the port must use entity names, service names, status/role identifiers,
> and permission strings that share **zero** prefix or vocabulary with
> `FixedAsset`/`SYN_ASSET_*`/`SYN_ASSET_HOLDER` — see the naming table right
> below. This keeps both systems free to evolve independently: neither can
> break the other by adding a status, a field, or a service, ever.
>
> **The one deliberate exception:** `assigned_party_id`/`recovered_by_party_id`/
> `recovery_initiated_by_party_id` etc. all reference standard OFBiz `Party`
> (employee) records — same as every other VISD entity (tickets, software
> requests, laptop requests). That's the only data VISD's Service Desk pulls
> from the rest of TMS, and it's not a collision risk: `Party` is TMS's
> shared foundational entity, not something `FixedAsset`'s work owns. No
> other field, status, role, or service is shared between the two asset
> systems.
>
> **Who performs these actions:** create/assign/delist/initiate-recovery/
> mark-recovered are all gated on TMS's **"Network Admin"** application role
> (§3) — a TMS-level permission-tier role (`manage_service_desk` +
> `view_infrastructure`), not an OFBiz `SecurityGroup` or `PartyRole`. This
> is the same "Network Admin" role §3 already defines for the rest of the
> Service Desk port (tickets, software requests, laptop requests) — no
> second, asset-specific admin role needs to be created. The `SYN_SDA_HOLDER`
> `PartyRole` mentioned above is unrelated: it (optionally) tags the
> *employee the asset is assigned to*, not the admin managing it.

**Business rule, not just a schema note: assets are create-only.** There is no
edit endpoint and no delete endpoint — only `POST /assets` (create) and
`POST /assets/:id/delist` (soft-status change to `Delisted`, which preserves
full history including whoever it was last assigned to, for future
reporting). This is a deliberate security/audit-integrity decision, not an
oversight — **do not add update/delete services when porting this entity.**
Reassigning an asset to a different employee is its own separate action
(`synAssignServiceDeskAsset`, see §2), never a field edit on the asset record itself.

| Column | Field | Notes |
|---|---|---|
| asset_id | synServiceDeskAssetId | PK — **deliberately not `assetId`/`fixedAssetId`**, to guarantee no field-name or FK-target confusion with TMS's separate `FixedAsset` entity |
| serial_number | serialNumber | unique, system-generated (e.g. `VA-LAP-10008`) — never hand-typed |
| additional_serials | additionalSerials | **added 2026-09-19** — free text up to 100 chars, e.g. IMEI or a charger's serial, for cases with more than one physical serial to track |
| make_name | makeName | for `category` Laptop/Mobile, holds the **combined** make+model string (e.g. "DELL INSPIRON 2234") — see combined-entry note below; for every other category, just the make (e.g. "Dell") |
| model_name | modelName | e.g. "Latitude 5420" — **left null for Laptop/Mobile** (see below), still used for other categories |
| ram | ram | **added 2026-09-19**, Network team request — free text, e.g. "16GB". Laptop/Mobile only in the UI, but the column/service accepts it for any category |
| ssd | ssd | free text, e.g. "512GB" |
| processor | processor | free text, e.g. "Intel i5" |
| generation | generation | free text, e.g. "12th Gen" |
| adaptor | adaptor | free text, e.g. "65W Type-C" |
| category | category | default "Laptop" — also used by the "employees holding more than one laptop" analytics check, which filters on `category === 'Laptop'` specifically |
| assigned_party_id | assignedPartyId | nullable |
| assigned_party_name | assignedPartyName | |
| status_id | statusId | `Active` / `In Repair` / `Delisted` / `Recovery Initiated` — see recovery lifecycle below. **When ported to OFBiz StatusItem/StatusType, prefix these `SYN_SDA_*`** (`SYN_SDA_ACTIVE` / `SYN_SDA_IN_REPAIR` / `SYN_SDA_DELISTED` / `SYN_SDA_RECOVERY_INIT`, StatusType `SYN_SDA_STATUS`) — never reuse or extend the existing `SYN_ASSET_*` StatusItem set (`SYN_ASSET_AVAIL`/`ASSIGNED`/`DAMAGED`/`RETIRED`) that TMS's `FixedAsset` work already owns. Likewise the employee-assignment party role should be its own `SYN_SDA_HOLDER`, not the existing `SYN_ASSET_HOLDER`. |
| vendor_name | vendorName | servicing vendor — same name-string note as tickets |
| monthly_rent | monthlyRent | null = company-owned, not rented |
| purchase_date | purchaseDate | only captured when the asset is marked "Owned" at creation |
| created_date | createdDate | **doubles as "Asset Added On" in the UI, backdatable at creation** (date-picker, defaults to today, capped at today) — when `purchase_date` is null, this is what "In Use" duration is computed from instead. Displayed with a 12-hour local time alongside the date (e.g. "2026-09-19, 4:23PM") — for a backdated entry (date-only input, no time picker), that time is always the local-timezone rendering of midnight UTC (5:30AM in IST), which is expected, not a bug |
| notes | notes | |
| recovery_initiated_date | recoveryInitiatedDate | set when a Network Admin starts recovering an assigned asset |
| recovery_initiated_by_party_id | recoveryInitiatedByPartyId | |
| recovery_initiated_by_party_name | recoveryInitiatedByPartyName | |
| recovered_date | recoveredDate | set once the physical unit is confirmed back |
| recovered_by_party_id | recoveredByPartyId | |
| recovered_by_party_name | recoveredByPartyName | |

**Asset Recovery lifecycle (added this session):** `Active` (assigned) →
Network Admin clicks "Initiate Recovery" → `Recovery Initiated` (asset stays
attributed to the current holder, but is now flagged and blocked from
reassignment) → Network Admin clicks "Mark Recovered" → back to `Active`,
unassigned (`assigned_party_id` cleared), attributed via
`recovered_by_party_id/name`. Both steps are timestamped and attributed for
audit purposes — this is exactly the same attribution pattern as the money-
decision fields on tickets/software requests above, just for a different kind
of decision.

**Combined Make & Model entry (Network team request, 2026-09-19):** for
`category` Laptop or Mobile, both asset-creation paths present a single
"Make & Model" text field (placeholder "e.g. DELL INSPIRON 2234") instead of
two separate inputs, and the whole typed string is stored in `make_name`
with `model_name` left null. Every other category (Monitor, Peripheral,
Other) keeps the original two-field Make/Model entry. This is a UI-layer
convention, not a schema constraint — `synCreateServiceDeskAsset` doesn't need to
enforce it, just accept whatever the caller sends in `makeName`/`modelName`.
Existing display code (`` `${make} ${model}`.trim() ``) already tolerates
either shape, so no downstream rendering change was needed.

**Two symmetric creation paths, same fields, different strictness:** a
Network Admin can enter make/model + the five spec fields directly via Add
Asset — **optional** there — or a vendor can enter the exact same fields
(plus photos and tracking) when fulfilling a `SynLaptopRequest` — **required**
there, enforced both client-side (Submit stays disabled) and server-side (400
if any is blank) — see `synFulfillLaptopRequest` in §2. Both paths write to
the same `SynServiceDeskAsset` columns, so a laptop that arrived via vendor dispatch is
always at least as fully specified as one entered directly, and often more so.

**"In Use" display note:** the UI always shows an asset's age as plain "In Use
— X.X yrs" computed from `purchase_date` if known, else `created_date` — there
is deliberately no separate "real age vs. fallback" distinction shown to the
user (most assets have no vendor-supplied purchase date, so that branch was
removed as more confusing than useful). Purely a display computation, not a
stored field — nothing to port here beyond making sure both source dates are
available to whatever renders the equivalent screen.

### SynWifiCircuit (was `syn_wifi_circuit`)

| Column | Field |
|---|---|
| circuit_id | circuitId (PK) |
| site_name | siteName |
| provider_name | providerName |
| plan_name | planName |
| monthly_cost | monthlyCost |
| bandwidth | bandwidth |
| contract_end_date | contractEndDate |
| notes | notes |
| created_date | createdDate |

**Still exists in the backend** (`infra.routes.js` has full CRUD for it) but
its UI tab was removed from `InfraPage.jsx` per an explicit "remove this" user
request — the JSX is commented out, not deleted, in case it's wanted again.
Port the entity/services if reviving this is ever planned; skip the frontend
screen unless asked.

### SynProject (was `syn_project`)

| Column | Field |
|---|---|
| project_id | projectId (PK) |
| project_name | projectName (unique) |
| description | description |
| created_date | createdDate |

Lookup table for server cost attribution only — **not** the same as TMS's
existing "Implementations"/engagements concept; kept separate deliberately
since Infra server cost tracking is a different domain than delivery tracking.

### SynServer (was `syn_server`)

| Column | Field |
|---|---|
| server_id | serverId (PK) |
| project_id | projectId (FK → SynProject) |
| project_name | projectName (denormalized) |
| server_name | serverName |
| provider_name | providerName |
| spec_text | specText |
| environment_id | environmentId (Production/Staging/QA) |
| monthly_cost | monthlyCost |
| notes | notes |
| created_date | createdDate |

Same status as `SynWifiCircuit` above: backend routes still exist, UI tab
removed/commented out.

### SynVendor (was `syn_vendor`) — the Vendor Master

| Column | Field |
|---|---|
| vendor_id | vendorId (PK) |
| vendor_name | vendorName (unique) |
| specialty | specialty |
| contact_name | contactName |
| phone | phone |
| email | email |
| notes | notes |
| created_date | createdDate |

### New entity needed for the port: SynVendorUser

VISD's Vendor login carries its vendor affiliation directly on the user row
(`rct_users.vendor_name`). In TMS, a Vendor is a real OFBiz `UserLogin`, so
that affiliation needs its own small join entity:

```xml
<entity entity-name="SynVendorUser" package-name="com.synapse.tms"
        table-name="SYN_VENDOR_USER">
    <field name="userLoginId" type="id"/>
    <field name="vendorId" type="id"/>
    <prim-key field="userLoginId"/>
    <relation type="one" fk-name="SYNVU_ULOGIN" rel-entity-name="UserLogin">
        <key-map field-name="userLoginId"/>
    </relation>
    <relation type="one" fk-name="SYNVU_VENDOR" rel-entity-name="SynVendor">
        <key-map field-name="vendorId"/>
    </relation>
</entity>
```

Every ticket-listing/action service that scopes-by-vendor (see `synListServiceDeskTickets`,
`synVendorAdvanceTicket`, `synListLaptopRequests`, etc. below) looks up the
caller's `vendorId` via this table first, exactly like `req.user.vendor_name`
does throughout VISD's route files today.

### Callout: `rct_users.is_primary_admin` needs a port equivalent

VISD supports multiple Network Admin accounts (e.g. a second "Accountant"
seat) with a visibility-scoping rule: the primary admin sees every
ticket/request; other admin accounts only see items that are unassigned,
assigned to them, or that they themselves last triaged/actioned (tracked via
`assigned_approver_party_id` doubling as "current owner," not just "who a
money decision is assigned to" — see `isHiddenFromAdmin()` in both
`complaints.routes.js` and `software.routes.js`). A real port needs an
equivalent flag or tier distinction (e.g. a `SYN_PRIMARY_ADMIN` permission, or
reading it off the existing Manager tier vs. a narrower custom tier) — **this
is a real access-control behavior to replicate, not just a column to drop.**

---

## 2. Services to write (`ofbiz-backend/component/synapsetms/`)

Every service below has a 1:1 existing reference implementation to transcribe
from in this repo — file path given for each. Follow the exact pattern already
used for `synGetApplicationRoles` etc.: `servicedef/*.xml` signature +
`groovyScripts/*.groovy` implementation, then a thin proxy route in `server.ts`
using `ofbizService()`/`ofbizServiceList()`.

### Service Desk — hardware/device tickets

| OFBiz service | VISD reference | Notes |
|---|---|---|
| `synListServiceDeskTickets` | `complaints.routes.js` `GET /` | role-scoped: Employee → own (`partyId`), Vendor → own vendor's (via SynVendorUser), Network Admin → all if primary, else unassigned/own/self-triaged only (see `is_primary_admin` callout above) |
| `synCreateServiceDeskTicket` | `complaints.routes.js` `POST /` | mints `ticketNo` from `SynServiceDeskSequence`; accepts up to 3 optional photo uploads → `SynTicketAttachment` |
| `synGetTicketAttachment` | `complaints.routes.js` `GET /:ticketNo/attachments/:filename` | streams one attachment; gated by the same `canView()` check as the ticket itself |
| `synGetTicketHistory` | `complaints.routes.js` `GET /:ticketNo/log` | |
| `synListTicketComments` / `synAddTicketComment` | `complaints.routes.js` `GET/POST /:ticketNo/comments` | |
| `synResolveTicketAtTriage` | `POST /:ticketNo/resolve-l1` | |
| `synEscalateTicketToVendor` | `POST /:ticketNo/escalate` | |
| `synRejectTicket` | `POST /:ticketNo/reject` | |
| `synVendorAdvanceTicket` | `POST /:ticketNo/advance` | |
| `synVendorQuoteCost` | `POST /:ticketNo/quote-cost` | pauses SLA clock — see `setStatus()` in the reference file for the exact pause/resume bookkeeping to replicate; also clears any previous `assignedApproverPartyId` so a re-quote has to be reassigned |
| `synVendorAwaitParts` / `synVendorResumeRepair` | `POST /:ticketNo/await-parts` / `/resume-repair` | |
| `synVendorRecommendReplacement` / `synVendorRequestReassignment` | same-named routes | |
| `synAssignCostApprover` | `POST /:ticketNo/assign-approver` | gate before a cost-bearing ticket can be approved/declined — see money-approval note in §1 |
| `synApproveCost` / `synDeclineCost` | `POST /:ticketNo/approve-cost` / `/decline-cost` | **writes `costDecidedByPartyId/Name/Date`** (added 2026-09-19) in addition to advancing status — replicate this write, don't just move the status |
| `synApproveReplacement` / `synRejectReplacement` | same-named routes | |
| `synReassignTicket` | `POST /:ticketNo/reassign` | |

### Service Desk — software requests

| OFBiz service | VISD reference | Notes |
|---|---|---|
| `synListSoftwareRequests` / `synCreateSoftwareRequest` | `software.routes.js` | `synCreateSoftwareRequest` also mints from `SynServiceDeskSequence`; accepts up to 3 optional photo uploads → `SynSoftwareAttachment` |
| `synGetSoftwareAttachment` | `software.routes.js` `GET /:requestNo/attachments/:filename` | |
| `synAssignSoftwareApprover` | `software.routes.js` `POST /:requestNo/assign` | same money-approval gate as tickets |
| `synApproveSoftwareRequest` / `synDeclineSoftwareRequest` / `synProvisionSoftwareRequest` | `software.routes.js` | approve writes `decidedByPartyId` (added 2026-09-19) alongside the pre-existing name/date fields; no-cost requests skip straight to Provisioned in the same call |

### Service Desk — dashboard/analytics

| OFBiz service | VISD reference | Notes |
|---|---|---|
| `synGetServiceDeskSummary` | `dashboard.routes.js` `GET /summary` | KPI counts + complaint status/severity distribution + recent activity feed |
| `synGetServiceDeskAnalytics` | `dashboard.routes.js` `GET /analytics` | Network-Admin-only: monthly tickets, avg closure time, recurring-asset detection, employees holding more than one laptop |
| `synListAuditLog` | `audit.routes.js` | uncapped audit trail feed shown at the bottom of the Analytics tab; now carries `actorId` (added 2026-09-19) alongside actor name/role — replicate that field so the port's audit trail is queryable by user, not just by display name |

### Infrastructure / Asset Management — assets, connectivity, servers, vendors

**Renamed in the UI from "Infrastructure" to "Asset Management"** this
session (nav label + page header only — routes/entities keep their original
names below).

| OFBiz service | VISD reference | Notes |
|---|---|---|
| `synListServiceDeskAssets` | `infra.routes.js` `GET /assets` | all non-deleted assets (there is no delete — see create-only rule in §1) |
| `synListMyServiceDeskAssets` | `infra.routes.js` `GET /assets/mine` | Employee-only: their own assigned, non-Delisted assets (used to populate "which of my devices" on the ticket-creation form) |
| `synCreateServiceDeskAsset` | `infra.routes.js` `POST /assets` | generates `serialNumber` server-side (never client-supplied); accepts `additionalSerials` and a backdatable `createdDate` |
| `synDelistServiceDeskAsset` | `infra.routes.js` `POST /assets/:id/delist` | **the only status-changing service besides assign/recovery below — there is no update or delete service, by design** |
| `synAssignServiceDeskAsset` | `infra.routes.js` `POST /assets/:id/assign` | maps an asset to an employee; blocked while the asset is `Recovery Initiated` |
| `synInitiateServiceDeskAssetRecovery` / `synMarkServiceDeskAssetRecovered` | `POST /assets/:id/initiate-recovery` / `/mark-recovered` | see Asset Recovery lifecycle in §1 |
| `synImportAssets` / asset template download | `infra.routes.js` `POST /assets/import`, `GET /assets/template` | Excel-based (`exceljs`) upsert by serial number. Template columns (2026-09-19): Serial, **Make & Model** (combined, not separate), Additional Serial Numbers, RAM, SSD, Processor, Generation, Adaptor, Assigned Employee, Status, Vendor, Monthly Rent, Purchase Date, Notes — always writes `category = 'Laptop'` (bulk import has always been Laptop-only) and explicitly nulls `modelName` on every upsert so a row re-imported from an old separate-columns sheet doesn't end up with both fields set |
| `synListWifiCircuits` / `synCreateWifiCircuit` / `synDeleteWifiCircuit` | `infra.routes.js` (WiFi section) | backend only — no current UI tab, see §1 |
| `synListProjects` / `synCreateProject` | `infra.routes.js` (Projects section) | |
| `synListServers` / `synCreateServer` / `synDeleteServer` | `infra.routes.js` (Servers section) | backend only — no current UI tab, see §1 |
| `synListVendors` / `synCreateVendor` / `synDeleteVendor` | `infra.routes.js` (Vendor Master section) | `synCreateVendor` should also optionally create the `UserLogin` + `SynVendorUser` row when a login is requested |
| `synListEmployees` | `infra.routes.js` `GET /employees` | populates every employee-picker (Assign Asset, New Laptop Request, on-behalf-of pickers) |
| `synListNetworkAdmins` | `infra.routes.js` `GET /network-admins` | populates the cost/software approver-assignment pickers |

**Vendor Bill and Reports (Monthly Billing / Active Employees & Assets /
Pending Recovery) are not separate services** — they're pure client-side
computations over the result of `synListServiceDeskAssets` (grouped/filtered/summed in
`InfraPage.jsx`; see the `billingPeriodFor()` helper for the month-boundary
math). No new backend service is needed for the port, just make sure whatever
asset-list service TMS ends up with returns `createdDate`, `monthlyRent`,
`vendorName`, `status`, and `assignedPartyName` — everything these views need.
Worth double-checking date-boundary math is done in local calendar terms, not
via a UTC round-trip — VISD had a real bug here (see `billingPeriodFor()`'s
comment in `InfraPage.jsx`) where computing a month's last day via
`.toISOString()` rolled it back a day in IST, silently excluding assets added
on the last day of a month from that month's report.

**Repair History (Network team request, 2026-09-19) is also not a separate
service** — the Company Assets screen additionally fetches
`synListServiceDeskTickets` (the same call the Device Problems screen already
makes) and groups the results client-side by `assetSerial`, giving each asset
row a ticket count and, on demand, the full matching ticket list (id,
category, employee, status, logged date) in a "Repair History" popup. Nothing
new to write on the OFBiz side beyond making sure the port's asset-management
screen actually has ticket data available to it (it's a new *data
dependency* for that screen, not a new entity/service). The count also drives
a health-indicator dot next to the row: **green** at 0–2 tickets, **amber**
at 3–4, **red** at 5+ — implemented as a pure function of the count
(`repairBulbTone()` in `InfraPage.jsx`), with the legend given via a
hover tooltip on the dot rather than a separate legend UI element.

### Infrastructure — laptop dispatch requests

**Redesigned since the last sync — see the full lifecycle diagram in §1.**

| OFBiz service | VISD reference | Notes |
|---|---|---|
| `synListLaptopRequests` | `laptopRequests.routes.js` `GET /` | role-scoped: Network Admin → all, Vendor → own (via SynVendorUser) |
| `synCreateLaptopRequest` | `laptopRequests.routes.js` `POST /` | Network Admin only; **intake only** (employee, contact, designation, type, work location) — no device/vendor details yet; mints `LR-` request number (own sequence) |
| `synAssignLaptopRequestToVendor` | `laptopRequests.routes.js` `POST /:requestNo/assign` | resolution path A — vendor name + laptop config entered *here*, not at intake; only valid from `Assessment` |
| `synAssignLaptopRequestFromInventory` | `laptopRequests.routes.js` `POST /:requestNo/assign-from-inventory` | resolution path B — hands over an existing unassigned asset directly, closes the request in the same call (`Assessment` → `Completed`, skipping `Assigned`/`Fulfilled` entirely); only valid from `Assessment` |
| `synFulfillLaptopRequest` | `laptopRequests.routes.js` `POST /:requestNo/fulfill` | Vendor only; accepts tracking details + comments + multiple photo uploads, **plus (added 2026-09-19) `makeModel` + `ram`/`ssd`/`processor`/`generation`/`adaptor` — all six of these are required here** (400 if any is blank), unlike the same fields on a direct `synCreateServiceDeskAsset` call where they're optional — only valid from `Assigned`; also auto-creates a `SynServiceDeskAsset` row mapped to the employee, now populated with those fields instead of leaving them null |
| `synCloseLaptopRequest` | `laptopRequests.routes.js` `POST /:requestNo/close` | Network Admin only, explicit separate step confirming delivery after vendor fulfillment; only valid from `Fulfilled` |
| `synGetLaptopRequestPhoto` | `laptopRequests.routes.js` `GET /:requestNo/photos/:filename` | streams one photo; scoped so a Vendor can only fetch photos on their own requests |

**SLA computation** (`server/src/lib/serialize.js` `computeSla()`) is pure
read-time math off stored fields (target hours by severity, pause bookkeeping,
terminal-vs-live reference time) — no cron job. Replicate this exactly as a
Groovy helper function called by every service that returns a ticket, so the
`sla` block on the frontend's `Ticket` shape stays consistent everywhere.
Target hours: High=8, Medium=72, Low=120 (24/7 clock, not business-hours — see
comment in `constants.js` for why).

---

## 3. New System Roles

Two new custom roles, created the same way any custom role is created today
in TMS's existing Admin → Roles & Permissions UI (`src/pages/Admin.tsx`) — **no
OFBiz code change needed for role creation itself**, since custom roles with
arbitrary permission sets and a tier are already fully supported. What *is*
new is the permission literals and the nav-visibility rule for Vendor.

### Nav visibility per role — explicit summary (stated directly by the user, 2026-09-19)

This is the one thing to get exactly right when wiring up nav visibility —
each role's rule is different in kind, not just in which sub-tabs it sees:

- **Network Admin** (new role, tier `manager`) — keeps **every existing
  Manager-tier screen/nav item it already has today** (Today, My Timesheet,
  Approve Timesheets, Team Focus, Support, etc. — nothing removed or
  changed), **plus** one new nav item, **Service Desk**, with all **four**
  sub-tabs: Analytics, Asset Management, Device Problems, Software Requests.
  Purely additive on top of the existing Manager experience.
- **Employee** (existing Member/Employee-tier role) — keeps **every existing
  Member-tier screen/nav item it already has today**, **plus** the same one
  new **Service Desk** nav item, but with only **two** sub-tabs: Device
  Problems and Software Requests (requester mode — create + track your own;
  no Analytics, no Asset Management). Also purely additive.
- **Vendor** (new role, new tier `vendor`) — sees **only** the Service Desk
  screens built for the Vendor role in this port — **nothing else** from
  TMS's existing nav (no Today, no My Timesheet, no Support, nothing).
  Within that Service Desk, only **two** sub-tabs: Assigned Repairs and
  Laptop Request. This is the *one* case that isn't purely additive from the
  user's point of view (an existing nav item, "show to everyone with no
  permission set," has to be suppressed for this specific new tier) — see
  the `isVisible()` code snippet under "Role: Vendor" below for the exact,
  narrowly-scoped way to do that without touching any other role's nav.

### New permissions (add to the `Permission` union in `src/types/index.ts` + the `PERMISSIONS` catalogue in `src/pages/Admin.tsx`)

| Permission | Grant to | Unlocks |
|---|---|---|
| `view_service_desk` | **every existing role** (Admin, Manager, Member, and any other custom role already in use) | the "Service Desk" nav tab, with sub-tabs **Device Problems** and **Software Requests** in requester mode (create + track your own) |
| `manage_service_desk` | Network Admin only | promotes the same two sub-tabs to admin/triage view (all tickets, escalate/approve/reject actions), **plus** adds two more sub-tabs: **Analytics** and **Asset Management** (see §4) |
| `view_infrastructure` | Network Admin only | gates the Asset Management sub-tab specifically (kept as a distinct permission from `manage_service_desk` in case a future role should see triage but not cost/vendor data, or vice versa) |

Since `view_service_desk` needs to land on every role that exists *today*,
this is the one exception to "no OFBiz data change" — it needs a
`SecurityGroupPermission` seed row added for `SYNAPSE_ADMIN`, `SYNAPSE_MANAGER`,
and `SYNAPSE_MEMBER` in `SynapseSeedData.xml`, **plus** granting it to any
other custom roles a real deployment has already created (one-time
`synUpdateApplicationRole` call per existing custom role, not a code change).

### Role: "Network Admin"

- Created via the existing custom-role UI: name "Network Admin", tier `manager`
  (so `isManager` is true, matching VISD's Network Admin having manager-level
  authority), permissions = `view_service_desk` + `manage_service_desk` +
  `view_infrastructure` (plus whatever baseline Manager-tier permissions make
  sense to inherit — start from `MANAGER_DEFAULT_PERMISSIONS` in `Admin.tsx`
  and add the three above).
- **A real deployment can have more than one Network Admin account** (VISD's
  seed data includes a second "Accountant" seat specifically to exercise
  money-approval assignment end to end) — see the `is_primary_admin` callout
  in §1 for the visibility-scoping behavior this needs to replicate.
- Nav effect: this role sees the **normal TMS nav it would see anyway** (Today,
  My Timesheet, Support, etc. — nothing is removed), **plus one new item**:
  "Service Desk" — which for this role has **four** sub-tabs (Device
  Problems, Software Requests, Analytics, Asset Management). There is **no**
  separate "Infrastructure"/"Asset Management" top-level nav item and **no**
  "Home"/dashboard nav item — see §4.

### Role: "Vendor" (3rd party)

- Created via the same custom-role UI: name "Vendor", **new tier value
  `vendor`** (not admin/manager/member — `getTierForGroup()` already falls
  through to reading the synthetic `SYN_TIER_VENDOR` permission for any
  non-hardcoded groupId, so no Groovy change is needed for this either).
  Permissions = `view_service_desk` only.
- Data scope: a Vendor user's Service Desk is filtered to their own vendor's
  tickets via the `SynVendorUser` join (see above) — same effect as VISD's
  `req.user.vendor_name` matching.
- For this role, Service Desk has **two** sub-tabs, different from Employee's:
  **Assigned Repairs** (their scoped hardware ticket queue) and **Laptop
  Request** (their scoped `SynLaptopRequest` queue — now rendered as a single
  combined list with status shown per row and a "View" action opening full
  details, not split into separate "Awaiting Dispatch"/"Dispatched" sections
  the way an earlier draft of VISD had it). See §4.
- **Nav effect — the one place this port does touch a shared file:**
  `src/layouts/MainLayout.tsx`'s `isVisible(item)` currently shows every
  permission-less nav item (Today, My Timesheet, Team Focus, etc.) to *any*
  logged-in user unconditionally, because those items have no `permission`
  field at all. A Vendor must see **only** Service Desk and nothing else. This
  needs one small additive rule in `isVisible()`:
  ```ts
  function isVisible(item: NavItem) {
    if (currentRole?.tier === 'vendor') {
      return item.id === 'service-desk'; // vendor sees nothing else, ever
    }
    // ...existing logic, unchanged for every other role
  }
  ```
  This only changes behavior for the new `vendor` tier — every existing role's
  nav is byte-for-byte unaffected, satisfying "without touching the current
  screens."

---

## 4. Frontend port checklist (per screen)

Following the pattern documented by the codebase exploration (`src/App.tsx`'s
`TAB_TO_PATH`/`renderContent()` switch, `MainLayout.tsx`'s `navSections`):

**Design decision, updated 2026-09-19: VISD's own visual language, which now
already approximates TMS_v2's direction.** Earlier guidance here said "keep
VISD's exact look and feel, not TMS's [current live] visual language." VISD
has since been re-themed (`client/src/styles/theme.css`) to match a *newer*
internal design reference — `Downloads/proj/tms-today-redesign.html`, a
"Synapse TMS — Today" redesign mockup, distinct from what's currently live —
picking up its color tokens (a restrained indigo/coral/green/amber system),
system-font typography, denser type scale, and its bottom-of-sidebar user/
logout placement. Practical effect for the port: if/when TMS_v2 itself ships
something close to that same redesign, VISD's CSS will already be close to
native rather than clashing: still port it as its own scoped stylesheet per
step 1 below (don't assume the two are identical or skip the port), but expect
noticeably less visual reconciliation work than if VISD still looked like the
original live-Synapse theme.

**Nav structure as currently built (this changed since the first draft of this
guide):**

- Employee/Member-tier nav: **Service Desk** only (their landing page,
  `/service-desk`). Its own left-hand nav shows only what the role can see —
  for Employee, that's just the two request sub-tabs. One "+ New Request"
  button opens a single modal with a type picker (Device Problem / Software
  Request) that swaps the fields shown below it — not two separate create
  flows. Both hardware and software request creation support attaching up to
  3 optional screenshot/photo files.
- Network Admin nav: **Service Desk** only (their landing page too — no
  separate Home or Asset Management top-level nav item). Inside it, a
  **left-hand drill-down sub-nav** (not a horizontal tab row — this changed
  from the previous draft) lists, in this order: **Analytics**, **Asset
  Management**, **Device Problems**, **Software Requests**. VISD reference:
  `client/src/components/Layout.jsx`'s `NAV` config (a `children` array under
  one "Service Desk" parent) and the `.rct-nav-subitems` styling in
  `theme.css`.
  - The Analytics sub-tab is the consolidated dashboard content: KPI strip
    (Open Complaints / Resolved / Total Assets / Allocated Assets / Pending
    Software Approvals / Pending Cost Approvals / Laptop Requests In Progress
    / Assets Pending Recovery), Complaint Status Distribution (by status and
    by severity), Recent Activity feed, a "employees holding more than one
    laptop" callout table, **then** the trend charts (Monthly Tickets,
    Average Ticket Closure Time, Repeat Complaints), and finally the Audit
    Log at the very bottom of the page. (An earlier "Infrastructure Budget
    Trend" sample-data chart was removed entirely per explicit request — its
    component function is still present but commented out of the render, not
    deleted, in case it's wanted back.) VISD reference:
    `client/src/components/AnalyticsSection.jsx`.
  - The **Asset Management** sub-tab (renamed from "Infrastructure" — nav
    label + page header text only) has its own inner tab row, now: **Company
    Assets** (create-only list + Delist, with a plain-text search box, a
    Refresh button, an "Additional Serial Numbers" field, a backdatable
    "Asset Added On" date picker (date **and** a 12-hour local time, e.g.
    "4:23PM"), and — for Laptop/Mobile only — a combined "Make & Model" entry
    plus RAM/SSD/Processor/Generation/Adaptor fields on creation, shown as a
    compact sub-line under Make/Model in the list; an "In Use" duration
    column; a "Repair History" column (health-dot + ticket count + a "View"
    popup listing the matching tickets, see §2's Repair History note); and
    status shown as the same colored badge style used elsewhere in the app —
    Delist and the asset-lifecycle row actions below render as real bordered
    buttons, not inline text links, per an explicit "give these a proper
    button feel" request. **The "Rent by Vendor" summary table and the
    "Monthly Rent" column were both removed from this screen** (2026-09-19,
    display-only declutter — monthly rent is still fully present in Vendor
    Bill and Reports)), **Assign
    Asset** (a dedicated full-list-plus-search screen — not inline on the
    assets table — with a single "Assign"/"Reassign" action per row that
    opens a modal offering a plain dropdown between "From Inventory" and
    "From Vendor" — **no numbering prefix**, that was tried once and
    explicitly removed — replacing what used to be two separate
    buttons/modals; also offers Initiate Recovery / Mark Recovered actions
    here). **The asset picker inside that modal only ever lists currently
    unassigned assets** (plus the one specific asset a "Reassign" click was
    fired on, so it stays visible/preselected even though it's still held by
    someone) — this was a deliberate fix so reassigning one employee's
    laptop can never accidentally pick a different employee's active asset
    out of the dropdown; replicate this filter (`status != Delisted &&
    status != 'Recovery Initiated' && !assignedPartyId && !assignedPartyName`
    — check both id and name, since some legacy rows carry a display name
    with no linked id) in the equivalent OFBiz service/UI, not just "list
    every non-delisted asset" as an earlier draft of this guide described.
    **Vendor Master**, **Laptop Requests** (see the lifecycle diagram in §1
    — the list has a status filter defaulting to "Needs Assessment," with
    row actions that change per status: Assign (Assessment only, also a real
    button), Close (Fulfilled only), View (everything else)),
    **Vendor Bill** (pick a vendor + billing month from dropdowns, shows a
    company letterhead header — name/address/billing period — then a
    per-asset line-item table and CSV export), and **Reports** (its own inner
    tab row: Monthly Billing — Vendor Wise, Active Employees & Assets,
    Pending Recovery — each with the same letterhead-style header where
    applicable and its own CSV export). WiFi & Connectivity and Servers tabs
    were removed from this row (backend routes still exist — see §1/§2 — just
    no current UI).
- Vendor nav: **Service Desk** only, but a *different* Service Desk — see §3.
  Sub-tabs: Assigned Repairs, Laptop Request (now a single combined
  single-line list with a "View" modal, not split
  Awaiting-Dispatch/Dispatched sections). VISD reference:
  `client/src/pages/ComplaintsPage.jsx`'s vendor-only tab switcher +
  `client/src/components/VendorLaptopRequests.jsx`.
- Device Problems / Software Requests listings (both Employee and Admin view)
  are **compact single-row tables** with a status filter and search box, "View"
  opening a detail modal/drawer with the full record and (for Network Admin)
  the relevant approve/decline/escalate actions. Status values render as
  colored pill badges (`rct-badge-*` classes) consistently across every table
  in the app — this was a deliberate consistency fix this session (an
  asset-status column had regressed to plain text in a few places; re-unified
  via a shared `AssetStatusBadge` component in `Badge.jsx`).

**Port steps:**

1. Port `client/src/styles/theme.css`'s Service-Desk/Infra-relevant rules
   (`.rct-*` classes actually used by `ServiceDeskPage`, `ComplaintsPage`,
   `SoftwareRequestsPage`, `InfraPage`, `VendorLaptopRequests`, and the shared
   components they use — `TicketTable`, `TicketDetailDrawer`, `KpiStrip`,
   `Modal`, `Banner`, `AuthedImage`, `Badge`, etc.) into TMS as its own scoped
   stylesheet, e.g. `src/pages/service-desk/service-desk.css`, imported only
   by these pages. Keep every class prefixed `rct-` exactly as-is so nothing
   collides with TMS's own Tailwind utility classes or `var(--...)` tokens.
   See the updated design-decision note above on why this should now be a
   closer visual match than originally expected.
2. Port `client/src/pages/ServiceDeskPage.jsx` (+ its embedded
   `ComplaintsPage.jsx` body, `SoftwareRequestsPage.jsx` body, and
   `components/AnalyticsSection.jsx`) and every component they use to
   TypeScript under `src/pages/service-desk/` in Tms_v2, keeping the same JSX
   structure and className usage — this is a structural/typing port, not a
   redesign. Convert data fetching from VISD's `ComplaintsApi`/`SoftwareApi`/
   `DashboardApi`/`AuditApi`/`InfraApi`/`LaptopRequestsApi`
   (`client/src/api/resources.js`) to `authorizedFetch()` calls against the
   new proxy routes.
3. Port `client/src/pages/InfraPage.jsx` (including the Assign Asset screen,
   the unified `AssignRequestModal`, Vendor Bill, Reports, and the Laptop
   Requests tab with `AssignRequestModal`/`LaptopRequestDetailModal`) into
   `src/pages/service-desk/AssetManagement.tsx` the same way, calling the new
   `/api/infrastructure/*` and `/api/laptop-requests/*` proxy routes.
4. Port `client/src/components/AuthedImage.jsx` as-is (or replace with TMS's
   existing pattern for viewing S3-backed private images, if one already
   exists — check before porting a duplicate mechanism). It exists because
   photo endpoints are Bearer-token-authed, not cookie-authed, so a plain
   `<img src="...">` can't attach the token; VISD fetches the image as a blob
   and points the `<img>` at a temporary object URL instead. Now used for
   ticket attachments and software-request attachments too, not just laptop
   dispatch photos.
5. Port `client/src/components/VendorLaptopRequests.jsx` as the second sub-tab
   of the Vendor's Service Desk view.
6. In `src/App.tsx`: add `'service-desk'` (with its sub-tab state) to
   `TAB_TO_PATH`/`PATH_TO_TAB`/`PATH_LABELS`, add a permission-gated `case` in
   `renderContent()` (`hasPermission('view_service_desk')`). There is no
   separate `'infrastructure'`/`'asset-management'` top-level tab to
   register — it's a sub-tab rendered conditionally inside the Service Desk
   page component itself, gated on `hasPermission('view_infrastructure')`
   within that component.
7. In `src/layouts/MainLayout.tsx`: add **one** new `NavItem` ("Service Desk"),
   gated on `view_service_desk`, using TMS's existing nav item styling (icon +
   label row) so the *sidebar* stays visually consistent with the rest of
   TMS — only the page's own content area keeps VISD's ported look. Also apply
   the `isVisible()` tweak for the `vendor` tier described in §3.
8. Do not introduce a new HTTP client — use `authorizedFetch()` from
   `src/lib/authToken.ts` exactly as every other Context/page does.

---

## 5. What's out of scope / needs a decision before porting

- **RESOLVED (2026-09-22) — competing asset-tracking design already in
  progress in TMS: kept fully independent, by design, on purpose.** TMS has
  separate, uncommitted OFBiz work building general office asset tracking on
  **stock `FixedAsset`/`FixedAssetType`/`FixedAssetParty`** entities —
  `ofbiz-backend/component/synapsetms/servicedef/SynapseAssetServices.xml` +
  `groovyScripts/SynapseAssetServices.groovy` (services `synFindFixedAssets`,
  `synFindAssetsForParty`, `synCreateFixedAsset`, `synAssignFixedAsset`) plus
  a consuming screen at `src/pages/Assets.tsx`, referencing a local design
  doc `docs/2026-09-18-office-asset-tracking-design.md`. It differs from
  §1's `SynServiceDeskAsset` in every dimension — entity model (stock
  `FixedAsset` vs. a bespoke entity), status vocabulary (`SYN_ASSET_AVAIL`/
  `ASSIGNED`/`DAMAGED`/`RETIRED` vs. VISD's `Active`/`In Repair`/`Delisted`/
  `Recovery Initiated`), assignment model (effective-dated `FixedAssetParty`
  rows vs. a single `assigned_party_id` column), and feature coverage
  (their 5 fields vs. VISD's specs/rent/vendor/recovery/import).

  **The main motto governing this decision: changes TMS's own developers
  make to their asset-tracking work must never be able to affect the
  Service Desk port, in either direction.** That rules out both merging the
  two designs and quietly reusing `FixedAsset`'s naming — either would leave
  a hidden dependency where a schema change on one side breaks the other.
  So the two systems share **nothing** except the one thing every VISD
  entity already shares with the rest of TMS: standard OFBiz `Party`
  records for "which employee" (see the callout in §1). Concretely, this
  means when porting §1/§2:
  - Entity: `SynServiceDeskAsset`, PK `synServiceDeskAssetId` — never
    `assetId`/`fixedAssetId`.
  - Services: `synCreateServiceDeskAsset`, `synListServiceDeskAssets`,
    `synListMyServiceDeskAssets`, `synAssignServiceDeskAsset`,
    `synDelistServiceDeskAsset`, `synInitiateServiceDeskAssetRecovery`,
    `synMarkServiceDeskAssetRecovered` — never a `*Asset*` name that could
    later collide with a `FixedAsset`-side service.
  - Status/role identifiers: `SYN_SDA_*` StatusItems under StatusType
    `SYN_SDA_STATUS`, and PartyRole `SYN_SDA_HOLDER` for the assigned
    employee — never extend or reuse `SYN_ASSET_*`/`SYN_ASSET_HOLDER`.
  - Admin/action gating: TMS's existing **"Network Admin"** application
    role (§3, `manage_service_desk` + `view_infrastructure`) — a TMS
    permission-tier role, not an OFBiz `SecurityGroup`/`PartyRole`, and not
    a second asset-specific admin role.
  - No FK, view, or Groovy helper in either direction reaches into the
    other system's entities/services.

  Porting Service Desk tickets, software requests, and laptop requests has
  no known collision with any TMS work and was never affected by this.
- **Attachment storage** (ticket photos, software-request photos, laptop
  dispatch photos — three separate tables, same pattern): VISD stores all of
  these on local disk (`server/uploads/{tickets,software,laptop-requests}/`).
  TMS already has S3 (`@aws-sdk/client-s3`) wired up for attachments
  elsewhere in the app — use that instead of replicating local disk storage;
  don't add a second file storage mechanism.
- Excel asset-import in VISD uses `exceljs` server-side; TMS already depends on
  `xlsx` for its own import feature (`import_data` permission / Import Data
  screen) — reuse whichever the team standardizes on, don't add a second
  spreadsheet library.
- Audit logging: VISD's `rct_audit_log` is a bespoke uncapped table (now with
  `actor_id`, not just actor name/role, as of 2026-09-19), surfaced on the
  Analytics sub-tab. TMS likely has its own activity/audit mechanism already
  (not confirmed) — check before adding a new `Syn*` audit entity; if TMS has
  nothing equivalent yet, note that as a separate decision, not bundled into
  this port.
- **Rate limiting**: VISD has its own `express-rate-limit` middleware (300/min
  global, 10/min specifically on `/auth/login`) since it's a standalone app
  with its own auth endpoint. TMS's real login/API surface almost certainly
  already has equivalent protection at the OFBiz/proxy layer — don't stack a
  second rate limiter on top when porting; just confirm TMS's existing
  protection covers the equivalent new routes and skip re-adding this.
- **i18n is explicitly not part of VISD's scope** — there is no translation
  layer anywhere in this codebase. If this note is ever found alongside a
  claim otherwise, trust the code (a grep for i18n/locale files in
  `client/src` turns up nothing) over the claim.
- **Confirm before merging**: since `view_service_desk` is granted to every
  existing role, do a final check that no existing TMS permission string,
  nav item id, or route path already uses `service-desk`/`service_desk`/
  `infrastructure`/`asset-management` for something unrelated — a name
  collision there would be the one realistic way this port could accidentally
  affect an existing screen despite being additive everywhere else.
