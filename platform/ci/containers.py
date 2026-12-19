"""Which container images a change affects (#963).

The map is read from the Dockerfiles that docker-compose.yml builds: each image's context is the set of
`COPY` sources it takes from `platform/` (the build context of every service). A changed path affects an image
when it is, or lies under, one of those sources. Shared roots (workspace manifests, shared packages, the Docker
infrastructure, the smoke runner, this map and the workflows that run it) affect every image.

Anything this module cannot read with certainty is treated as affecting every image: a change whose commit range
is unknown (`change_range`), a diff that cannot be computed, a compose build it cannot map to one Dockerfile inside
`platform/`, a compose Dockerfile that is missing, an `ADD`, a `COPY` it cannot parse, an instruction it does not
know, a heredoc, a custom `syntax` frontend or another escape character.

Stdlib only, so it runs in every lane and in `Platform / Required`.
"""
from fnmatch import fnmatchcase
from pathlib import Path
import re
import shlex
import subprocess

import change_range

PLATFORM = Path(__file__).resolve().parents[1]
REPOSITORY = PLATFORM.parent
COMPOSE = "infra/docker/docker-compose.yml"
# Paths relative to platform/ that change what every image is built from or how the stack is smoke-tested.
SHARED_PLATFORM = ("package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json", "packages",
                   "contracts", ".dockerignore", ".node-version", "infra/docker", "scripts/docker-smoke.py",
                   "ci/containers.py", "ci/change_range.py")
# Repository-relative paths outside platform/ that do the same.
SHARED_REPOSITORY = (".github/workflows/platform-ci.yml", ".github/workflows/platform-docker.yml")


# Every Dockerfile instruction. Anything else is a typo or a line the joiner below misread, so it is not mapped.
INSTRUCTIONS = frozenset({"ADD", "ARG", "CMD", "COPY", "ENTRYPOINT", "ENV", "EXPOSE", "FROM", "HEALTHCHECK", "LABEL",
                          "MAINTAINER", "ONBUILD", "RUN", "SHELL", "STOPSIGNAL", "USER", "VOLUME", "WORKDIR"})
DIRECTIVE = re.compile(r"#\s*(syntax|escape|check)\s*=\s*(.*?)\s*", re.IGNORECASE)
# A BuildKit heredoc (`<<EOF`, `<<-"EOF"`): its body lines are not instructions, and this reader does not parse them.
HEREDOC = re.compile(r"<<-?\s*[\"']?[A-Za-z_]")


class MapError(ValueError):
    """The context map cannot be computed; callers treat every image as affected."""


def _instructions(text):
    """Yield (instruction, arguments) with continuation lines joined and comments dropped.

    Like Docker, comment and empty lines inside a continued instruction are skipped rather than ending it. Leading
    parser directives are honoured only when they keep Docker's default syntax: another frontend or escape character
    changes how every later line reads, so it is refused.
    """
    pending = ""
    directives = True
    for raw in text.splitlines():
        line = raw.strip()
        if directives:
            found = DIRECTIVE.fullmatch(line)
            if found:
                key, value = found.group(1).lower(), found.group(2)
                if key == "syntax" or (key == "escape" and value != "\\"):
                    raise MapError(f"parser directive {key}={value} is not mapped")
                continue
            directives = False
        if not line or line.startswith("#"):
            continue
        if line.endswith("\\"):
            pending += line[:-1] + " "
            continue
        line = pending + line
        pending = ""
        parts = line.split(maxsplit=1)
        instruction, rest = parts[0].upper(), parts[1] if len(parts) == 2 else ""
        if instruction not in INSTRUCTIONS:
            raise MapError(f"unknown dockerfile instruction {parts[0]!r}")
        if instruction in ("RUN", "COPY", "ADD", "ONBUILD") and HEREDOC.search(rest):
            raise MapError(f"{instruction} heredoc is not mapped")
        yield instruction, rest
    if pending:
        raise MapError("dockerfile ends inside a continued instruction")


def copy_sources(text):
    """Build-context sources of every COPY; COPY --from (another stage) is not context."""
    sources = []
    for instruction, rest in _instructions(text):
        if instruction == "ADD":
            raise MapError("ADD is not mapped; use COPY")
        if instruction == "RUN" and re.match(r"^(?:--\S+\s+)*--mount(?:[=\s]|$)", rest):
            raise MapError("RUN --mount is not mapped")
        if instruction != "COPY":
            continue
        if rest.startswith("["):
            raise MapError(f"JSON-form COPY is not mapped: {rest}")
        try:
            words = shlex.split(rest)
        except ValueError as error:
            raise MapError("invalid COPY arguments") from error
        flags = [word for word in words if word.startswith("--")]
        arguments = [word for word in words if not word.startswith("--")]
        if any(flag.startswith("--from") for flag in flags):
            continue
        if len(arguments) < 2:
            raise MapError(f"COPY without a source and destination: {rest}")
        for source in arguments[:-1]:
            source = source.removeprefix("./").rstrip("/")
            if not source or source == "." or source.startswith("/") or ".." in source.split("/") or "$" in source:
                raise MapError(f"COPY source is not a fixed path inside the context: {source!r}")
            sources.append(source)
    if not sources:
        raise MapError("dockerfile copies nothing from the build context")
    return sources


def compose_dockerfiles(platform=PLATFORM):
    """Image name -> Dockerfile path (relative to platform/) for each service compose builds.

    Every service with a `build` must name its own Dockerfile inside platform/ and build from platform/ itself. A
    shorthand `build: <dir>`, a missing context or Dockerfile, an inline Dockerfile or additional contexts would let a
    build read files this map does not list, so each is refused.
    """
    text = (platform / COMPOSE).read_text()
    images, built, contexts, section, service = {}, set(), {}, None, None
    for line in text.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        match = re.match(r"^([A-Za-z0-9_.-]+):", line)
        if match:
            section, service = match.group(1), None
            continue
        match = re.match(r"^  ([A-Za-z0-9_.-]+):\s*$", line)
        if match and section == "services":
            service = match.group(1)
            continue
        match = re.match(r"^\s+build:\s*(.*?)\s*$", line)
        if match and service is not None:
            if match.group(1):
                raise MapError(f"service {service} uses a build shorthand; name its context and dockerfile")
            built.add(service)
            continue
        match = re.match(r"^\s+(dockerfile_inline|additional_contexts):", line)
        if match:
            raise MapError(f"service {service} uses {match.group(1)}, which is not mapped")
        match = re.match(r"^\s+dockerfile:\s*(\S+)\s*$", line)
        if match:
            if service is None or service in images:
                raise MapError(f"dockerfile line outside one service: {line.strip()}")
            dockerfile = match.group(1)
            if dockerfile.startswith("/") or ".." in dockerfile.split("/") or "$" in dockerfile:
                raise MapError(f"service {service} dockerfile {dockerfile} is not a fixed path inside platform/")
            images[service] = dockerfile
        match = re.match(r"^\s+context:\s*(\S+)\s*$", line)
        if match:
            if match.group(1) != "../..":
                raise MapError(f"service {service} builds from {match.group(1)}, not platform/")
            contexts[service] = match.group(1)
    for service in sorted(built | set(images)):
        if service not in images or service not in contexts:
            raise MapError(f"service {service} must name both its context and its dockerfile")
    if not images:
        raise MapError("compose builds no images")
    return images


def context_map(platform=PLATFORM):
    """Image name -> sorted COPY sources, relative to platform/."""
    found = {}
    for image, dockerfile in compose_dockerfiles(platform).items():
        path = platform / dockerfile
        if not path.is_file():
            raise MapError(f"{image}: {dockerfile} does not exist")
        found[image] = sorted(set(copy_sources(path.read_text())) | {dockerfile})
    return found


def _under(path, source):
    if any(character in source for character in "*?["):
        return fnmatchcase(path, source) or fnmatchcase(path, source + "/*")
    return path == source or path.startswith(source + "/")


def affected(paths, mapping):
    """Image name -> sorted changed paths that reach it. Unaffected images are omitted."""
    hits = {image: set() for image in mapping}
    for path in paths:
        if path in SHARED_REPOSITORY:
            for image in hits:
                hits[image].add(path)
            continue
        if not path.startswith("platform/"):
            continue
        inside = path[len("platform/"):]
        if any(_under(inside, root) for root in SHARED_PLATFORM):
            for image in hits:
                hits[image].add(path)
            continue
        for image, sources in mapping.items():
            if any(_under(inside, source) for source in sources):
                hits[image].add(path)
    return {image: sorted(found) for image, found in sorted(hits.items()) if found}


def changed_paths(base="HEAD^1", head="HEAD", root=REPOSITORY):
    """Repository-relative paths changed between two commits (renames count at both ends)."""
    try:
        output = subprocess.run(["git", "diff", "--name-only", "--no-renames", "-z", base, head], cwd=root,
                                check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout
    except (OSError, subprocess.CalledProcessError) as error:
        detail = getattr(error, "stderr", b"") or b""
        raise MapError(f"cannot diff {base}..{head}: {detail.decode(errors='replace').strip() or error}") from error
    return sorted(name.decode() for name in output.split(b"\0") if name)


def assess(paths=None, platform=PLATFORM, force_reason=None, root=REPOSITORY):
    """The applicability decision for the containers lane, always with a reason.

    `paths` None means "the range the tested event changed" (`change_range.resolve`: a pull request's merge
    against its base, a push's before..after); the decision then records that range. A range that is unknown
    marks every image, like `force_reason` (for example a manual dispatch).
    """
    try:
        mapping = context_map(platform)
    except (OSError, MapError) as error:
        return {"affected": True, "images": {}, "changed_paths": None,
                "reason": f"affected: context map could not be computed ({error}); running the full smoke"}
    if force_reason:
        return {"affected": True, "images": {image: [] for image in sorted(mapping)}, "changed_paths": None,
                "reason": f"affected: {force_reason}; running the full smoke"}
    tested = None
    try:
        if paths is None:
            tested = change_range.resolve(root=root)
            paths = changed_paths(tested.base, tested.head, root)
        paths = sorted(paths)
    except (MapError, change_range.Unknown) as error:
        return {"affected": True, "images": {image: [] for image in sorted(mapping)}, "changed_paths": None,
                "reason": f"affected: changed paths could not be computed ({error}); running the full smoke"}
    # A decision taken from an event names its range, so "not affected" can be checked against the commits it read.
    over, recorded = (f" ({tested})", {"range": tested._asdict()}) if tested else ("", {})
    images = affected(paths, mapping)
    if not images:
        return {"affected": False, "images": {}, "changed_paths": len(paths), **recorded,
                "reason": f"not affected: 0 of {len(paths)} changed paths in any Docker context{over}"}
    matched = sorted({path for found in images.values() for path in found})
    return {"affected": True, "images": images, "changed_paths": len(paths), **recorded,
            "reason": f"affected: {len(matched)} of {len(paths)} changed paths reach {', '.join(images)}{over}"}
