import json
import sys
from gefi_quant.runway import plan_runway
print(json.dumps({"pythonVersion": sys.version, "results": [plan_runway(item) for item in json.load(sys.stdin)]}))
