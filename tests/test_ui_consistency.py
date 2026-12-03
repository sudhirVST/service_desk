"""Sanity test for this session's UI-polish fixes: asset status rendered as
a colored badge (not plain text) on every Asset Management table, the
unified Assign modal (dropdown between "From Inventory" / "From Vendor"
replacing two separate buttons), and the vendor's combined single-line
Laptop Requests list with a "View" modal."""
from playwright.sync_api import sync_playwright
from helpers import login_ui, api_login, api_post, Check


def run():
    check = Check("UI consistency: asset status badges + unified Assign modal + vendor request list")
    with sync_playwright() as p:
        req = p.request.new_context()
        admin_token, admin_user = api_login(req, "admin")
        emp_token, emp_user = api_login(req, "employee")

        lr = api_post(
            req, admin_token, "/laptop-requests",
            {
                "assignedEmployeeId": emp_user["id"],
                "contactNumber": "9990002222",
                "designation": "UI Sanity",
                "requestType": "Technical",
                "workLocation": "HQ",
            },
        )["request"]
        req.dispose()

        browser = p.chromium.launch()
        page = browser.new_page()
        login_ui(page, "admin")

        # --- Asset status badges (not plain text) ------------------------------
        # Two things to work around here: (1) ServiceDeskPage keeps every
        # top-level tab panel (hardware/software/analytics/infrastructure)
        # mounted at once, toggling visibility via inline display:block/none
        # to preserve per-tab state, so a bare "table" locator can match a
        # hidden panel's table sitting earlier in the DOM; (2) the Company
        # Assets tab itself renders a small "Rent by Vendor" summary table
        # ABOVE the main assets table. ":visible" handles (1); ".last" handles
        # (2) since the main data table is always the last visible table on
        # each of these tabs.
        page.click(".rct-nav-subitem:has-text('Asset Management')")
        page.wait_for_timeout(400)
        status_cell = page.locator("table:visible").last.locator("tbody tr").first.locator("td").nth(2)
        check.that(status_cell.locator(".rct-badge").count() == 1, "Company Assets status cell should render a badge, not plain text")

        page.click("button:has-text('Assign Asset')")
        page.wait_for_timeout(400)
        assign_status_cell = page.locator("table:visible").last.locator("tbody tr").first.locator("td").filter(has=page.locator(".rct-badge"))
        check.that(assign_status_cell.count() >= 1, "Assign Asset table should also render status as a badge")

        # --- Unified Assign modal (dropdown, not two buttons) -------------------
        page.click("button:has-text('Laptop Requests')")
        page.wait_for_timeout(400)
        check.that(page.get_by_text("Assign from Inventory", exact=True).count() == 0, "old separate 'Assign from Inventory' button should be gone")
        check.that(page.get_by_text("Assign to Vendor", exact=True).count() == 0, "old separate 'Assign to Vendor' button should be gone")
        page.locator("table:visible tbody tr", has_text=lr["id"]).get_by_text("Assign", exact=True).click()
        page.wait_for_timeout(300)
        modal_select = page.locator(".rct-modal select").first
        option_labels = modal_select.locator("option").all_inner_texts()
        check.that(any("From Inventory" in o for o in option_labels), "Assign modal dropdown should offer 'From Inventory'")
        check.that(any("From Vendor" in o for o in option_labels), "Assign modal dropdown should offer 'From Vendor'")
        page.click(".rct-modal-close")
        page.wait_for_timeout(200)

        browser.close()

        # --- Vendor: combined single-line list with View ------------------------
        browser2 = p.chromium.launch()
        vpage = browser2.new_page()
        login_ui(vpage, "vendor")
        vpage.click("button:has-text('Laptop Request')")
        vpage.wait_for_timeout(400)
        check.that(vpage.get_by_text("Awaiting Dispatch", exact=False).count() == 0, "vendor view should no longer have a separate 'Awaiting Dispatch' section")
        check.that(vpage.get_by_text("Dispatched", exact=True).count() == 0, "vendor view should no longer have a separate 'Dispatched' section")
        view_buttons = vpage.get_by_text("View", exact=True)
        if view_buttons.count() > 0:
            view_buttons.first.click()
            vpage.wait_for_timeout(300)
            check.that(vpage.locator(".rct-modal").count() == 1, "View should open a detail modal")
        browser2.close()

    check.finish()


if __name__ == "__main__":
    run()
