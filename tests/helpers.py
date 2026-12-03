"""Shared helpers for VISD sanity tests."""
import time
from config import BASE_UI, BASE_API, CREDENTIALS

# The backend's login endpoint is deliberately rate-limited to 10/min per IP
# (brute-force protection, see server/src/middleware/rateLimit.js) — a real
# security feature, not something to weaken for tests. A full run_all.py pass
# logs in several times across scripts, so (a) API logins are cached per role
# for the life of the process, and (b) both login paths retry once after a
# cooldown if they land on a 429 instead of treating it as a failure.
_API_TOKEN_CACHE = {}
_RATE_LIMIT_COOLDOWN_SECONDS = 61


def login_ui(page, role):
    """Logs `page` into the app as the given role ('employee'/'admin'/'vendor')."""
    email, password = CREDENTIALS[role]
    page.goto(f"{BASE_UI}/login", wait_until="networkidle", timeout=15000)
    page.fill('input[type="email"]', email)
    page.fill('input[type="password"]', password)
    page.click('button[type="submit"]')
    page.wait_for_timeout(1000)
    if "Too many login attempts" in page.content():
        time.sleep(_RATE_LIMIT_COOLDOWN_SECONDS)
        page.click('button[type="submit"]')
        page.wait_for_timeout(1000)


def api_login(request_context, role):
    """Logs in via the API and returns (accessToken, user dict). Cached per
    role for the process lifetime so a full test run doesn't re-authenticate
    the same account dozens of times."""
    if role in _API_TOKEN_CACHE:
        return _API_TOKEN_CACHE[role]

    email, password = CREDENTIALS[role]
    r = request_context.post(f"{BASE_API}/auth/login", data={"email": email, "password": password})
    if r.status == 429:
        time.sleep(_RATE_LIMIT_COOLDOWN_SECONDS)
        r = request_context.post(f"{BASE_API}/auth/login", data={"email": email, "password": password})
    assert r.ok, f"login failed for {role}: {r.status} {r.text()}"
    data = r.json()
    result = (data["accessToken"], data["user"])
    _API_TOKEN_CACHE[role] = result
    return result


def api_get(request_context, token, path):
    r = request_context.get(f"{BASE_API}{path}", headers={"Authorization": f"Bearer {token}"})
    assert r.ok, f"GET {path} failed: {r.status} {r.text()}"
    return r.json()


def api_post(request_context, token, path, data=None):
    r = request_context.post(
        f"{BASE_API}{path}",
        headers={"Authorization": f"Bearer {token}"},
        data=data or {},
    )
    assert r.ok, f"POST {path} failed: {r.status} {r.text()}"
    return r.json()


class Check:
    """Tiny assertion collector so one test can report every failure it hits
    instead of stopping at the first assert."""

    def __init__(self, name):
        self.name = name
        self.failures = []

    def that(self, condition, message):
        if not condition:
            self.failures.append(message)

    def finish(self):
        if self.failures:
            raise AssertionError(f"{self.name}: " + " | ".join(self.failures))
        print(f"PASS: {self.name}")
