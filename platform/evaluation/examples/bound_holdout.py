"""Reference-only frozen scoring and retuned-child lineage; no durable admission or new study."""
from dataclasses import replace
import json
from harness import Protocol, ProtocolLedger, Sample, compare_mse, split

p = Protocol("s02-example", "v1", "2020-01-01T00:00:00Z", "2020-02-01T00:00:00Z",
             "2020-03-01T00:00:00Z", "2020-04-01T00:00:00Z", 0, ("A",),
             "no corporate actions", "no execution costs", "one day", "USD", "training-mean", (1,))
def row(identifier, day, target, feature):
    t = f"2020-{day}T00:00:00Z"
    return Sample(identifier, "A", t, t, f"2020-{day}T12:00:00Z", "frozen", (feature,), target)
rows = [row("fit", "01-15", 1.0, 0.0), row("tune", "02-15", 2.0, 1.0),
        row("test-a", "03-15", 3.0, 2.0), row("test-b", "03-16", 4.0, 3.0)]
ledger = ProtocolLedger()
ledger.register(p, attempts=("frozen-v1",))
consumption = ledger.use_holdout(p, "frozen-v1")
manifest = split(rows, p)
score = compare_mse(p, [3.0,4.0], [2.5,4.0], [1.0,1.0], ["test-a","test-b"],
                    split_manifest=manifest, samples=rows)
assert score["metrics"] == {"mse":0.125,"baseline_mse":6.5}
assert score["population_binding"] == "test_split" and score["unit"] == "USD^2"
child = replace(p, version="v2")
ledger.register(child, parent_version="v1", change_reason="Retuned after observing v1", attempts=("follow-up-v2",))
followup = ledger.use_holdout(child, "follow-up-v2")
assert followup["holdout_previously_used_by"] == [{"version":"v1","attempt_id":"frozen-v1"}]
print(json.dumps({"scope":"synthetic_reference_only", "consumption":consumption,
                  "score":score,"retunedFollowup":followup}, indent=2))
