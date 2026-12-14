#!/usr/bin/env python3
"""Read-only release smoke for an exact canonical API container."""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path, PurePosixPath
import re
import subprocess


CONTAINER_FORMAT = (
    '{"id":{{json .Id}},"image":{{json .Image}},"running":{{json .State.Running}},'
    '"startedAt":{{json .State.StartedAt}},"entrypoint":{{json .Config.Entrypoint}},'
    '"command":{{json .Config.Cmd}},"workingDir":{{json .Config.WorkingDir}},'
    '"mounts":[{{range $i,$m := .Mounts}}{{if $i}},{{end}}{{json $m.Destination}}{{end}}],'
    '"tmpfs":{{json .HostConfig.Tmpfs}}}'
)
IMAGE_FORMAT = (
    '{"id":{{json .Id}},"repoDigests":{{json .RepoDigests}},'
    '"revision":{{json (index .Config.Labels "org.opencontainers.image.revision")}},'
    '"entrypoint":{{json .Config.Entrypoint}},"command":{{json .Config.Cmd}},'
    '"workingDir":{{json .Config.WorkingDir}}}'
)
SEND_READY = """
const response = await fetch('http://127.0.0.1:' + process.argv[1] + '/ready',
  {redirect: 'error', signal: AbortSignal.timeout(3000)});
const chunks = [];
let size = 0;
for await (const chunk of response.body) {
  size += chunk.length;
  if (size > 16384) throw new Error('readiness_body_limit');
  chunks.push(chunk);
}
const body = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)));
if (body === null || Array.isArray(body) || typeof body !== 'object') throw new Error('readiness_body_invalid');
console.log(JSON.stringify({status: response.status, body}));
"""


class SmokeError(Exception):
    def __init__(self, reason, status="failed"):
        self.reason = reason
        self.status = status


def docker(*arguments):
    try:
        result = subprocess.run(["docker", *arguments], check=True, capture_output=True, timeout=10, text=True)
    except FileNotFoundError as error:
        raise SmokeError("docker_cli_unavailable", "blocked") from error
    except (subprocess.SubprocessError, OSError, UnicodeError) as error:
        raise SmokeError("docker_observation_unavailable", "blocked") from error
    if len(result.stdout) > 65_536:
        raise SmokeError("docker_observation_too_large", "blocked")
    return result.stdout


def object_json(value):
    try:
        result = json.loads(value)
    except (ValueError, RecursionError) as error:
        raise SmokeError("invalid_observation") from error
    if not isinstance(result, dict):
        raise SmokeError("invalid_observation")
    return result


def affects_app(destination):
    if not isinstance(destination, str) or not destination.startswith("/"):
        raise SmokeError("invalid_container_path")
    path = PurePosixPath("/" + destination.lstrip("/"))
    app = PurePosixPath("/app")
    return ".." in path.parts or path.is_relative_to(app) or app.is_relative_to(path)


def safe_paths(container, diff):
    mounts = container.get("mounts")
    tmpfs = container.get("tmpfs")
    if not isinstance(mounts, list) or tmpfs is not None and not isinstance(tmpfs, dict):
        raise SmokeError("invalid_container_path")
    if any(affects_app(path) for path in [*mounts, *(tmpfs or {})]):
        raise SmokeError("container_mount_shadows_application")
    for line in diff.splitlines():
        change, separator, path = line.partition(" ")
        if not separator or change not in {"A", "C", "D"}:
            raise SmokeError("invalid_container_diff")
        if affects_app(path):
            raise SmokeError("container_application_files_changed")


def readiness_checks(observed):
    body = observed.get("body")
    if not isinstance(body, dict):
        raise SmokeError("invalid_readiness_body")
    if body.get("service") != "gefi-api":
        raise SmokeError("wrong_service")
    if body.get("mode") != "production" or body.get("productionReady") is not True:
        raise SmokeError("production_readiness_unavailable")
    if body.get("storage") != "postgres":
        raise SmokeError("durable_storage_unavailable")
    verification = body.get("proofVerification")
    if not isinstance(verification, str) or not verification.strip() or verification in {"simulation", "stub"}:
        raise SmokeError("simulation_fallback")
    dependencies = body.get("dependencies")
    if not isinstance(dependencies, dict) or dependencies.get("postgres") != "ready":
        raise SmokeError("postgres_not_ready")
    if observed.get("status") != 200 or body.get("ok") is not True:
        raise SmokeError("service_not_ready")


def smoke(container_id, expected_image, revision, port, command=docker):
    result = {
        "scope": "canonical_api_container_smoke", "observedAt": datetime.now(timezone.utc).isoformat(),
        "containerId": container_id, "expectedImage": expected_image, "sourceRevision": revision,
        "publication": "not_run", "deploymentAction": "not_run", "financialUseApproval": "not_run",
    }
    try:
        inspect = ("container", "inspect", "--format", CONTAINER_FORMAT, container_id)
        before = object_json(command(*inspect))
        image_id = before.get("image")
        if before.get("id") != container_id or before.get("running") is not True or not before.get("startedAt"):
            raise SmokeError("running_container_identity_unavailable")
        if not isinstance(image_id, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id):
            raise SmokeError("container_image_id_invalid")
        image = object_json(command("image", "inspect", "--format", IMAGE_FORMAT, image_id))
        repo_digests = image.get("repoDigests")
        if image.get("id") != image_id or not isinstance(repo_digests, list) or expected_image not in repo_digests:
            raise SmokeError("running_image_digest_mismatch")
        if image.get("revision") != revision:
            raise SmokeError("running_image_revision_mismatch")
        if image.get("workingDir") != "/app/apps/api" or any(
            key not in image or key not in before or before[key] != image[key]
            for key in ("entrypoint", "command", "workingDir")
        ):
            raise SmokeError("runtime_command_identity_mismatch")
        diff = ("container", "diff", container_id)
        safe_paths(before, command(*diff))
        observed = object_json(command("container", "exec", "--env", "NODE_OPTIONS=", container_id,
                                       "node", "--input-type=module", "-e", SEND_READY, str(port)))
        if before != object_json(command(*inspect)):
            raise SmokeError("container_changed_during_probe")
        safe_paths(before, command(*diff))
        result["runtimeIdentity"] = {"imageId": image_id, "image": expected_image, "sourceRevision": image["revision"]}
        body = observed.get("body")
        if isinstance(body, dict):
            result["readiness"] = {
                key: body[key] for key in ("service", "mode", "storage", "productionReady", "proofVerification")
                if isinstance(body.get(key), (str, bool))
            }
        readiness_checks(observed)
        return {**result, "status": "passed"}
    except SmokeError as error:
        return {**result, "status": error.status, "reason": error.reason}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--container", required=True, help="Full running Docker container ID")
    parser.add_argument("--image", required=True, help="Approved platform-specific repository image and digest")
    parser.add_argument("--revision", required=True, help="Approved full Git source revision")
    parser.add_argument("--port", default=8787, type=int, choices=range(1, 65536), metavar="1-65535")
    parser.add_argument("--output", required=True, type=Path, help="New JSON observation file")
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9a-f]{64}", args.container) or not re.fullmatch(r"[0-9a-f]{40}", args.revision):
        parser.error("use full lowercase hexadecimal container and revision identities")
    if not re.fullmatch(r"[a-z0-9][a-z0-9./:_-]*@sha256:[0-9a-f]{64}", args.image):
        parser.error("use a repository image pinned by a SHA-256 digest")
    with args.output.open("x", encoding="utf-8") as stream:
        report = smoke(args.container, args.image, args.revision, args.port)
        json.dump(report, stream, indent=2)
        stream.write("\n")
    return {"passed": 0, "failed": 1, "blocked": 2}[report["status"]]


if __name__ == "__main__":
    raise SystemExit(main())
