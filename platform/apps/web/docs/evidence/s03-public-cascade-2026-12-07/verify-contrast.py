"""WCAG relative-luminance arithmetic over observed opaque browser colors."""
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parent


def luminance(color):
    match = re.fullmatch(r"rgb\((\d+), (\d+), (\d+)\)", color)
    assert match, color
    channels = [int(v) / 255 for v in match.groups()]
    linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in channels]
    return sum(v * weight for v, weight in zip(linear, [0.2126, 0.7152, 0.0722]))


def contrast(item):
    light, dark = sorted([luminance(item["color"]), luminance(item["background"])], reverse=True)
    return (light + 0.05) / (dark + 0.05)


before = json.loads((root / "before.json").read_text())
baseline = [{"text": item["text"], "ratio": contrast(item)} for item in before["labels"] + before["hints"] + before["buttons"]]
observed = []
for case in json.loads((root / "current-cascade.json").read_text()):
    for stage in ["success", "invalid", "recovered"]:
        state = case[stage]
        for item in state["labels"] + state["hints"] + state["buttons"]:
            if item.get("disabled"):
                continue
            assert item["opacity"] == "1", item
            ratio = contrast(item)
            assert ratio >= 4.5, (case["width"], stage, item, ratio)
            observed.append({"width": case["width"], "stage": stage, "text": item["text"], "foreground": item["color"], "background": item["background"], "ratio": ratio})
result = {"scope": "observed public labels/help/errors and enabled Calculate/Reset/Download actions; not whole-site WCAG certification", "minimumRequired": 4.5, "before": baseline, "observed": observed, "passingPairs": len(observed), "minimumObserved": min(x["ratio"] for x in observed)}
(root / "contrast-results.json").write_text(json.dumps(result, indent=2) + "\n")
print(f'{len(observed)} observed pairs pass; minimum {result["minimumObserved"]:.3f}:1')
