"""Sanity test for asset management: create-only lifecycle, the Additional
Serial Numbers + Asset Added On (backdatable) fields, and the Delist
confirmation dialog (browser-native confirm(), UI-only so tested via Playwright)."""
from playwright.sync_api import sync_playwright
from helpers import login_ui, api_login, api_post, Check


def run():
    check = Check("asset management: create fields + delist confirmation")
    with sync_playwright() as p:
        req = p.request.new_context()
        admin_token, _ = api_login(req, "admin")

        created = api_post(
            req,
            admin_token,
            "/infra/assets",
            {
                "category": "Laptop",
                "make": "SanityBrand",
                "model": "SanityModel",
                "additionalSerials": "IMEI-000111222, CHG-SN-999",
                "createdDate": "2024-01-15",
            },
        )
        asset = created["asset"]
        check.that(asset["additionalSerials"] == "IMEI-000111222, CHG-SN-999", "additionalSerials should round-trip")
        check.that(asset["createdDate"].startswith("2024-01-15"), "backdated createdDate should be honored")
        check.that(asset["status"] == "Active", "new asset should default to Active")

        # No edit/delete endpoints should exist for assets (create-only rule).
        del_resp = req.delete(f"http://localhost:4000/api/rct/infra/assets/{asset['id']}", headers={"Authorization": f"Bearer {admin_token}"})
        check.that(del_resp.status in (404, 405), f"assets must not be deletable, got {del_resp.status}")

        req.dispose()

        browser = p.chromium.launch()
        page = browser.new_page()
        login_ui(page, "admin")
        page.click(".rct-nav-subitem:has-text('Asset Management')")
        page.wait_for_timeout(500)

        dialog_messages = []
        page.on("dialog", lambda d: (dialog_messages.append(d.message), d.dismiss()))
        page.locator("table tbody tr", has_text="SanityBrand").first.get_by_text("Delist").click()
        page.wait_for_timeout(400)
        check.that(len(dialog_messages) == 1, "Delist must trigger exactly one confirmation dialog")
        check.that("Delist" in dialog_messages[0] and "hide" in dialog_messages[0].lower(), "confirm message should explain the effect")

        # Dismissed dialog must not have changed the asset's status.
        row_text = page.locator("table tbody tr", has_text="SanityBrand").first.inner_text()
        check.that("Active" in row_text, "dismissing the confirm dialog must not delist the asset")

        browser.close()
    check.finish()


if __name__ == "__main__":
    run()
