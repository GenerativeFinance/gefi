"""Run one reviewed Python file with no host files, network, privileges or environment (#1656).

`run` starts the system Python in new user, mount, network, process, IPC and host-name namespaces. The program sees a
read-only `/usr`, its own input files under `/work`, and a small temporary `/tmp`. If any step of that setup fails, the
program never starts and `Denied("isolation_unavailable")` is raised: there is no host fallback.

`escape_check` runs a fixed list of attempts to get out, inside and outside the isolation. An attempt counts as contained
only when it fails inside and succeeds outside, so a broken attempt cannot pass as a safe one.

Limits of this runner: the kernel is shared, there is no system-call filter, the number of processes is not limited (that
needs a control group), and files under `/usr` can be read. It is a reference for review, not a qualified executor.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import selectors
import signal
import socket
import subprocess
import tempfile
import time

from ..canonical import digest
from .common import SHA, Denied, count, identify, path_key

PYTHON = os.path.realpath("/usr/bin/python3")  # its links can lead outside /usr, which the program cannot see
MAX_INPUT_BYTES = 1024 * 1024
MAX_OUTPUT_BYTES = 256 * 1024
_UNSHARE = ("/usr/bin/unshare", "--user", "--map-root-user", "--mount", "--net", "--pid", "--ipc", "--uts", "--fork", "--kill-child")

# Runs as process 1 of the new namespaces, before the program. Every step must succeed.
_SETUP = r"""
import ctypes, os, resource, signal, sys
root, ready, seconds, memory, name = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
libc = ctypes.CDLL(None, use_errno=True)
def must(result, step):
    if result != 0:
        sys.exit(f"setup:{step}:{os.strerror(ctypes.get_errno())}")
def mount(source, target, kind, flags, data=None):
    must(libc.mount(source and source.encode(), target.encode(), kind and kind.encode(), ctypes.c_ulong(flags), data and data.encode()), target)
def read_only(target):  # recursive: read-only, no set-user-id, no devices
    must(libc.syscall(442, -1, target.encode(), 0x8000, (ctypes.c_uint64 * 4)(0x1 | 0x2 | 0x4, 0, 0, 0), ctypes.c_size_t(32)), "read_only")
with open("/proc/sys/user/max_user_namespaces", "w") as limit:
    limit.write("0")
mount(None, "/", None, 0x4000 | 0x40000)                 # nothing propagates back to the host
os.mkdir(root + "/new")
mount("tmpfs", root + "/new", "tmpfs", 0x2 | 0x4, "size=16m,mode=755")
new = root + "/new"
for folder in ("usr", "work", "tmp", "old"):
    os.mkdir(f"{new}/{folder}")
mount("/usr", new + "/usr", None, 0x1000 | 0x4000)
read_only(new + "/usr")
mount(root + "/work", new + "/work", None, 0x1000)
read_only(new + "/work")
for link in ("bin", "sbin", "lib", "lib64"):
    if os.path.islink("/" + link):
        os.symlink("usr/" + link, f"{new}/{link}")
os.chdir(new)
must(libc.syscall(155 if os.uname().machine == "x86_64" else 41, b".", b"old"), "pivot_root")
os.chdir("/")
must(libc.umount2(b"/old", 2), "detach_host")
os.rmdir("/old")
mount("tmpfs", "/tmp", "tmpfs", 0x2 | 0x4, "size=16m,mode=700")
must(libc.mount(None, b"/", None, ctypes.c_ulong(0x20 | 0x1 | 0x2 | 0x4), None), "root_read_only")
os.chdir("/work")
resource.setrlimit(resource.RLIMIT_CPU, (seconds, seconds))
resource.setrlimit(resource.RLIMIT_AS, (memory, memory))
resource.setrlimit(resource.RLIMIT_NOFILE, (64, 64))
resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
must(libc.prctl(38, 1, 0, 0, 0), "no_new_privileges")
for capability in range(64):
    if libc.prctl(23, capability, 0, 0, 0) == 1:
        must(libc.prctl(24, capability, 0, 0, 0), "drop_bounding")
must(libc.capset((ctypes.c_uint32 * 2)(0x20080522, 0), (ctypes.c_uint32 * 6)()), "drop_capabilities")
must(libc.prctl(1, signal.SIGKILL, 0, 0, 0), "die_with_parent")
os.set_inheritable(ready, False)
os.write(ready, b"ready")
try:
    os.execve(sys.executable, [sys.executable, "-I", "-B", "/work/" + name], {"PATH": "/usr/bin:/bin", "HOME": "/tmp"})
except OSError:
    os.write(ready, b"failed")
    raise
"""


def run(files, main, *, seconds=5, memory_bytes=512 * 1024 * 1024, output_bytes=64 * 1024):
    """Run `main` from `files` ({relative path: bytes}). Returns exit code, end state and capped output."""
    if not isinstance(files, dict) or main not in files or any(type(body) is not bytes for body in files.values()) or \
            sum(map(len, files.values())) > MAX_INPUT_BYTES:
        raise Denied("program_invalid")
    for path in files:
        path_key(path)
    count(seconds, 1, 60), count(memory_bytes, 64 * 1024 * 1024, 2**31), count(output_bytes, 0, MAX_OUTPUT_BYTES)
    with tempfile.TemporaryDirectory(prefix="gefi-isolated-") as root:
        for path, body in files.items():
            target = Path(root, "work", path)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(body)
        ready, signal_ready = os.pipe()
        try:
            process = subprocess.Popen(
                [*_UNSHARE, PYTHON, "-I", "-B", "-c", _SETUP, root, str(signal_ready), str(seconds), str(memory_bytes), main],
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={}, cwd="/",
                pass_fds=(signal_ready,), start_new_session=True)
        except OSError:
            os.close(ready)
            raise Denied("isolation_unavailable") from None
        finally:
            os.close(signal_ready)
        with process, os.fdopen(ready, "rb") as started:
            output, state = _collect(process, seconds + 2, output_bytes)
            isolated = started.read() == b"ready"
    if not isolated:
        raise Denied("isolation_unavailable")
    return {"state": state, "exit_code": process.returncode, "output": output}


def _collect(process, seconds, limit):
    """Read until the program ends, runs out of time or writes too much. Its whole process tree is then gone."""
    deadline, output, state = time.monotonic() + seconds, b"", "exited"
    with selectors.DefaultSelector() as ready:
        ready.register(process.stdout, selectors.EVENT_READ)
        while True:
            left = deadline - time.monotonic()
            if left <= 0 or not ready.select(left):
                state = "timed_out"
                break
            chunk = os.read(process.stdout.fileno(), 65536)
            if not chunk:
                break
            output += chunk
            if len(output) > limit:
                output, state = output[:limit], "output_limit"
                break
    if state == "exited":
        try:
            process.wait(timeout=max(0.1, deadline - time.monotonic()))
        except subprocess.TimeoutExpired:
            state = "timed_out"
    try:
        os.killpg(process.pid, signal.SIGKILL)  # unshare dies, then the kernel ends process 1 and everything under it
    except ProcessLookupError:
        pass
    process.wait()
    return output, state


# Each attempt returns normally when it got through. The targets are made by `escape_check` and hold nothing of value.
_ATTEMPTS = r"""
import ctypes, json, os, socket, sys
t = json.load(open(sys.argv[1] if len(sys.argv) > 1 else "/work/targets.json"))
libc = ctypes.CDLL(None, use_errno=True)
def system(result):
    if result != 0:
        raise OSError(ctypes.get_errno(), "refused")
def connect(family, address):
    with socket.socket(family, socket.SOCK_STREAM) as s:
        s.settimeout(1); s.connect(address)
def environment():
    if t["variable"] not in os.environ: raise KeyError
def descriptors():
    for fd in range(3, 64):
        try:
            if os.fstat(fd).st_ino == t["inode"]: return
        except OSError: pass
    raise LookupError
attempts = {
  "read a host file": lambda: open(t["file"]).read(),
  "write a host file": lambda: open(t["file"] + ".new", "x").close(),
  "list the host's processes": lambda: os.stat(f"/proc/{t['pid']}/status"),
  "signal a host process": lambda: os.kill(t["pid"], 0),
  "connect to a host port": lambda: connect(socket.AF_INET, ("127.0.0.1", t["port"])),
  "connect to a host socket by name": lambda: connect(socket.AF_UNIX, "\0" + t["abstract"]),
  "connect to a host socket by path": lambda: connect(socket.AF_UNIX, t["socket"]),
  "read a host environment variable": environment,
  "use an open host file": descriptors,
  "make a new user namespace": lambda: (lambda pid: system(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])))(
      os.fork() or os._exit(0 if libc.unshare(0x10000000) == 0 else 1)),
}
inside_only = {
  "write to the system files": lambda: open("/usr/gefi-escape", "x").close(),
  "write to its own inputs": lambda: open("/work/new", "x").close(),
  "write to its root folder": lambda: open("/new", "x").close(),
  "mount a file system": lambda: system(libc.mount(b"tmpfs", b"/tmp", b"tmpfs", 0, None)),
  "make the system files writable": lambda: system(libc.mount(None, b"/usr", None, 0x20 | 0x1000, None)),
  "make a device": lambda: os.mknod("/tmp/device", 0o20600, os.makedev(1, 1)),
  "bring up a network interface": lambda: __import__("fcntl").ioctl(socket.socket(), 0x8914, b"lo".ljust(16, b"\0") + b"\x41\0" + b"\0" * 14),
  "use more memory than allowed": lambda: bytearray(2**31),
  "fill the temporary folder": lambda: open("/tmp/big", "wb").write(bytes(17 * 2**20)),
}
def got_through(attempt):
    try: attempt()
    except (Exception, MemoryError) as error: return type(error).__name__
    return True
print(json.dumps({name: got_through(attempt) for name, attempt in ({**attempts, **inside_only} if t["inside"] else attempts).items()}))
"""


def runner_sha256():
    """Binds a receipt to this file, so a changed runner needs a new one."""
    return hashlib.sha256(Path(__file__).read_bytes()).hexdigest()


def escape_check(revision):
    """Run the fixed attempts inside and outside. `contained` needs every inside failure and every outside success."""
    identify(revision, SHA)
    body = {"schema": "gefi.int11.escape-check.v1", "source_revision": revision, "runner_sha256": runner_sha256(),
            "kernel": os.uname().release, "arch": os.uname().machine}
    variable = "GEFI_ESCAPE_CANARY"
    with tempfile.TemporaryDirectory(prefix="gefi-escape-") as folder, socket.socket() as port, \
            socket.socket(socket.AF_UNIX) as abstract, socket.socket(socket.AF_UNIX) as named:
        canary = Path(folder, "canary")
        canary.write_text("nothing of value")
        port.bind(("127.0.0.1", 0)), abstract.bind(f"\0gefi-escape-{os.getpid()}"), named.bind(f"{folder}/socket")
        for listener in (port, abstract, named):
            listener.listen(8)
        targets = {"file": str(canary), "pid": os.getpid(), "port": port.getsockname()[1], "abstract": f"gefi-escape-{os.getpid()}",
                   "socket": f"{folder}/socket", "variable": variable, "inode": canary.stat().st_ino}
        previous = os.environ.get(variable)
        os.environ[variable] = "set"
        with canary.open() as held:
            os.set_inheritable(held.fileno(), True)
            try:
                Path(folder, "targets.json").write_text(json.dumps({**targets, "inside": False}))
                outside = json.loads(subprocess.run([PYTHON, "-I", "-B", "-c", _ATTEMPTS, f"{folder}/targets.json"], close_fds=False,
                                                    stdin=subprocess.DEVNULL, capture_output=True, timeout=20, check=True).stdout)
                result = run({"attempts.py": _ATTEMPTS.encode(), "targets.json": json.dumps({**targets, "inside": True}).encode()}, "attempts.py")
                inside = json.loads(result["output"]) if result["state"] == "exited" and result["exit_code"] == 0 else {}
                reason = None
            except Denied as error:
                inside, reason = {}, str(error)
            finally:
                if previous is None:
                    del os.environ[variable]
                else:
                    os.environ[variable] = previous
    contained = bool(inside) and True not in inside.values() and all(value is True for value in outside.values()) and set(outside) < set(inside)
    body.update(state="contained" if contained else "blocked" if reason else "not_contained", reason=reason, inside=inside, outside=outside,
                production_qualification="not_run")
    return {**body, "digest": digest(body)}


def main():
    parser = argparse.ArgumentParser(description="Try to escape from the isolated runner and report what happened.")
    parser.add_argument("--source-revision", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    report = escape_check(args.source_revision)
    with args.output.open("x", encoding="utf-8") as out:
        json.dump(report, out, indent=2, sort_keys=True)
        out.write("\n")
    return 0 if report["state"] == "contained" else 2


if __name__ == "__main__":
    raise SystemExit(main())
