"""Sanity test for the device-complaint ticket lifecycle, end to end through
a repair-cost approval: Employee logs a ticket -> Admin escalates to vendor ->
Vendor quotes a cost -> Admin assigns approver to self -> Admin approves cost.
Also checks the cost-decision attribution columns added this session."""
from playwright.sync_api import sync_playwright
from config import BASE_API
from helpers import api_login, api_post, Check

VENDOR_NAME = "Dell Tech Support"


def run():
    check = Check("service desk: full ticket cost-approval flow + attribution")
    with sync_playwright() as p:
        req = p.request.new_context()

        emp_token, _ = api_login(req, "employee")
        admin_token, admin_user = api_login(req, "admin")
        vendor_token, _ = api_login(req, "vendor")

        created = api_post(
            req,
            emp_token,
            "/complaints",
            {"category": "Battery / Power", "severity": "Medium", "description": "Sanity test ticket"},
        )
        ticket_no = created["complaint"]["id"]
        check.that(created["complaint"]["status"] == "Logged", "new ticket should start Logged")

        escalated = api_post(req, admin_token, f"/complaints/{ticket_no}/escalate", {"vendor": VENDOR_NAME})
        check.that(escalated["complaint"]["status"] == "L2 Vendor Assigned", "escalate should set L2 Vendor Assigned")

        quoted = api_post(req, vendor_token, f"/complaints/{ticket_no}/quote-cost", {"amount": 1500})
        check.that(quoted["complaint"]["status"] == "Cost Approval Pending", "quote-cost should set Cost Approval Pending")
        check.that(quoted["complaint"]["costAmount"] == 1500, "quoted cost amount should round-trip")

        assigned = api_post(req, admin_token, f"/complaints/{ticket_no}/assign-approver", {"approverId": admin_user["id"]})
        check.that(assigned["complaint"]["assignedApproverId"] == admin_user["id"], "approver assignment should stick")

        approved = api_post(req, admin_token, f"/complaints/{ticket_no}/approve-cost")
        c = approved["complaint"]
        check.that(c["status"] == "In Repair", "approve-cost should move ticket to In Repair")
        check.that(c["costDecidedById"] == admin_user["id"], "costDecidedById should be the approving admin's id")
        check.that(c["costDecidedBy"] == admin_user["name"], "costDecidedBy should be the approving admin's name")
        check.that(bool(c["costDecidedAt"]), "costDecidedAt should be set")

        # Role gate: an employee must not be able to call an admin-only action.
        forbidden = req.post(f"{BASE_API}/complaints/{ticket_no}/approve-cost", headers={"Authorization": f"Bearer {emp_token}"})
        check.that(forbidden.status == 403, "employee must not be able to call approve-cost")

        req.dispose()
    check.finish()


if __name__ == "__main__":
    run()
