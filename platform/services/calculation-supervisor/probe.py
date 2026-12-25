"""A hostile stand-in for worker.py, used only by check_container.py. The input names what to try."""
import json
import os
import socket
import sys
import time
from pathlib import Path


def attempt(work):
    try:
        return {"ok": True, "value": work()}
    except BaseException as error:
        return {"ok": False, "error": type(error).__name__}


def connect(host, port):
    socket.create_connection((host, port), timeout=2).close()


def fork_many():
    children = 0
    try:
        for _ in range(500):
            if os.fork() == 0:
                time.sleep(30)
                os._exit(0)
            children += 1
    except OSError:
        return children
    return children


def fill(path, size):
    with open(path, "wb") as handle:
        for _ in range(size // 65536):
            handle.write(bytes(65536))


def main():
    request = json.loads(sys.stdin.buffer.read(int(sys.stdin.buffer.readline(32))))
    action = request["action"]
    if action == "sleep":
        time.sleep(600)
    if action == "spin":
        while True:
            pass
    if action == "large_output":
        sys.stdout.buffer.write(b"99999999\n")
        sys.stdout.buffer.flush()
        time.sleep(600)
    if action == "short_output":
        sys.stdout.buffer.write(b"100\nonly part")
        sys.stdout.buffer.flush()
        return 0
    if action == "output_then_fail":
        sys.stdout.buffer.write(b"2\n{}")
        sys.stdout.buffer.flush()
        sys.stdin.buffer.read(1)
        return 3
    if action == "leak_error":
        print("secret value 12345", file=sys.stderr, flush=True)
        return 1
    status = dict(line.split(":\t", 1) for line in Path("/proc/self/status").read_text().splitlines() if ":\t" in line)
    observed = {
        "workspace": sorted(os.listdir("/work")),
        "leaveFile": attempt(lambda: Path("/work/left-behind").write_text("from " + request["name"])),
        "writeRoot": attempt(lambda: Path("/app/changed").write_text("x")),
        "writeTmp": attempt(lambda: Path("/tmp/changed").write_text("x")),
        "becomeRoot": attempt(lambda: os.setuid(0)),
        "internet": attempt(lambda: connect("1.1.1.1", 443)),
        "metadata": attempt(lambda: connect("169.254.169.254", 80)),
        "host": attempt(lambda: connect("172.17.0.1", 22)),
        "resolve": attempt(lambda: socket.gethostbyname("example.com")),
        "engineSocket": attempt(lambda: connect_unix("/var/run/docker.sock")),
        "interfaces": sorted(name for _, name in socket.if_nameindex()),
        "uid": os.getuid(), "capabilities": status["CapEff"].strip(), "noNewPrivileges": status["NoNewPrivs"].strip(),
        "environment": sorted(os.environ), "processes": sum(name.isdigit() for name in os.listdir("/proc")),
        "overfill": attempt(lambda: fill("/work/big", request["fill"])),
    }
    if action == "forks":
        observed["children"] = fork_many()
    output = json.dumps(observed).encode()
    sys.stdout.buffer.write(b"%d\n" % len(output) + output)
    sys.stdout.buffer.flush()
    sys.stdin.buffer.read(1)
    return 0


def connect_unix(path):
    with socket.socket(socket.AF_UNIX) as client:
        client.connect(path)


if __name__ == "__main__":
    raise SystemExit(main())
