"""Post-deploy /health check for the Cloudflare API Worker, with bounded retries (#966, #93).

No workflow runs this file since #1256 retired the gefi-api deploy; deploy-cloudflare.yml's smoke step ran it until then.
The loop that step replaced ran
`curl -fsS "https://$HOST/health" | tee /tmp/health.json` inside `if ...; then break; fi` under GitHub's default
`bash -e {0}` shell, which has no `pipefail`. The pipeline's status was tee's, so a failed curl (503, refused
connection, timeout) still counted as success: the loop stopped retrying on the first attempt and the later
`grep -q '"ok":true'` failed on an empty file. A body that merely contained `"ok":true` (malformed JSON, or a nested
member under `"ok":false`) passed the grep, and `{"ok": true}` with a space did not.

This checker treats an attempt as healthy only when the response is HTTP 2xx, the body is a JSON object, and its
`ok` member is the JSON value `true`. Anything else is retried until the attempts are used up; the last attempt's
reason is reported. A redirect is not followed (curl did not follow one either): another URL's `ok` says nothing
about this deployment. It writes the last body it received (if any) and prints a JSON summary with the start of
that body, and never deploys anything. Standard library only, so a runner's own python3 can run it.

    python3 platform/ci/cloudflare_health.py --url https://staging-api.gefi.io/health --attempts 6 --delay 5 \
        --body /tmp/health.json

Exit 0: healthy. Exit 1: not healthy after every attempt. Exit 2: bad arguments.
"""
import argparse
import http.client
import json
import sys
import time
import urllib.error
import urllib.request

REASONS = ("healthy", "unreachable", "http_status", "malformed_json", "ok_not_true")


def classify(status, body):
    """(healthy, reason, detail) for one response; `status` is None when no response arrived."""
    if status is None:
        return False, "unreachable", body
    if not 200 <= status < 300:
        return False, "http_status", f"HTTP {status}"
    try:
        document = json.loads(body)
    except (ValueError, UnicodeDecodeError) as error:
        return False, "malformed_json", str(error)[:200]
    if not isinstance(document, dict):
        return False, "ok_not_true", f"body is a JSON {type(document).__name__}, not an object"
    if "ok" not in document:
        return False, "ok_not_true", "ok is absent"
    if document["ok"] is not True:
        return False, "ok_not_true", f"ok = {json.dumps(document['ok'])}"
    return True, "healthy", "ok = true"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # urllib then raises the 3xx as an HTTPError, which `fetch` reports as that status


_OPENER = urllib.request.build_opener(_NoRedirect)


def fetch(url, timeout):
    """(status, body bytes or error text). HTTP errors, redirects included, still carry their status and body."""
    request = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "gefi-health-check"})
    try:
        with _OPENER.open(request, timeout=timeout) as response:  # noqa: S310 - fixed https URL from the caller
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        try:
            return error.code, error.read()
        except (http.client.HTTPException, OSError):
            return error.code, b""  # the status arrived, its body was cut short
    # http.client's own errors (a body cut short, a reply that is not HTTP) are not OSErrors: uncaught, one would end
    # the step with a traceback on that attempt instead of being retried like any other failed attempt.
    except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as error:
        return None, str(getattr(error, "reason", error))[:200]


def check(url, attempts, delay, timeout=10, sleep=time.sleep, get=fetch):
    """Try up to `attempts` times, `delay` seconds apart. Returns a summary dict; `last_body` is bytes or None."""
    history, last_body = [], None
    for attempt in range(1, attempts + 1):
        status, body = get(url, timeout)
        if status is not None:
            last_body = body
        healthy, reason, detail = classify(status, body)
        history.append({"attempt": attempt, "status": status, "reason": reason, "detail": detail if isinstance(detail, str) else ""})
        if healthy:
            return {"healthy": True, "reason": reason, "attempts": attempt, "history": history, "last_body": last_body}
        if attempt < attempts:
            sleep(delay)
    return {"healthy": False, "reason": history[-1]["reason"], "attempts": attempts, "history": history, "last_body": last_body}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--url", required=True)
    parser.add_argument("--attempts", type=int, default=6)
    parser.add_argument("--delay", type=float, default=5.0)
    parser.add_argument("--timeout", type=float, default=10.0)
    parser.add_argument("--body", help="write the last response body here")
    args = parser.parse_args(argv)
    if args.attempts < 1 or args.delay < 0 or args.timeout <= 0 or not args.url.startswith(("https://", "http://")):
        parser.error("attempts >= 1, delay >= 0, timeout > 0 and an http(s) URL are required")
    result = check(args.url, args.attempts, args.delay, args.timeout)
    if args.body is not None:
        with open(args.body, "wb") as handle:
            handle.write(result["last_body"] or b"")
    summary = {key: value for key, value in result.items() if key != "last_body"}
    # The shell step echoed the body; keep its start in the log so an unhealthy answer (`failed: [...]`) is readable there.
    summary["body"] = (result["last_body"] or b"")[:2000].decode("utf-8", "replace")
    print(json.dumps(summary, indent=2))
    return 0 if result["healthy"] else 1


if __name__ == "__main__":
    sys.exit(main())
