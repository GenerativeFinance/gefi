"""Every declared version answers input its own schema accepts with a typed refusal or a schema-valid result (#1240).

For each declaration, the declared example (or the registered study's inputs) is edited at seeded places with boundary
values: ends of the calendar, 64-bit limits, zero, empty and wrong-type values. An edit the input schema refuses is
skipped. The rest must raise NumericalError or return a result the output schema accepts. A new declaration is covered
as soon as its file exists. This finds crashes and contract breaks; it says nothing about whether a number is right.

A declared producer cannot be edited in place, so a defect found here stays in that version. KNOWN pins each one to an
input that shows it, with the model issue. A successor version starts without entries.
"""
from copy import deepcopy
from functools import lru_cache
import importlib
import json
from pathlib import Path
import random
import re
import unittest

from jsonschema import Draft202012Validator, FormatChecker

from gefi_quant.cash import NumericalError

PLATFORM = Path(__file__).resolve().parents[2]
ENGINE = PLATFORM / "services/quant-engine"
DECLARATIONS = ENGINE / "declarations"
EDITS = 25  # schema-valid edits per version
EDGES = (None, True, False, 0, 1, -1, 12, 10**6, "", "0", "1", "-1", "0.5", "-0.5", "1.5", "999999", "9" * 18, "9" * 19,
         str(2**63 - 1), str(-(2**63)), "0001-01-01", "0001-01-02", "9999-12-30", "9999-12-31", "2024-02-29", "1900-01-01",
         "0001-01-01T00:00:00Z", "9999-12-31T23:59:59Z", "x", "A", "USD", "JPY", "0001-01", "9999-12", [], {})
# Not called with one input object, or registered with the inputs of another version.
NOT_RUN = {
    "momentum-pit-availability-1.0.0": "prepare() also takes a cutoff and the engine to call",
    "mbo-1.1.0": "no stored input: its registered cases are mbo-1.0.0 inputs without a vesting schedule",
    "fund-cash-dispersion-1.1.0": "no stored input: its registered cases are 1.0.0 inputs with a numeric seed",
    "securitization-stress-1.1.0": "no stored input",
    "working-capital-schedule-1.0.0": "no stored input",
}
MAX64, YEAR1 = str(2**63 - 1), "0001-01-01T00:00:00Z"
# version: [(issue, kind, place in the input, value)]. kind is an exception name, or "output" for a result outside the schema.
KNOWN = {
    # A year before 1000 is written without its leading zeros.
    "claim-anomaly-1.0.0": [(125, "output", ("images", 0, "captureTimestamp"), YEAR1)],
    "claim-anomaly-1.1.0": [(125, "output", ("images", 0, "captureTimestamp"), YEAR1)],
    "payment-router-1.0.0": [(127, "output", ("payment", "requestTime"), YEAR1)],
    # A quote older than the output schema allows is still reported.
    "carry-trade-1.0.0": [(168, "output", ("quote", "quotedOn"), "0001-01-01")],
    "carry-trade-1.1.0": [(168, "output", ("quote", "quotedOn"), "0001-01-01")],
    "credit-oracle-1.0.0": [(119, "Overflow", ("scorecard", "features", 2, "reference"), "9" * 18)],
    "credit-oracle-missing-1.0.0": [(119, "Overflow", ("scorecard", "features", 2, "reference"), "9" * 18)],
    # A return of -1 (the whole value is lost) has no logarithm.
    "cross-sectional-reversion-1.0.0": [(164, "ValueError", ("panel", 2, "assets", 1, "returnSincePrior"), "-1")],
    # The computed amount has more than 19 digits.
    "project-finance-sensitivity-1.0.0": [(154, "output", ("base", "reserveCashMinor"), MAX64)],
    "re-development-appraisal-1.0.0": [(157, "output", ("development", "phases", 1, "units"), MAX64)],
    "momentum-screener-1.0.0": [(180, "OverflowError", ("asOfDate",), "0001-01-01")],
    "strategy-nonlinear-costs-1.0.0": [
        (187, "output", ("construction", "constraints", "upper", "A"), "1"),
        (187, "output", ("construction", "portfolio", "positions", 0, "priceMinor"), "999999"),
        (187, "OverflowError", ("construction", "portfolio", "positions", 1, "currentShares"), MAX64)],
    # A list or object in place of a name. trade-document-review-1.1.0 (#1977) refuses it.
    "trade-document-review-1.0.0": [
        (126, "TypeError", ("normalization", "ruleSet", "checks", 0, "type"), {}),
        (126, "TypeError", ("normalization", "ruleSet", "checks", 0, "left", "field"), [])],
}


def places(value, at=()):
    if at:
        yield at
    for key in value if isinstance(value, dict) else range(len(value)) if isinstance(value, list) else ():
        yield from places(value[key], (*at, key))


def pattern(at):
    return tuple("*" if isinstance(key, int) else key for key in at)


def edited(base, at, value):
    out = deepcopy(base)
    holder = out
    for key in at[:-1]:
        holder = holder[key]
    holder[at[-1]] = deepcopy(value)
    return out


def inputs_in(value):
    """Every "input" object of a registered study file."""
    if isinstance(value, dict):
        if isinstance(value.get("input"), dict):
            yield value["input"]
        for item in value.values():
            yield from inputs_in(item)
    elif isinstance(value, list):
        for item in value:
            yield from inputs_in(item)


class Version:
    def __init__(self, path):
        self.name = path.stem
        text = path.read_text()
        self.declaration = json.loads(text)
        producer = self.declaration["producer"]
        module, entry = (producer if isinstance(producer, str) else producer["entry"]).rsplit(".", 1)
        self.entry = getattr(importlib.import_module(module), entry)
        self.accepts, self.returns = (Draft202012Validator(self.declaration[key], format_checker=FormatChecker())
                                      for key in ("inputSchema", "outputSchema"))
        self.text = text

    def bases(self):
        """Inputs the schema accepts and the producer computes: its own example first, then its model's other examples."""
        same_model = [name for name, model in models().items() if model == self.declaration.get("experimentId")]
        found = []
        for name in sorted(same_model, key=lambda name: (name != self.name, name)):
            example = DECLARATIONS / f"{name}-example.json"
            if example.exists():
                found.append(json.loads(example.read_text()).get("input"))
        names = [f"tests/reference_studies/{name}-inputs.json" for name in re.findall(r'"referenceStudy": "([\w.-]+)"', self.text)]
        names += re.findall(r"[\w/.-]*inputs\.json", self.text)
        for name in dict.fromkeys(names):
            for path in (PLATFORM / name, ENGINE / name):
                if path.is_file():
                    found += inputs_in(json.loads(path.read_text()))
        return [value for value in found if value is not None and self.accepts.is_valid(value)
                and self.answer(value) == "result"][:4]

    def answer(self, value):
        """ "result", "refusal", "output" for a result outside the schema, or the name of an untyped exception."""
        try:
            result = self.entry(deepcopy(value))
        except NumericalError:
            return "refusal"
        except Exception as error:  # noqa: BLE001 - an untyped exception is the finding
            return type(error).__name__
        return "result" if self.returns.is_valid(json.loads(json.dumps(result))) else "output"


@lru_cache
def models():
    return {path.stem: json.loads(path.read_text()).get("experimentId") for path in versions()}


def versions():
    return [path for path in sorted(DECLARATIONS.glob("*.json")) if not path.stem.endswith("-example")]


class DeclaredVersionsTests(unittest.TestCase):
    def test_every_declared_version_refuses_or_conforms(self):
        names = {path.stem for path in versions()}
        self.assertEqual(set(NOT_RUN) - names, set())
        for path in versions():
            if path.stem in NOT_RUN:
                continue
            with self.subTest(version=path.stem):
                version = Version(path)
                bases = version.bases()
                self.assertTrue(bases, "add declarations/<version>-example.json, or list the version in NOT_RUN with the reason")
                known = {(kind, pattern(at)) for _, kind, at, _ in KNOWN.get(path.stem, ())}
                rng = random.Random(path.stem)
                pool = [(base, at, value) for base in bases for at in places(base) for value in EDGES]
                left = EDITS
                for base, at, value in rng.sample(pool, len(pool)):
                    edit = edited(base, at, value)
                    if not version.accepts.is_valid(edit):
                        continue
                    answer = version.answer(edit)
                    if answer not in ("result", "refusal") and (answer, pattern(at)) not in known:
                        self.fail(f"{answer} for {'.'.join(map(str, at))} = {value!r}")
                    left -= 1
                    if not left:
                        break

    def test_each_known_defect_still_shows(self):
        for name, defects in KNOWN.items():
            version = Version(DECLARATIONS / f"{name}.json")
            base = version.bases()[0]
            for issue, kind, at, value in defects:
                with self.subTest(version=name, issue=issue, at=at):
                    edit = edited(base, at, value)
                    self.assertTrue(version.accepts.is_valid(edit))
                    self.assertEqual(version.answer(edit), kind)


if __name__ == "__main__":
    unittest.main()
