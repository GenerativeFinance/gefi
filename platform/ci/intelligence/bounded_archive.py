"""Bounded extraction of a CI evidence archive into a fresh quarantine directory (#1616, parent #1595).

Contract: `gefi.ci-intel.quarantine-extraction.v1`.

`extract_to_quarantine(data, quarantine_root, limits)` takes the bytes of a zip archive that a trusted collector has
already fetched and digest-checked (#1614), and either:
- writes every member into a new directory created under `quarantine_root`, and returns a report with one entry per
  file (name, bytes, sha256); or
- raises `ArchiveRefused` with one `reason` from `REASONS`, after removing everything it wrote. A refused archive
  leaves nothing behind, so a caller can never read a partial extraction.

Nothing is executed, imported or evaluated, and nothing is written outside the new quarantine directory.

Controls:
- **Compressed size:** the archive is refused before it is opened if it is larger than `max_compressed_bytes`.
- **Members:** at most `max_members`. Only regular files and empty directory entries are accepted. Symlinks, devices,
  FIFOs, sockets, encrypted members and compression methods other than stored and deflate are refused.
- **Names:** relative only. Each path component must match `[A-Za-z0-9._-]+`, may not be `.` or `..`, and the path may
  not exceed `max_path_depth` components or `max_path_length` characters. Absolute paths, drive letters, backslashes,
  NUL (including a NUL that zipfile would silently cut the name at) and other control characters are refused. Two names that differ only in letter case, or a file that is also used
  as a directory, are refused as duplicates.
- **Suffixes:** files must end in one of `allowed_suffixes` (`.json` and `.jsonl` by default).
- **Decompressed size:** bytes are counted as they are decompressed, never taken from the header. A member is refused
  past `max_member_bytes`, the archive past `max_uncompressed_bytes`, and either past `max_ratio` times its compressed
  size. A member whose output length differs from its declared size, or whose CRC fails, is refused.
- **Writes:** directories are created one component at a time with mode 0700 and files are opened with
  `O_CREAT | O_EXCL | O_NOFOLLOW` and mode 0600, so an existing path or a symlink is never written through.

Stdlib only. Python 3.11 or later.
"""
from __future__ import annotations

import dataclasses
import hashlib
import io
import os
import re
import shutil
import stat
import tempfile
import zipfile
import zlib
from pathlib import Path

CONTRACT = "gefi.ci-intel.quarantine-extraction.v1"

REASONS = frozenset({
    "limits_invalid", "quarantine_root_invalid", "archive_too_large", "archive_invalid", "archive_too_many_members",
    "member_name_refused", "member_path_too_deep", "member_duplicate", "member_symlink_refused",
    "member_type_refused", "member_encrypted_refused", "member_method_refused", "member_suffix_refused",
    "member_too_large", "archive_too_large_uncompressed", "member_ratio_refused", "member_size_mismatch",
    "archive_empty", "write_refused",
})

COMPONENT = re.compile(r"^[A-Za-z0-9._-]+\Z")
ALLOWED_METHODS = frozenset({zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED})
CHUNK = 64 * 1024


class ArchiveRefused(Exception):
    """The archive was refused. `reason` is one of `REASONS`; `member` is the member's index, never its content."""

    def __init__(self, reason: str, member: int | None = None):
        assert reason in REASONS, reason
        super().__init__(reason if member is None else f"{reason} (member {member})")
        self.reason, self.member = reason, member


@dataclasses.dataclass(frozen=True)
class Limits:
    max_compressed_bytes: int = 64 * 1024 * 1024
    max_uncompressed_bytes: int = 128 * 1024 * 1024
    max_members: int = 256
    max_member_bytes: int = 16 * 1024 * 1024
    max_path_depth: int = 6
    max_path_length: int = 200
    max_ratio: int = 100
    allowed_suffixes: tuple[str, ...] = (".json", ".jsonl")

    def __post_init__(self):
        numbers = (self.max_compressed_bytes, self.max_uncompressed_bytes, self.max_members, self.max_member_bytes,
                   self.max_path_depth, self.max_path_length, self.max_ratio)
        if any(not isinstance(n, int) or isinstance(n, bool) or n <= 0 for n in numbers):
            raise ArchiveRefused("limits_invalid")
        if (isinstance(self.allowed_suffixes, str) or not self.allowed_suffixes
                or not all(isinstance(s, str) and re.fullmatch(r"\.[a-z0-9]{1,16}", s) for s in self.allowed_suffixes)):
            raise ArchiveRefused("limits_invalid")


def _check_name(name: str, limits: Limits, index: int) -> tuple[str, ...]:
    """Return the path components of a safe member name, or refuse."""
    if not isinstance(name, str) or not name or len(name) > limits.max_path_length:
        raise ArchiveRefused("member_name_refused", index)
    trimmed = name[:-1] if name.endswith("/") else name
    parts = tuple(trimmed.split("/"))
    for part in parts:
        if part in ("", ".", "..") or not COMPONENT.match(part):
            raise ArchiveRefused("member_name_refused", index)
    if len(parts) > limits.max_path_depth:
        raise ArchiveRefused("member_path_too_deep", index)
    return parts


def _member_kind(info: zipfile.ZipInfo, index: int) -> str:
    """'dir' or 'file'. Unix mode bits, when present, must describe a regular file or a directory."""
    mode = info.external_attr >> 16
    if mode:
        if stat.S_ISLNK(mode):
            raise ArchiveRefused("member_symlink_refused", index)
        if stat.S_IFMT(mode):  # type bits present: they must be a regular file or a directory, matching the name
            if not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
                raise ArchiveRefused("member_type_refused", index)
            if stat.S_ISDIR(mode) != info.filename.endswith("/"):
                raise ArchiveRefused("member_type_refused", index)
    return "dir" if info.filename.endswith("/") else "file"


def _validate(infos: list[zipfile.ZipInfo], limits: Limits) -> list[tuple[zipfile.ZipInfo, tuple[str, ...], str]]:
    """Check every member before anything is written."""
    if len(infos) > limits.max_members:
        raise ArchiveRefused("archive_too_many_members")
    seen_files: set[tuple[str, ...]] = set()
    seen_dirs: set[tuple[str, ...]] = set()
    folded: set[str] = set()
    plan = []
    for index, info in enumerate(infos):
        # zipfile cuts a name at its first NUL; the name as stored must be the name we act on.
        if getattr(info, "orig_filename", info.filename) != info.filename:
            raise ArchiveRefused("member_name_refused", index)
        parts = _check_name(info.filename, limits, index)
        kind = _member_kind(info, index)
        if info.flag_bits & 0x1:
            raise ArchiveRefused("member_encrypted_refused", index)
        if info.compress_type not in ALLOWED_METHODS:
            raise ArchiveRefused("member_method_refused", index)
        key = "/".join(parts).casefold()
        if key in folded:
            raise ArchiveRefused("member_duplicate", index)
        folded.add(key)
        if kind == "dir":
            if info.file_size:
                raise ArchiveRefused("member_type_refused", index)
            if parts in seen_files:
                raise ArchiveRefused("member_duplicate", index)
            seen_dirs.add(parts)
        else:
            if not parts[-1].endswith(limits.allowed_suffixes):
                raise ArchiveRefused("member_suffix_refused", index)
            if parts in seen_dirs:
                raise ArchiveRefused("member_duplicate", index)
            seen_files.add(parts)
        plan.append((info, parts, kind))
    # A file may not also be a parent directory of another member.
    for _, parts, _ in plan:
        for depth in range(1, len(parts)):
            if parts[:depth] in seen_files:
                raise ArchiveRefused("member_duplicate")
    if not seen_files:
        raise ArchiveRefused("archive_empty")
    return plan


def _make_dirs(root: Path, parts: tuple[str, ...], index: int) -> Path:
    """Create each component under `root` (mode 0700), refusing anything that is not a plain directory we own."""
    current = root
    for part in parts:
        current = current / part
        try:
            os.mkdir(current, 0o700)
        except FileExistsError:
            if not stat.S_ISDIR(os.lstat(current).st_mode):
                raise ArchiveRefused("write_refused", index)
    return current


def _write_member(archive: zipfile.ZipFile, info: zipfile.ZipInfo, target: Path, limits: Limits, index: int,
                  running_total: int) -> tuple[int, str]:
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0)
    try:
        fd = os.open(target, flags, 0o600)
    except OSError:
        raise ArchiveRefused("write_refused", index)
    digest, written = hashlib.sha256(), 0
    ratio_cap = limits.max_ratio * max(info.compress_size, 1)
    with os.fdopen(fd, "wb") as out:
        try:
            with archive.open(info) as handle:
                while True:
                    chunk = handle.read(CHUNK)
                    if not chunk:
                        break
                    written += len(chunk)
                    if written > limits.max_member_bytes:
                        raise ArchiveRefused("member_too_large", index)
                    if running_total + written > limits.max_uncompressed_bytes:
                        raise ArchiveRefused("archive_too_large_uncompressed", index)
                    if written > ratio_cap:
                        raise ArchiveRefused("member_ratio_refused", index)
                    digest.update(chunk)
                    out.write(chunk)
        except ArchiveRefused:
            raise
        except (zipfile.BadZipFile, zipfile.LargeZipFile, RuntimeError, OSError, EOFError, NotImplementedError,
                ValueError, zlib.error):
            raise ArchiveRefused("archive_invalid", index)
    if written != info.file_size:
        raise ArchiveRefused("member_size_mismatch", index)
    return written, digest.hexdigest()


def extract_to_quarantine(data: bytes, quarantine_root: str | os.PathLike, limits: Limits | None = None) -> dict:
    """Extract `data` into a new directory under `quarantine_root`. Returns the report; raises `ArchiveRefused`."""
    limits = limits or Limits()
    if not isinstance(data, (bytes, bytearray)):
        raise ArchiveRefused("archive_invalid")
    if len(data) > limits.max_compressed_bytes:
        raise ArchiveRefused("archive_too_large")
    root = Path(quarantine_root)
    try:
        root_mode = os.lstat(root).st_mode
    except OSError:
        raise ArchiveRefused("quarantine_root_invalid")
    if not stat.S_ISDIR(root_mode):
        raise ArchiveRefused("quarantine_root_invalid")
    try:
        archive = zipfile.ZipFile(io.BytesIO(bytes(data)))
        infos = archive.infolist()
    except (zipfile.BadZipFile, zipfile.LargeZipFile, ValueError, OSError, EOFError, NotImplementedError):
        raise ArchiveRefused("archive_invalid")
    plan = _validate(infos, limits)

    quarantine = Path(tempfile.mkdtemp(prefix="extract-", dir=root))
    try:
        os.chmod(quarantine, 0o700)
        files, total = [], 0
        for index, (info, parts, kind) in enumerate(plan):
            if kind == "dir":
                _make_dirs(quarantine, parts, index)
                continue
            parent = _make_dirs(quarantine, parts[:-1], index)
            written, sha = _write_member(archive, info, parent / parts[-1], limits, index, total)
            total += written
            files.append({"name": "/".join(parts), "bytes": written, "sha256": sha})
    except BaseException:
        shutil.rmtree(quarantine, ignore_errors=True)
        raise
    finally:
        archive.close()
    files.sort(key=lambda entry: entry["name"])
    return {
        "contract": CONTRACT,
        "status": "extracted",
        "archive_sha256": hashlib.sha256(data).hexdigest(),
        "archive_bytes": len(data),
        "quarantine": str(quarantine),
        "uncompressed_bytes": total,
        "files": files,
    }


def remove_quarantine(report: dict, quarantine_root: str | os.PathLike) -> None:
    """Delete an extraction, but only if it is a direct child of `quarantine_root` (never a path from elsewhere)."""
    root = Path(quarantine_root).resolve()
    target = Path(report["quarantine"])
    if target.parent.resolve() != root or target.is_symlink() or not target.name.startswith("extract-"):
        raise ArchiveRefused("quarantine_root_invalid")
    shutil.rmtree(target)
