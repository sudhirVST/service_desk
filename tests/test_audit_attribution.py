"""Sanity test for the approval-attribution fix: every action that goes
through logActivity() must now stamp actor_id on rct_audit_log, not just
actor_name/actor_role."""
from playwright.sync_api import sync_playwright
from helpers import api_login, api_get, api_post, Check


def run():
    check = Check("audit log: actor_id attribution")
    with sync_playwright() as p:
        req = p.request.new_context()
        admin_token, admin_user = api_login(req, "admin")

        created = api_post(req, admin_token, "/software", {"softwareName": "Audit Attribution Probe", "justification": "sanity"})
        request_no = created["request"]["id"]
        api_post(req, admin_token, f"/software/{request_no}/approve")

        entries = api_get(req, admin_token, "/audit")["entries"]
        match = next((e for e in entries if request_no in e["text"] and "approved" in e["text"]), None)
        check.that(match is not None, f"expected an audit entry mentioning {request_no}")
        if match:
            check.that(match["actorId"] == admin_user["id"], "audit entry actorId should be the acting admin's id")
            check.that(match["actorName"] == admin_user["name"], "audit entry actorName should be the acting admin's name")

        req.dispose()
    check.finish()


if __name__ == "__main__":
    run()
