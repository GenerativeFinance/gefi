"""Bounded exact scanner for flat regular-file gefi-bundle-tar-v1 packages.

No extraction to disk, no symlinks/devices, no compressed/nested-format claims.
Wheel/OCI transitive contents require their dedicated inventory and notice checks.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import tarfile


def canonical_path(path):
    if not path or len(path) > 512 or path.startswith("/") or "\\" in path or "\0" in path or any(part in ("", ".", "..") for part in path.split("/")):
        raise ValueError("noncanonical package path")
    return path


def scan_bytes(archive, *, max_archive_bytes=32 * 1024 * 1024, max_file_bytes=16 * 1024 * 1024, max_total_bytes=64 * 1024 * 1024, max_files=10000):
    if not archive or len(archive) > max_archive_bytes:
        raise ValueError("archive size limit")
    records, seen, total, members = [], set(), 0, 0
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:") as package:
        for member in package:
            members += 1
            if members > max_files:
                raise ValueError("package member limit")
            canonical_path(member.name)
            if member.name in seen:
                raise ValueError("duplicate package path")
            seen.add(member.name)
            if not member.isfile() or member.size > max_file_bytes or member.size < 0:
                raise ValueError("unsupported entry or file size limit")
            total += member.size
            if total > max_total_bytes:
                raise ValueError("uncompressed package limit")
            content = package.extractfile(member).read(max_file_bytes + 1)
            if len(content) != member.size:
                raise ValueError("truncated package member")
            records.append({"path": member.name, "sha256": hashlib.sha256(content).hexdigest(), "bytes": len(content)})
        if any(archive[package.offset:]):
            raise ValueError("nonzero trailing package bytes")
    if not records:
        raise ValueError("empty package")
    return {"artifactDigest": hashlib.sha256(archive).hexdigest(), "artifactBytes": len(archive), "files": sorted(records, key=lambda r: r["path"]),
            "format": "gefi-bundle-tar-v1", "limitations": ["Flat regular-file byte coverage only; not legal review or opaque wheel/OCI transitive inspection."]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("artifact", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    # Inspect the size before reading; archive reads are bounded as well.
    if args.artifact.stat().st_size > 32 * 1024 * 1024:
        raise SystemExit("archive size limit")
    result = scan_bytes(args.artifact.read_bytes())
    args.output.write_text(json.dumps(result, indent=2) + "\n")
