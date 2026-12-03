"""Sanity test for the Vendor Bill / Reports billing period: the company
header, the period label, the month-picker dropdown (not a native date
input), and a regression check for the timezone off-by-one bug found in code
review (an asset added on the LAST calendar day of a month must still be
counted in that month's Monthly Billing report)."""
import datetime
from playwright.sync_api import sync_playwright
from helpers import login_ui, api_login, api_post, Check

COMPANY_NAME = "Vasista Enterprise Pvt Ltd"
VENDOR = "Dell Tech Support"


def last_day_of_month(year, month):
    if month == 12:
        return datetime.date(year, 12, 31)
    return datetime.date(year, month + 1, 1) - datetime.timedelta(days=1)


def billable_count_for_vendor(page):
    # This app keeps every Service Desk tab panel mounted at once, toggling
    # visibility via inline display:block/none to preserve per-tab state —
    # so a bare "table tbody tr" can match a same-named vendor cell in a
    # hidden ticket/software table. Scope to the visible table only.
    row = page.locator("table:visible tbody tr", has_text=VENDOR)
    if row.count() == 0:
        return 0
    cells = row.first.locator("td").all_inner_texts()
    return int(cells[1].strip())


def run():
    check = Check("billing reports: header, month picker, last-day-of-month inclusion")
    with sync_playwright() as p:
        today = datetime.date.today()
        boundary_day = last_day_of_month(today.year, today.month)
        month_key = f"{today.year}-{today.month:02d}"

        browser = p.chromium.launch()
        page = browser.new_page()
        login_ui(page, "admin")
        page.click(".rct-nav-subitem:has-text('Asset Management')")
        page.wait_for_timeout(400)
        page.click("button:has-text('Reports')")
        page.wait_for_timeout(300)

        # Confirm the month picker is a real <select>, not input[type=month].
        check.that(page.locator('input[type="month"]').count() == 0, "no native month input should remain anywhere on this page")
        month_select = page.locator(".rct-view-head select:visible").first
        check.that(month_select.evaluate("el => el.tagName") == "SELECT", "billing period control must be a <select> dropdown")
        month_select.select_option(month_key)
        page.wait_for_timeout(300)

        body_text = page.locator("body").inner_text()
        check.that(COMPANY_NAME in body_text, "billing header must show the company name")
        check.that("Billing Period:" in body_text, "billing header must show the period label")

        count_before = billable_count_for_vendor(page)

        req = p.request.new_context()
        admin_token, _ = api_login(req, "admin")
        api_post(
            req, admin_token, "/infra/assets",
            {"category": "Laptop", "make": "BoundaryBrand", "vendorName": VENDOR, "monthlyRent": 999, "createdDate": boundary_day.isoformat()},
        )
        req.dispose()

        # InfraPage's own sub-tab (Company Assets/Assign Asset/.../Reports) is
        # local component state, not URL-driven, so a reload resets it back
        # to the default "Company Assets" tab — re-navigate to Reports.
        page.reload(wait_until="networkidle")
        page.wait_for_timeout(400)
        page.click("button:has-text('Reports')")
        page.wait_for_timeout(300)
        month_select = page.locator(".rct-view-head select:visible").first
        month_select.select_option(month_key)
        page.wait_for_timeout(300)
        count_after = billable_count_for_vendor(page)

        check.that(
            count_after == count_before + 1,
            f"asset backdated to the LAST day of the month ({boundary_day}) should be counted in that month's rollup "
            f"(before={count_before}, after={count_after}) — this is the timezone off-by-one regression",
        )

        browser.close()
    check.finish()


if __name__ == "__main__":
    run()
