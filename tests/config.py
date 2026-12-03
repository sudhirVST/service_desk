"""Shared config for VISD sanity tests. Requires the backend (localhost:4000)
and frontend dev server (localhost:5173) already running, and Playwright's
Python package + Chromium installed.
"""

BASE_UI = "http://localhost:5173"
BASE_API = "http://localhost:4000/api/rct"

CREDENTIALS = {
    "employee": ("emp@irc.local", "Employee@123"),
    "admin": ("admin@irc.local", "Admin@123"),
    "vendor": ("vendor@irc.local", "Vendor@123"),
}
