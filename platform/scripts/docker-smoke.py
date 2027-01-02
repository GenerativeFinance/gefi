#!/usr/bin/env python3
"""Build an isolated demo stack, test contracts/configuration/outages, preserve evidence."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

PLATFORM = Path(__file__).resolve().parents[1]
# Docker Hub sometimes refuses a hosted runner. The digest makes every source return the same bytes (as in ci/fetch-postgres-image.sh).
DATABASE_SOURCES = ("docker.io/library/postgres", "public.ecr.aws/docker/library/postgres", "mirror.gcr.io/library/postgres")


def fetch_database_image(pinned: str, pull, wait=time.sleep) -> str:
    """Pull the database image that the compose file pins and return the reference that worked. `pull` says whether one pull succeeded."""
    name, _, digest = pinned.partition("@")
    if name.split(":")[0] != "postgres" or not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
        raise RuntimeError(f"the compose file must pin postgres by digest, not {pinned}")
    for delay in (0, 5):
        wait(delay)
        for source in DATABASE_SOURCES:
            if pull(f"{source}@{digest}"):
                return f"{source}@{digest}"
    raise RuntimeError(f"database image unavailable: every registry refused {digest}. This is not a test failure.")


# Asked by a new process inside the API's container: when it reaches a service that the API still calls unavailable, the fault is in the API.
PROBE = """
const dns = require('node:dns/promises');
const ask = async (service, port) => {
  const from = Date.now(), seen = { service };
  try { seen.address = (await dns.lookup(service)).address; } catch (error) { seen.address = String(error.code); }
  seen.lookupMs = Date.now() - from;
  try {
    const answer = await fetch(`http://${service}:${port}/ready`, { signal: AbortSignal.timeout(5000) });
    seen.status = answer.status; seen.body = (await answer.text()).slice(0, 300);
  } catch (error) { seen.error = String(error.cause?.code ?? error.name); }
  seen.totalMs = Date.now() - from;
  console.log(JSON.stringify(seen));
};
Promise.all([ask('quant', 8090), ask('verifier', 8092)]).then(() => process.exit(0));
"""


def round_pack_cases() -> list[dict]:
    """The frozen inputs of the venture round pack and the digest of each recorded output (#1279)."""
    frozen = json.loads((PLATFORM / "packages/db/tests/fixtures/venture-round-pack.json").read_text())
    versions = {"GF-M31": "startup-1_0_0", "GF-M32": "vc-valuation-1_0_0", "GF-M38": "runway-1_0_0"}
    assert set(frozen) == set(versions), sorted(frozen)
    cases = []
    for experiment, record in frozen.items():
        source = json.loads((PLATFORM / record["input"]).read_text())
        if record["case"] is not None:
            source = next(case for case in source["cases"] if case["id"] == record["case"])
        cases.append({"version": versions[experiment], "input": source["input"], "outputSha256": record["outputSha256"]})
    return cases


def explain_failure(compose: list[str], run, say=print) -> None:
    """Say in the job log what the stack looked like when the test failed (#2350). It never changes the result: the test has failed already."""
    questions = {
        "containers": compose + ["ps", "--all", "--format", "json"],
        "seen from the API container": compose + ["exec", "-T", "api", "node", "-e", PROBE],
        **{f"last log lines of {service}": compose + ["logs", "--no-color", "--timestamps", "--tail", "25", service] for service in ("api", "quant", "verifier", "postgres")},
    }
    for name, arguments in questions.items():
        try:
            answer = run(arguments)
        except Exception as error:
            answer = f"not available: {type(error).__name__}"
        say(f"--- {name}\n{answer.strip()[-6000:]}", flush=True)


def start_again(service: str, compose: list[str], run, wait=time.sleep, clock=time.monotonic, limit: float = 15) -> int:
    """Start a stopped service and return how many starts were skipped. `docker compose start` succeeds and prints nothing when it
    takes the container for a running one, so only a new start time shows that the container started again."""
    container = run(f"container-{service}", compose + ["ps", "--all", "--quiet", service]).strip()
    look = ["docker", "inspect", "--format", "{{.State.StartedAt}}", container]
    before, deadline, skipped = run(f"stopped-{service}", look), clock() + limit, 0
    while True:
        run(f"recover-{service}" + (f"-{skipped + 1}" if skipped else ""), compose + ["start", service])
        if run(f"started-{service}", look) != before:
            return skipped
        skipped += 1
        if clock() >= deadline:
            raise RuntimeError(f"{service} was not started again: docker compose skipped {skipped} starts in {limit:.0f} seconds")
        wait(0.5)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=str(PLATFORM / "infra/docker/reports"))
    args = parser.parse_args()
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    project = f"gefi69-{os.getpid()}"
    compose = ["docker", "compose", "--project-name", project, "--file", str(PLATFORM / "infra/docker/docker-compose.yml")]
    record = {"status": "not_run", "sourceRevision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=PLATFORM, text=True).strip(), "project": project, "steps": []}

    def command(name: str, arguments: list[str], *, expected_error: str | None = None, timeout: int = 120, stdin: str | None = None) -> str:
        print(f"{name}: starting", flush=True)
        start = time.monotonic()
        result = subprocess.run(arguments, cwd=PLATFORM, input=stdin, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=timeout)
        (output / f"{name}.txt").write_text(result.stdout)
        passed = result.returncode == 0 if expected_error is None else result.returncode != 0 and expected_error in result.stdout
        record["steps"].append({"name": name, "status": "passed" if passed else "failed", "exitCode": result.returncode, "expectedError": expected_error, "elapsedSeconds": round(time.monotonic() - start, 3)})
        print(f"{name}: {'passed' if passed else 'failed'} (exit {result.returncode}, {time.monotonic() - start:.1f} s)", flush=True)
        if not passed:
            raise RuntimeError(f"{name} failed; see {name}.txt: {result.stdout[-2000:]}")
        return result.stdout

    def http(base: str, path: str, *, data=None, expected: int = 200):
        body = None if data is None else json.dumps(data).encode()
        request = Request(base + path, data=body, headers={"content-type": "application/json"})
        try:
            with urlopen(request, timeout=8) as response:
                status, payload = response.status, response.read()
        except HTTPError as error:
            status, payload = error.code, error.read()
        assert status == expected, (path, status, payload[:1000])
        return json.loads(payload)

    api = f"http://127.0.0.1:{os.environ.get('GEFI_API_PORT', '8787')}"
    web = f"http://127.0.0.1:{os.environ.get('GEFI_WEB_PORT', '3000')}"

    def wait_ready(base: str, expected: int = 200):
        deadline = time.monotonic() + 45
        while True:
            try:
                return http(base, "/ready", expected=expected)
            except (AssertionError, OSError, URLError):
                if time.monotonic() >= deadline:
                    raise
                time.sleep(0.5)

    try:
        command("docker-version", ["docker", "version"])
        command("compose-version", ["docker", "compose", "version"])
        resolved = json.loads(command("compose-resolved", compose + ["config", "--format", "json"]))
        for name in ["api", "web", "quant", "verifier"]:
            build = resolved["services"][name]["build"]
            assert Path(build["context"]).resolve() == PLATFORM
            assert (PLATFORM / build["dockerfile"]).is_file()
        assert resolved["services"]["web"]["environment"]["API_INTERNAL_URL"] == "http://api:8787"
        assert resolved["services"]["api"]["environment"]["QUANT_ENGINE_URL"] == "http://quant:8090"
        assert resolved["services"]["api"]["environment"]["ZK_VERIFIER_URL"] == "http://verifier:8092"

        def pull(reference: str) -> bool:
            start = time.monotonic()
            try:
                result = subprocess.run(["docker", "pull", "--quiet", reference], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=60)
                code, text = result.returncode, result.stdout
            except subprocess.TimeoutExpired:
                code, text = 124, "no answer in 60 seconds\n"
            with (output / "database-image.txt").open("a") as log:
                log.write(f"{reference}: exit {code}\n{text}")
            record["steps"].append({"name": "database-image", "status": "passed" if code == 0 else "refused", "exitCode": code, "source": reference, "elapsedSeconds": round(time.monotonic() - start, 3)})
            return code == 0

        override = output / "database-image.json"
        override.write_text(json.dumps({"services": {"postgres": {"image": fetch_database_image(resolved["services"]["postgres"]["image"], pull)}}}))
        compose += ["--file", str(override)]
        command("clean-build", compose + ["--progress", "plain", "build", "--no-cache"], timeout=1200)

        negative = [
            ("api-no-mode", "api", {"GEFI_MODE": ""}, "GEFI_MODE"),
            ("api-no-production-database", "api", {"GEFI_MODE": "production", "DATABASE_URL": ""}, "DATABASE_URL"),
            ("api-no-production-verifier", "api", {"GEFI_MODE": "production", "ZK_VERIFIER_URL": ""}, "ZK_VERIFIER_URL"),
            ("api-invalid-port", "api", {"PORT": "invalid"}, "PORT"),
            ("api-production-capability", "api", {"GEFI_MODE": "production"}, "Production startup is unavailable"),
            ("web-no-production-api", "web", {"GEFI_MODE": "production", "API_INTERNAL_URL": ""}, "API_INTERNAL_URL"),
            ("web-production-loopback", "web", {"GEFI_MODE": "production", "API_INTERNAL_URL": "http://localhost:8787"}, "loopback"),
            ("quant-no-mode", "quant", {"GEFI_MODE": ""}, "GEFI_MODE=demo"),
            ("verifier-no-mode", "verifier", {"GEFI_MODE": ""}, "GEFI_MODE=demo"),
        ]
        for name, service, environment, expected_error in negative:
            arguments = compose + ["run", "--rm", "--no-deps"]
            for key, value in environment.items():
                arguments += ["--env", f"{key}={value}"]
            command(name, arguments + [service], expected_error=expected_error, timeout=60)

        command("startup", compose + ["up", "--detach", "--wait", "--wait-timeout", "180"], timeout=240)
        ready = wait_ready(api)
        assert ready["mode"] == "demo" and ready["storage"] == "memory" and ready["proofVerification"] == "simulation"
        assert ready["productionReady"] is False
        assert all(value == "ready" for value in ready["dependencies"].values())
        assert wait_ready(web)["service"] == "gefi-web"
        command("runtime-versions", compose + ["exec", "-T", "api", "node", "--version"])
        # Each runtime image holds only what its service runs. The interpreter it has looks for the rest.
        extra = ["sh", "bash", "dash", "busybox", "apt", "apt-get", "dpkg", "perl", "curl", "npm", "npx", "pnpm", "yarn", "corepack", "pip", "pip3"]
        looks = {"node": "const fs=require('fs'),p=require('path');const f=%s.filter(t=>process.env.PATH.split(':').some(d=>fs.existsSync(p.join(d,t))));if(f.length||fs.existsSync('/usr/local/lib/node_modules'))throw Error('found '+f)",
                 "python": "import importlib.util,shutil,sys; f=[t for t in %s if shutil.which(t)]+[m for m in ('pip',) if importlib.util.find_spec(m)]; sys.exit('found '+str(f) if f else 0)"}
        for service, interpreter in (("api", "node"), ("web", "node"), ("quant", "python")):
            command(f"no-shell-or-installer-{service}", compose + ["exec", "-T", service, interpreter, "-e" if interpreter == "node" else "-c",
                                                                      looks[interpreter] % json.dumps(extra)])
        # The API starts the models itself, so its image needs their interpreter and files: three real runs, as staging starts them.
        cases = round_pack_cases()
        ran = command("api-round-pack-models", compose + ["exec", "-T", "api", "node", "node_modules/tsx/dist/cli.mjs", "scripts/check-model-runtime.mts", "--run"],
                      stdin=json.dumps(cases))
        assert json.loads(ran.splitlines()[-1])["ran"] == [case["version"] for case in cases]
        command("container-dns-and-quant", compose + ["exec", "-T", "api", "node", "-e", """
          (async()=>{
            const q=await fetch('http://quant:8090/v1/models/demo/calculations',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({modelId:'demo',scenarioId:'base',assumptions:[{key:'cash_on_hand',value:1000000,unit:'currency'},{key:'monthly_burn',value:100000,unit:'currency'},{key:'monthly_revenue',value:50000,unit:'currency'}]})});
            const result=await q.json();
            if(!q.ok||result.engine!=='python'||result.metrics.runway_months!==20)throw Error(JSON.stringify(result));
            const v=await fetch('http://verifier:8092/ready');const verifier=await v.json();
            if(!v.ok||verifier.proofVerification!=='unavailable'||verifier.productionReady!==false)throw Error('invalid verifier capability');
            console.log(JSON.stringify({quant:result,verifier}));
          })().catch(e=>{console.error(e);process.exit(1)});
        """])
        org = http(web, "/api/control/v1/organizations", data={"name": "Docker contract", "slug": "docker-contract"}, expected=201)
        model = http(web, "/api/control/v1/models", data={"organizationId": org["id"], "name": "Runway"}, expected=201)
        scenario = http(web, f"/api/control/v1/models/{model['id']}/scenarios", data={"name": "Base"}, expected=201)
        calculation = http(web, f"/api/control/v1/models/{model['id']}/calculations", data={"scenarioId": scenario["id"], "assumptions": [{"key": "cash_on_hand", "value": 1000000, "unit": "currency"}, {"key": "monthly_burn", "value": 100000, "unit": "currency"}, {"key": "monthly_revenue", "value": 50000, "unit": "currency"}]}, expected=201)
        assert calculation["metrics"]["runway_months"] == 20 and calculation["engine"] == "typescript"
        (output / "service-contract.json").write_text(json.dumps({"apiReadiness": ready, "calculation": calculation}, indent=2) + "\n")
        record["steps"].append({"name": "web-proxy-runway-contract", "status": "passed"})

        for service in ["quant", "verifier", "postgres"]:
            command(f"stop-{service}", compose + ["stop", "--timeout", "2", service])
            unavailable = wait_ready(api, expected=503)
            assert unavailable["dependencies"][service] == "unavailable"
            assert http(api, "/live")["ok"] is True
            wait_ready(web, expected=503)
            skipped = start_again(service, compose, command)
            wait_ready(api)
            wait_ready(web)
            record["steps"].append({"name": f"{service}-outage-and-recovery", "status": "passed", "skippedStarts": skipped})
        command("stop-api", compose + ["stop", "--timeout", "2", "api"])
        wait_ready(web, expected=503)
        assert http(web, "/api/control/v1/models", expected=503)["error"] == "control_api_unavailable"
        skipped = start_again("api", compose, command)
        wait_ready(api)
        wait_ready(web)
        record["steps"].append({"name": "api-outage-and-recovery", "status": "passed", "skippedStarts": skipped})
        command("final-state", compose + ["ps", "--format", "json"])
        record["status"] = "passed"
        return 0
    except Exception as error:
        record["status"] = "failed"
        record["error"] = str(error)
        print(f"Docker smoke failed: {error}", flush=True)
        explain_failure(compose, lambda arguments: subprocess.run(arguments, cwd=PLATFORM, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=20).stdout)
        return 1
    finally:
        try:
            command("service-logs", compose + ["logs", "--no-color"], timeout=30)
            command("cleanup", compose + ["down", "--volumes", "--remove-orphans"], timeout=60)
        except Exception as error:
            record["cleanupError"] = str(error)
        (output / "result.json").write_text(json.dumps(record, indent=2) + "\n")


if __name__ == "__main__":
    raise SystemExit(main())
