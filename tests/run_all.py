"""Runs every test_*.py sanity script in this folder against a live VISD
instance and prints a pass/fail summary.

Prerequisites (not started by this script):
  - Backend running on http://localhost:4000  (cd server && npm start)
  - Frontend running on http://localhost:5173 (cd client && npm run dev)
  - Seeded demo accounts present (server/src/db/seed.js)
  - `pip install playwright && playwright install chromium`

Usage:
  cd tests
  python run_all.py            # run everything
  python test_auth.py          # run one script directly
"""
import importlib
import sys
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

TEST_MODULES = [
    "test_auth",
    "test_service_desk_tickets",
    "test_software_requests",
    "test_asset_management",
    "test_laptop_requests",
    "test_billing_reports",
    "test_audit_attribution",
    "test_ui_consistency",
]


def main():
    results = []
    for name in TEST_MODULES:
        print(f"\n=== {name} ===")
        try:
            mod = importlib.import_module(name)
            mod.run()
            results.append((name, True, None))
        except Exception as exc:  # noqa: BLE001 - sanity runner, want to keep going
            print(f"FAIL: {name}")
            traceback.print_exc()
            results.append((name, False, str(exc)))

    print("\n" + "=" * 60)
    print("SUMMARY")
    print("=" * 60)
    failed = 0
    for name, ok, err in results:
        status = "PASS" if ok else "FAIL"
        print(f"{status:5} {name}")
        if not ok:
            failed += 1
    print("-" * 60)
    print(f"{len(results) - failed}/{len(results)} passed")

    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
