"""Post-deploy readiness check for the Cloudflare API Worker's private `/_ready` route (#1219, #93).

The interface the deploy job will call once #93 settles which credential that job holds. No workflow runs this file
yet: wiring it into deploy-cloudflare.yml after `Smoke test /health` belongs to the release owner (S05) and waits
for that decision. Until then it is exercised only by python-ci-tests against local servers.

The Worker answers `/_ready` only for a request carrying `X-Gefi-Readiness-Key` equal to its `READINESS_KEY`
secret; any other request gets the same 404 as an unknown path. A ready answer is HTTP 200 with a JSON object whose
`ok` is `true` and whose every `checks` entry is `"ready"`. A 503 with a well-formed body is "not ready" and is
retried, since a binding can take a moment to answer after a deploy. A 404 means the key is wrong, the secret is not
configured, or the route is not deployed: it is not retried, because waiting cannot fix it. Redirects are not
followed.

The key is read from the environment variable named by `--key-env` (default `GEFI_READINESS_KEY`), never from the
command line, and is never printed. The summary names the checks that were not ready and their states (binding names
and `ready`/`missing`/`failed` only, which is all the Worker returns), never the raw body.

    GEFI_READINESS_KEY=... python3 platform/ci/cloudflare_readiness.py \
        --url https://staging-api.gefi.io/_ready --role staging --attempts 6 --delay 5

Exit 0: ready, in the expected role. Exit 1: not ready after every attempt, hidden (404) or wrong role.
Exit 2: bad arguments or no key in the environment.
"""
import argparse
import http.client
import json
import os
import sys
import time
import urllib.error
import urllib.request

HEADER = "X-Gefi-Readiness-Key"
ROLES = ("dev", "staging", "edge", "regional")
STATES = ("ready", "missing", "failed")
REASONS = ("ready", "unreachable", "hidden", "http_status", "malformed_json", "not_ready", "wrong_role")
_RETRY = {"unreachable", "http_status", "malformed_json", "not_ready"}


def classify(status, body, role=None):
    """(ready, reason, detail) for one response. `detail` never contains the body, only check names and states."""
    if status is None:
        return False, "unreachable", str(body)[:200]
    if status == 404:
        return False, "hidden", "HTTP 404: wrong key, READINESS_KEY unset, or route not deployed"
    if status not in (200, 503):
        return False, "http_status", f"HTTP {status}"
    try:
        document = json.loads(body)
    except (ValueError, UnicodeDecodeError) as error:
        return False, "malformed_json", str(error)[:200]
    checks = document.get("checks") if isinstance(document, dict) else None
    if not isinstance(checks, dict) or not checks or not all(
        isinstance(name, str) and state in STATES for name, state in checks.items()
    ):
        return False, "malformed_json", "body is not {ok, role, checks: {name: ready|missing|failed}}"
    pending = {name: state for name, state in checks.items() if state != "ready"}
    if not (status == 200) == (document.get("ok") is True) == (not pending):
        return False, "malformed_json", "HTTP status, ok and checks disagree"
    if pending:
        return False, "not_ready", json.dumps(pending, sort_keys=True)
    if role is not None and document.get("role") != role:
        return False, "wrong_role", f"role = {json.dumps(document.get('role'))}, expected {role}"
    return True, "ready", f"{len(checks)} checks ready"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def fetch(url, key, timeout):
    """(status, body bytes or error text), like cloudflare_health.fetch but with the readiness header."""
    request = urllib.request.Request(url, headers={
        "Accept": "application/json", "User-Agent": "gefi-readiness-check", HEADER: key,
    })
    try:
        with _OPENER.open(request, timeout=timeout) as response:  # noqa: S310 - fixed https URL from the caller
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        try:
            return error.code, error.read()
        except (http.client.HTTPException, OSError):
            return error.code, b""
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as error:
        return None, str(getattr(error, "reason", error))[:200]


def check(url, key, attempts, delay, role=None, timeout=10, sleep=time.sleep, get=fetch):
    history = []
    for attempt in range(1, attempts + 1):
        status, body = get(url, key, timeout)
        ready, reason, detail = classify(status, body, role)
        history.append({"attempt": attempt, "status": status, "reason": reason, "detail": detail})
        if ready:
            return {"ready": True, "reason": reason, "attempts": attempt, "history": history}
        if reason not in _RETRY:
            break
        if attempt < attempts:
            sleep(delay)
    return {"ready": False, "reason": history[-1]["reason"], "attempts": len(history), "history": history}


def main(argv=None, environ=None):
    environ = os.environ if environ is None else environ
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--url", required=True)
    parser.add_argument("--role", choices=ROLES, help="fail unless the Worker reports this deployment role")
    parser.add_argument("--key-env", default="GEFI_READINESS_KEY")
    parser.add_argument("--attempts", type=int, default=6)
    parser.add_argument("--delay", type=float, default=5.0)
    parser.add_argument("--timeout", type=float, default=10.0)
    args = parser.parse_args(argv)
    if args.attempts < 1 or args.delay < 0 or args.timeout <= 0 or not args.url.startswith(("https://", "http://")):
        parser.error("attempts >= 1, delay >= 0, timeout > 0 and an http(s) URL are required")
    key = environ.get(args.key_env, "")
    if not key:
        parser.error(f"the readiness key is read from ${args.key_env}, which is empty or unset")
    result = check(args.url, key, args.attempts, args.delay, args.role, args.timeout)
    print(json.dumps(result, indent=2))
    return 0 if result["ready"] else 1


if __name__ == "__main__":
    sys.exit(main())
