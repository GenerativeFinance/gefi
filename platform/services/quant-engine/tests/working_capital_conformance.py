import json
import sys
from gefi_quant.working_capital import working_capital_period, schedule_collections

inputs = json.load(sys.stdin)
print(
    json.dumps(
        {
            "pythonVersion": sys.version,
            "periods": [working_capital_period(c) for c in inputs["periods"]],
            "collections": [schedule_collections(c) for c in inputs["collections"]],
        }
    )
)
