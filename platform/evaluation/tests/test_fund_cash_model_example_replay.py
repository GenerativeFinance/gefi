"""fund-cash-model-1.0.0: the retained declaration example is re-executed through the declared entry point (#1240 step 4).

Before this test only a Node check named the example, so nothing noticed if the producer stopped reproducing it.
"""
import copy
import json
import sys
import unittest
from pathlib import Path

PLATFORM = Path(__file__).resolve().parents[2]
QUANT = PLATFORM / 'services/quant-engine'
sys.path.insert(0, str(QUANT))
from gefi_quant.fund_cash_model import fund_cash_model  # noqa: E402


class FundCashModelExampleReplay(unittest.TestCase):
    def test_retained_example_reproduces_exactly(self):
        declaration = json.loads((QUANT / 'declarations/fund-cash-model-1.0.0.json').read_text())
        example = json.loads((QUANT / 'declarations/fund-cash-model-1.0.0-example.json').read_text())
        self.assertEqual(declaration['producer']['entry'], f'{fund_cash_model.__module__}.{fund_cash_model.__name__}')
        supplied = copy.deepcopy(example['input'])
        self.assertEqual(json.loads(json.dumps(fund_cash_model(supplied))), example['output'])
        self.assertEqual(supplied, example['input'], 'the producer must not change its input')


if __name__ == '__main__':
    unittest.main()
