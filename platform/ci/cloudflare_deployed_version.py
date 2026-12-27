"""Post-deploy check that the version `wrangler deploy` just uploaded is the one Cloudflare serves (#1256, #93).

deploy-cloudflare.yml runs this after `Deploy gefi-auth`. gefi-auth has no public route, so there is no address to probe.
Instead this reads Cloudflare's own record back with the deploy job's credentials, and passes only when:

- the deploy step wrote exactly one deploy record (WRANGLER_OUTPUT_FILE_PATH), for this Worker in this environment;
- that version, and no other, takes 100% of the traffic;
- it carries this commit in its message, and exactly the plain variables the committed configuration sets for this environment.

A read that fails, or an older deployment still being reported, is retried until the attempts are used up; the last reason is
reported. It shows that the intended code and settings are live. It does not show that a request succeeds: no request is sent.
It never deploys, and prints names and identifiers, not variable values. Standard library only.

    python3 platform/ci/cloudflare_deployed_version.py --package @gefi/worker-auth --config workers/auth/wrangler.jsonc \
        --environment staging --commit <sha> --record deploy.ndjson

Exit 0: verified. Exit 1: not verified. Exit 2: bad arguments.
"""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import time

REASONS = ("verified", "no_single_deploy_record", "wrong_worker", "unreadable", "not_live", "wrong_commit", "wrong_variables")


def message(commit):
    """What the deploy step passes as `--message`, so the uploaded version names its commit."""
    return f"commit {commit}"


def expected(config, environment):
    """(Worker name, plain variables) for one environment of a wrangler configuration. Wrangler does not inherit `vars`."""
    return f"{config['name']}-{environment}", config["env"][environment].get("vars", {})


def deployed(lines, worker, environment):
    """(version id, None), or (None, reason) when the record does not name one version of this Worker."""
    try:
        records = [entry for entry in map(json.loads, filter(str.strip, lines)) if entry.get("type") == "deploy"]
    except (ValueError, AttributeError):
        return None, "no_single_deploy_record"
    if len(records) != 1 or not isinstance(records[0].get("version_id"), str) or not records[0]["version_id"]:
        return None, "no_single_deploy_record"
    if (records[0].get("worker_name"), records[0].get("wrangler_environment")) != (worker, environment):
        return None, "wrong_worker"
    return records[0]["version_id"], None


def judge(version_id, status, version, commit, variables):
    """(reason, detail) for Cloudflare's answers: `status` is the current deployment and `version` the uploaded version."""
    try:
        live = [(row["version_id"], row["percentage"]) for row in status["versions"]]
        uploaded, note = version["id"], (version.get("annotations") or {}).get("workers/message")
        plain = {row["name"]: row["text"] for row in version["resources"]["bindings"] if row["type"] == "plain_text"}
    except (KeyError, TypeError, AttributeError) as error:
        return "unreadable", f"unexpected answer: {type(error).__name__}"
    if live != [(version_id, 100)]:
        return "not_live", "serving " + (", ".join(f"{name} at {share}%" for name, share in live) or "nothing")
    if uploaded != version_id:
        return "unreadable", f"asked for {version_id}, got {uploaded}"
    if note != message(commit):
        return "wrong_commit", "the version's message does not name this commit"
    differing = sorted(name for name in {*plain, *variables} if plain.get(name) != variables.get(name))
    if differing:
        return "wrong_variables", ", ".join(differing)
    return "verified", version_id


def wrangler(package, *words):
    """Wrangler's JSON answer, or None. Its own error text goes to the log."""
    try:
        done = subprocess.run(["pnpm", "--filter", package, "exec", "wrangler", *words, "--json"],
                              stdout=subprocess.PIPE, text=True, timeout=60)
        return json.loads(done.stdout) if done.returncode == 0 else None
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None


def check(version_id, commit, variables, attempts, delay, ask, sleep=time.sleep):
    history = []
    for attempt in range(1, attempts + 1):
        reason, detail = judge(version_id, ask("deployments", "status"), ask("versions", "view", version_id), commit, variables)
        history.append({"attempt": attempt, "reason": reason, "detail": detail})
        # A version never changes, so a wrong commit or variable cannot become right by waiting.
        if reason not in ("unreadable", "not_live"):
            break
        if attempt < attempts:
            sleep(delay)
    return history


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    for name in ("package", "config", "environment", "commit", "record"):
        parser.add_argument(f"--{name}", required=True)
    parser.add_argument("--attempts", type=int, default=6)
    parser.add_argument("--delay", type=float, default=5.0)
    args = parser.parse_args(argv)
    if args.attempts < 1 or args.delay < 0 or not re.fullmatch("[0-9a-f]{40}", args.commit):
        parser.error("attempts >= 1, delay >= 0 and a full commit SHA are required")
    try:
        worker, variables = expected(json.loads(Path(args.config).read_text()), args.environment)
    except (OSError, ValueError, KeyError) as error:
        parser.error(f"cannot read {args.environment} from {args.config}: {type(error).__name__}")
    record = Path(args.record)
    version_id, reason = deployed(record.read_text().splitlines() if record.is_file() else [], worker, args.environment)
    history = [{"attempt": 0, "reason": reason, "detail": args.record}] if reason else check(
        version_id, args.commit, variables, args.attempts, args.delay,
        lambda *words: wrangler(args.package, *words, "--env", args.environment))
    result = history[-1]["reason"]
    print(json.dumps({"worker": worker, "version": version_id, "commit": args.commit, "result": result, "history": history}, indent=2))
    return 0 if result == "verified" else 1


if __name__ == "__main__":
    sys.exit(main())
