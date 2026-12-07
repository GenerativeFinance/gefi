"""Standard-library subprocess entry for the declared GF-M38 producer."""

import json
import sys

from .cash import NumericalError
from .runway import plan_runway


MAX_INPUT_BYTES = 4 * 1024 * 1024


def unique_keys(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError("duplicate JSON key")
        value[key] = item
    return value


def reject_constant(_):
    raise ValueError("nonfinite JSON constant")


def main() -> int:
    raw = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
    if len(raw) > MAX_INPUT_BYTES:
        print("RUNWAY_INPUT_LIMIT", file=sys.stderr)
        return 2
    try:
        config = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_keys, parse_constant=reject_constant)
    except (ValueError, RecursionError):
        print("RUNWAY_INPUT_JSON", file=sys.stderr)
        return 2
    try:
        output = plan_runway(config)
        serialized = json.dumps(output, ensure_ascii=True, allow_nan=False, sort_keys=True, separators=(",", ":"))
    except NumericalError as error:
        # Error fields can contain caller identifiers. Keep stderr to a stable code.
        print(error.code, file=sys.stderr)
        return 2
    except Exception:
        print("RUNWAY_WORKER_FAILED", file=sys.stderr)
        return 1
    print(serialized)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
