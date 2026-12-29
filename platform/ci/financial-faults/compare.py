"""Look for an input on which a fault recorded as equivalent changes the answer (#1236).

    python3 platform/ci/financial-faults/compare.py platform/ci/financial-faults/<record>.json [--fault ID] [--inputs 2000]

A record may call a fault equivalent (acceptedEscape). This tries to disprove that. It runs the tests that the record
names, keeps the inputs they give to the model's public one-argument functions, changes those inputs at random with a
fixed seed, and compares the answers of the original file with those of the faulty copy. The copy exists only in memory.

A reported difference disproves equivalence. No difference is not a proof: give the reason in the record as well.
A pair of refusals that name different errors is reported separately, because an input with two errors may be refused
for either of them.
"""
import argparse, collections, contextlib, copy, datetime, importlib, inspect, io, json, os, random, sys, types, unittest
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / "services/quant-engine"
VOLATILE = ("untimeSeconds", "xecutionArtifactSha256")  # measured run times, and digests over them
EDGES = (None, True, 0, 1, -1, "0", "1", "-1", "0.5", "x", [], {}, "2026-01-01", "2028-02-29")


def faulty_copy(module, fault):
    source = Path(module.__file__).read_text()
    if source.count(fault["old"]) != 1:
        raise SystemExit(f"{fault['id']}: old text matches {source.count(fault['old'])} times; record is stale")
    twin = types.ModuleType(module.__name__)
    twin.__dict__.update(__file__=module.__file__, __package__=module.__package__)
    exec(compile(source.replace(fault["old"], fault["new"]), module.__file__, "exec"), twin.__dict__)
    return twin


def entries(module):
    """Public functions of the module that need exactly one argument."""
    def required(function):
        return [p for p in inspect.signature(function).parameters.values() if p.default is p.empty]
    return [name for name, value in vars(module).items() if inspect.isfunction(value) and value.__module__ == module.__name__
            and not name.startswith("_") and len(required(value)) == 1]


def recorded_inputs(module, names, tests):
    """The JSON inputs that the tests give to the named functions, in a fixed order."""
    seen, originals = set(), {name: getattr(module, name) for name in names}

    def recording(name, function):
        def call(*args, **kwargs):
            if len(args) == 1 and not kwargs and isinstance(args[0], dict):
                with contextlib.suppress(TypeError, ValueError):
                    seen.add((name, json.dumps(args[0], sort_keys=True)))
            return function(*args, **kwargs)
        return call
    try:
        for name, function in originals.items():
            setattr(module, name, recording(name, function))
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            unittest.TextTestRunner(stream=io.StringIO()).run(unittest.defaultTestLoader.loadTestsFromNames(tests))
    finally:
        for name, function in originals.items():
            setattr(module, name, function)
    return [(name, json.loads(text)) for name, text in sorted(seen)]


def places(value, at=()):
    if at:
        yield at
    for key in value if isinstance(value, dict) else range(len(value)) if isinstance(value, list) else ():
        yield from places(value[key], (*at, key))


def changed(value, rng):
    if isinstance(value, bool):
        return not value
    if isinstance(value, int):
        return rng.choice([value + 1, value - 1, value * 2, value * 10, value // 2, 0, 1, value + rng.randint(-50, 50)])
    if isinstance(value, float):
        return value * rng.uniform(-1, 3)
    if isinstance(value, list) and value:
        return rng.choice([value[:-1], value[1:], value + value[-1:], value[::-1]])
    if isinstance(value, str):
        try:
            number = float(value)
        except ValueError:
            with contextlib.suppress(ValueError, OverflowError):
                step = datetime.timedelta(days=rng.choice([-366, -31, -1, 1, 2, 28, 30, 31, 365]))
                return (datetime.date.fromisoformat(value[:10]) + step).isoformat() + value[10:]
            return rng.choice(EDGES)
        places_after = len(value.partition(".")[2])
        return rng.choice([f"{number * rng.uniform(0, 2):.{places_after}f}", f"{number * rng.choice([2, 10, .1, 0, -1]):.{places_after}f}",
                           f"{number + rng.choice([-1, 1]) * 10 ** -places_after:.{places_after}f}",
                           f"{number * rng.uniform(.9, 1.1):.{min(places_after + 2, 8) if places_after else 0}f}"])
    return rng.choice(EDGES)


def edited(base, rng):
    out, where = copy.deepcopy(base), list(places(base))
    for _ in range(rng.choice([1, 1, 2, 3, 5]) if where else 0):
        at = rng.choice(where)
        with contextlib.suppress(KeyError, IndexError, TypeError):
            holder = out
            for key in at[:-1]:
                holder = holder[key]
            holder[at[-1]] = changed(holder[at[-1]], rng)
    return out


def stable(value):
    if isinstance(value, dict):
        return {k: stable(v) for k, v in value.items() if not any(part in k for part in VOLATILE)}
    return [stable(v) for v in value] if isinstance(value, (list, tuple)) else value


def answer(function, value):
    try:
        return "result", json.dumps(stable(function(copy.deepcopy(value))), sort_keys=True, default=str)
    except Exception as error:  # noqa: BLE001 - a refusal or a crash is an answer to compare
        return "refusal", f"{type(error).__name__} {getattr(error, 'code', '')} {getattr(error, 'field', '')}"


def compare(record, fault, count):
    module = importlib.import_module("gefi_quant." + fault["file"].removesuffix(".py"))
    twin, names = faulty_copy(module, fault), entries(module)
    tests = sorted({test.split(".")[0] for item in record["faults"] for test in item["expectedFailingTests"]})
    bases = recorded_inputs(module, names, tests)
    rng, tally, found = random.Random(fault["id"]), collections.Counter(), {}
    usable = []
    for i in range(len(bases) + count):
        if i < len(bases):
            name, value = bases[i]
        elif usable:
            name, value = rng.choice(usable)
            value = edited(value, rng)
        else:
            break
        old, new = answer(getattr(module, name), value), answer(getattr(twin, name), value)
        tally[old[0]] += 1
        if old != new:
            kind = "other refusal" if old[0] == new[0] == "refusal" else "answer changed"
            tally[kind] += 1
            found.setdefault(kind, {"function": name, "input": value, "original": old, "faulty": new})
        elif old[0] == "result":
            usable.append((name, value))
    return tally, found


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("record")
    parser.add_argument("--fault")
    parser.add_argument("--inputs", type=int, default=2000)
    args = parser.parse_args(argv)
    path = Path(args.record).resolve()
    os.chdir(QUANT / "tests")
    sys.path[:0] = [str(QUANT), str(QUANT / "tests")]
    record, disproved = json.loads(path.read_text()), 0
    for fault in record["faults"]:
        if fault["id"] != args.fault if args.fault else not fault.get("acceptedEscape"):
            continue
        tally, found = compare(record, fault, args.inputs)
        disproved += "answer changed" in found
        print(f"{path.stem} {fault['id']}: {'NOT EQUIVALENT' if 'answer changed' in found else 'no difference'}; {dict(tally)}")
        for kind, case in found.items():
            print(f"  {kind}: {json.dumps(case)[:3000]}")
    return 1 if disproved else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
