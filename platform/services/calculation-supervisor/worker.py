"""The only program in the calculation image (#1521). Runs inside the container, one calculation per container.

It reads `<length>\\n<input JSON>` on standard input and answers `<length>\\n<output JSON>` on standard output, then
waits for standard input to close, so the supervisor can read the container's final counters while it still exists.
It gets no credential, address or tenant name: the bytes on standard input are everything it knows.

Standard error carries one stable code and never a value from the input.
"""
import importlib
import json
import sys
from pathlib import Path

ENTRIES = json.loads(Path(__file__).with_name("entries.json").read_text())["entries"]


def unique_keys(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError("duplicate key")
    return value


def reject_constant(_):
    raise ValueError("nonfinite constant")


def fail(code):
    print(code, file=sys.stderr, flush=True)
    return 2


def main(name):
    entry = ENTRIES.get(name)
    if entry is None:
        return fail("ENTRY_UNKNOWN")
    module = importlib.import_module("gefi_quant." + entry["module"])
    refusal = importlib.import_module("gefi_quant.cash").NumericalError
    size = int(sys.stdin.buffer.readline(32))
    raw = sys.stdin.buffer.read(size)
    try:
        if len(raw) != size:
            return fail("INPUT_INCOMPLETE")
        request = json.loads(raw, object_pairs_hook=unique_keys, parse_constant=reject_constant)
    except (ValueError, RecursionError):
        return fail("INPUT_JSON")
    try:
        result = getattr(module, entry["function"])(request)
        if not isinstance(result, dict) or result.get("modelVersion") != entry["version"]:
            return fail("MODEL_VERSION")
        output = json.dumps(result, allow_nan=False, sort_keys=True, separators=(",", ":")).encode()
    except refusal as error:
        return fail(error.code)
    except MemoryError:
        return fail("MEMORY_EXHAUSTED")
    except Exception:  # A traceback could repeat the input.
        return fail("CALCULATION_FAILED")
    sys.stdout.buffer.write(b"%d\n" % len(output) + output)
    sys.stdout.buffer.flush()
    sys.stdin.buffer.read(1)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1] if len(sys.argv) == 2 else ""))
