# VISD sanity tests

Playwright-based sanity/regression scripts for the live app — not a unit-test
suite, these exercise real HTTP/UI flows against a running instance using the
seeded demo accounts.

## Setup

```
cd server && npm start        # backend on :4000
cd client && npm run dev      # frontend on :5173
node server/src/db/seed.js    # if the DB is empty
pip install playwright
playwright install chromium
```

## Run

```
cd tests
python run_all.py             # everything, with a pass/fail summary
python test_auth.py           # one script on its own
```

Each script prints `PASS: <name>` on success or raises `AssertionError` with
every failed check it found (not just the first one) on failure.

## What's covered

| Script | Covers |
|---|---|
| `test_auth.py` | Login for all 3 roles; session survives a hard reload |
| `test_service_desk_tickets.py` | Ticket → escalate → vendor cost quote → approve, incl. `costDecidedById`/`costDecidedBy`/`costDecidedAt` attribution; role gate on `approve-cost` |
| `test_software_requests.py` | No-cost auto-provision path; paid approval path incl. `decidedById` attribution |
| `test_asset_management.py` | Additional Serial Numbers + backdatable Asset Added On fields; assets have no delete endpoint; Delist confirmation dialog (and that dismissing it doesn't delist) |
| `test_laptop_requests.py` | Both resolution paths from Assessment (assign-from-inventory closes immediately; vendor dispatch → fulfill → close); close is rejected before Fulfilled |
| `test_billing_reports.py` | Billing header/period text; month picker is a `<select>`, not `input[type=month]`; regression test for the timezone off-by-one bug (asset added on the last calendar day of a month must count in that month's rollup) |
| `test_audit_attribution.py` | `rct_audit_log.actor_id` is populated, not just actor name/role |
| `test_ui_consistency.py` | Asset status renders as a colored badge everywhere; unified Assign modal (dropdown, not two buttons); vendor's combined single-line request list |

## Notes

- Scripts create real rows in whatever DB the servers point at (test/dev
  data, e.g. assets named `Sanity*`/`Boundary*`, tickets/requests via the
  seeded accounts) — don't run against a database you care about keeping
  clean. There's no teardown; re-running is safe (idempotent creates) but
  additive.
- `test_service_desk_tickets.py` and `test_laptop_requests.py` assume the
  seeded vendor account's `vendor_name` is `"Dell Tech Support"` — update the
  constant at the top of each file if the seed data changes.
