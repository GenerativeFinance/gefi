"""JSON/stdout adapter solely for local TS/Python numerical conformance tests."""
import json
import sys
from gefi_quant.cash import project_cash

print(json.dumps({"pythonVersion": sys.version, "results": [project_cash(item) for item in json.load(sys.stdin)]}))
