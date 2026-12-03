"""Sanity test for software requests: the no-cost auto-provision path, and
the paid-approval path including the decided_by_party_id attribution added
this session."""
from playwright.sync_api import sync_playwright
from helpers import api_login, api_post, Check


def run():
    check = Check("software requests: no-cost auto-provision + paid approval attribution")
    with sync_playwright() as p:
        req = p.request.new_context()

        emp_token, _ = api_login(req, "employee")
        admin_token, admin_user = api_login(req, "admin")

        free = api_post(req, emp_token, "/software", {"softwareName": "Sanity Free Tool", "justification": "test"})
        check.that(free["request"]["status"] == "Requested", "free software request should start Requested")

        approved_free = api_post(req, admin_token, f"/software/{free['request']['id']}/approve")
        rf = approved_free["request"]
        check.that(rf["status"] == "Provisioned", "no-cost approve should auto-provision")
        check.that(rf["decidedById"] == admin_user["id"], "no-cost path should still record decidedById")

        paid = api_post(
            req,
            emp_token,
            "/software",
            {"softwareName": "Sanity Paid Tool", "justification": "test", "estimatedCost": 2500},
        )
        check.that(paid["request"]["status"] == "Requested", "paid software request should start Requested")

        api_post(req, admin_token, f"/software/{paid['request']['id']}/assign", {"approverId": admin_user["id"]})
        approved_paid = api_post(req, admin_token, f"/software/{paid['request']['id']}/approve")
        rp = approved_paid["request"]
        check.that(rp["status"] == "Approved", "paid approve should set Approved (not auto-provisioned)")
        check.that(rp["decidedById"] == admin_user["id"], "paid path should record decidedById")
        check.that(rp["decidedBy"] == admin_user["name"], "paid path should record decidedBy name")
        check.that(bool(rp["decidedAt"]), "paid path should record decidedAt")

        req.dispose()
    check.finish()


if __name__ == "__main__":
    run()
