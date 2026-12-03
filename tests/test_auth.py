"""Login as each seeded role, confirm the right landing page and that a
session survives a hard reload (guards against the StrictMode refresh-token
race documented in project memory)."""
from playwright.sync_api import sync_playwright
from helpers import login_ui, Check

EXPECTED_LANDING_TEXT = {
    "employee": "Service Desk",
    "admin": "Service Desk",
    "vendor": "Device Complaints",
}


def run():
    check = Check("auth: login + session persistence for all roles")
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for role, expected_text in EXPECTED_LANDING_TEXT.items():
            page = browser.new_page()
            login_ui(page, role)
            check.that(
                expected_text in page.content(),
                f"{role}: expected '{expected_text}' after login, page did not contain it",
            )
            # Hard reload must not log the user out (StrictMode refresh-token race guard).
            page.reload(wait_until="networkidle")
            page.wait_for_timeout(600)
            check.that(
                "Sign in to VISD" not in page.content(),
                f"{role}: reload bounced back to the login page",
            )
            page.close()
        browser.close()
    check.finish()


if __name__ == "__main__":
    run()
