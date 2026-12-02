"""Build a pinned native wheel using installed, exact upstream tools."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
PIN = json.loads((HERE / "upstream.lock.json").read_text())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def checked_source(source):
    revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=source, text=True).strip()
    if revision != PIN["revision"]:
        raise ValueError("upstream source revision mismatch")
    if subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], cwd=source):
        raise ValueError("upstream tracked source must be clean")
    for name, digest in PIN["sha256"].items():
        if sha(source / name) != digest:
            raise ValueError("pinned upstream file digest mismatch: " + name)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    args = p.parse_args()
    source, output = args.source.resolve(), args.output.resolve()
    checked_source(source)
    if sys.version_info[:3] != (3, 11, 14):
        raise ValueError("supported build profile requires Python 3.11.14")
    tools = {}
    for command, expected in [(["rustc", "--version"], "rustc 1.85.1"),
                              (["maturin", "--version"], "maturin 1.8.3")]:
        actual = subprocess.check_output(command, text=True).strip()
        if not actual.startswith(expected):
            raise ValueError("unsupported build tool: " + actual)
        tools[command[0]] = actual
    output.mkdir(parents=True, exist_ok=True)
    if list(output.glob("*.whl")):
        raise ValueError("wheel output must be empty; retain previous builds separately")
    subprocess.run(["maturin", "build", "--release", "--locked", "--out", str(output),
                    "-i", sys.executable], cwd=source / "bindings", check=True, timeout=1800)
    wheels = list(output.glob("fzkml_native-*.whl"))
    if len(wheels) != 1:
        raise ValueError("expected exactly one native wheel")
    subprocess.run([sys.executable, str(source / "scripts/check_wheel.py"), str(wheels[0])],
                   cwd=source, check=True, timeout=60)
    checked_source(source)
    receipt = {"source": PIN, "tools": tools, "python": sys.version,
               "wheel": wheels[0].name, "wheelSha256": sha(wheels[0]),
               "noticeCheck": "passed", "profile": "local CPU build; not production setup"}
    (output / "build-provenance.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"wheel": str(wheels[0]), "sha256": receipt["wheelSha256"]}))


if __name__ == "__main__":
    main()
