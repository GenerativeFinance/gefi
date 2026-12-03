"""Prepare the exact free CPU native profile outside the checkout."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--upstream", type=Path, required=True)
    parser.add_argument("--runtime", type=Path, required=True)
    args = parser.parse_args()
    pin = json.loads((ROOT / "services/zk-prover/fzkml/upstream.lock.json").read_text())
    if pin["repository"] != "https://github.com/FZKML/fzkml" or pin["revision"] != "1a8192fb1552ae4e124ef305841e81f540079d43" or sys.version_info[:3] != (3, 11, 14):
        raise ValueError("unsupported native source/profile")
    args.upstream.mkdir(parents=True, exist_ok=False)
    def run(command, cwd=args.upstream, env=None):
        subprocess.run(command, cwd=cwd, env=env, check=True, timeout=600)
    run(["git", "init"])
    run(["git", "fetch", "--depth", "1", pin["repository"], pin["revision"]])
    run(["git", "checkout", "--detach", "FETCH_HEAD"])
    for path, expected in pin["sha256"].items():
        if hashlib.sha256((args.upstream / path).read_bytes()).hexdigest() != expected:
            raise ValueError("pinned native source mismatch")
    run([sys.executable, "-m", "pip", "install", "--require-hashes", "-r", str(args.upstream / "tools-requirements.txt")])
    env = {**os.environ, "UV_PROJECT_ENVIRONMENT": str(args.runtime)}
    run(["uv", "sync", "--locked", "--python", sys.executable], env=env)


if __name__ == "__main__":
    main()
