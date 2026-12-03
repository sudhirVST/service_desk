"""Sanity test for the redesigned Laptop Request workflow's two resolution
paths from Assessment: (A) assign an existing asset from inventory, which
closes the request immediately, and (B) dispatch to a vendor, who fulfills
with tracking + a photo, then Network Admin closes it."""
from playwright.sync_api import sync_playwright
from helpers import api_login, api_post, Check

VENDOR_NAME = "Dell Tech Support"
TINY_PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108020000009077"
    "3de9000000097048597300000ec300000ec301c76fa8640000000a49444154"
    "789c6360000002000155273de50000000049454e44ae426082"
)


def run():
    check = Check("laptop requests: inventory path + vendor dispatch path")
    with sync_playwright() as p:
        req = p.request.new_context()
        admin_token, admin_user = api_login(req, "admin")
        emp_token, emp_user = api_login(req, "employee")
        vendor_token, _ = api_login(req, "vendor")

        base_fields = {
            "assignedEmployeeId": emp_user["id"],
            "contactNumber": "9990001111",
            "designation": "QA Sanity",
            "requestType": "Functional",
            "workLocation": "HQ Test Bay",
        }

        # --- Path A: assign from inventory -----------------------------------
        asset = api_post(
            req, admin_token, "/infra/assets",
            {"category": "Laptop", "make": "SanityInv", "model": "InvUnit"},
        )["asset"]

        lr_inv = api_post(req, admin_token, "/laptop-requests", base_fields)["request"]
        check.that(lr_inv["status"] == "Assessment", "new request should start in Assessment")

        completed = api_post(req, admin_token, f"/laptop-requests/{lr_inv['id']}/assign-from-inventory", {"assetId": asset["id"]})["request"]
        check.that(completed["status"] == "Completed", "assign-from-inventory should close the request immediately")
        check.that(completed["fulfilledAssetSerial"] == asset["serial"], "fulfilledAssetSerial should match the assigned asset")
        check.that(completed["closedBy"] == admin_user["name"], "closedBy should be the acting admin")

        # --- Path B: vendor dispatch ------------------------------------------
        lr_vendor = api_post(req, admin_token, "/laptop-requests", base_fields)["request"]
        assigned = api_post(
            req, admin_token, f"/laptop-requests/{lr_vendor['id']}/assign",
            {"vendorName": VENDOR_NAME, "laptopDetails": "Sanity config: 16GB/512GB"},
        )["request"]
        check.that(assigned["status"] == "Assigned", "assign-to-vendor should set status Assigned")

        fulfill_resp = req.post(
            f"http://localhost:4000/api/rct/laptop-requests/{lr_vendor['id']}/fulfill",
            headers={"Authorization": f"Bearer {vendor_token}"},
            multipart={
                "trackingDetails": "DHL-SANITY-000",
                # Network team request (2026-09-19): make/model + specs are
                # mandatory on vendor fulfillment, unlike on a direct Add Asset.
                "makeModel": "DELL SANITY 1000",
                "ram": "16GB",
                "ssd": "512GB",
                "processor": "Intel i5",
                "generation": "12th Gen",
                "adaptor": "65W",
                "photos": {"name": "proof.png", "mimeType": "image/png", "buffer": TINY_PNG},
            },
        )
        check.that(fulfill_resp.ok, f"vendor fulfill should succeed, got {fulfill_resp.status}: {fulfill_resp.text()}")
        fulfilled = fulfill_resp.json()["request"]
        check.that(fulfilled["status"] == "Fulfilled", "fulfill should set status Fulfilled")
        check.that(len(fulfilled["photos"]) == 1, "fulfilled request should carry the uploaded photo")

        closed = api_post(req, admin_token, f"/laptop-requests/{lr_vendor['id']}/close")["request"]
        check.that(closed["status"] == "Completed", "close should set status Completed")
        check.that(closed["closedBy"] == admin_user["name"], "closedBy should be recorded on manual close too")

        # Guard: closing before Fulfilled must be rejected.
        lr_guard = api_post(req, admin_token, "/laptop-requests", base_fields)["request"]
        early_close = req.post(
            f"http://localhost:4000/api/rct/laptop-requests/{lr_guard['id']}/close",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
        check.that(early_close.status == 409, "closing a request still in Assessment must be rejected")

        req.dispose()
    check.finish()


if __name__ == "__main__":
    run()
