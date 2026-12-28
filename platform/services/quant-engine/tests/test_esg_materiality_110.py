"""esg-materiality-1.1.0: one unit conversion has one factor (#1236)."""

import copy
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.esg_materiality import esg_materiality as version_100
from gefi_quant.esg_materiality_110 import esg_materiality
from test_esg_materiality import BASE


def request(*factors):
    """The water measurement is in m3 and its standard unit is the megalitre."""
    c = copy.deepcopy(BASE)
    c["unitConversions"] += [{"from": "m3", "to": "megalitre", "factor": f} for f in factors]
    return c


class ConversionTests(unittest.TestCase):
    def test_a_repeated_conversion_is_refused(self):
        self.assertEqual(version_100(request("0.001", "1000"))["computationStatus"], "computed")
        for factors in (("0.001", "1000"), ("0.001", "0.001")):
            with self.assertRaises(NumericalError) as caught:
                esg_materiality(request(*factors))
            self.assertEqual(caught.exception.code, "DUPLICATE_CONVERSION")

    def test_everything_else_is_version_100(self):
        # The opposite direction is another conversion.
        both = request("0.001")
        both["unitConversions"].append({"from": "megalitre", "to": "m3", "factor": "1000"})
        for c in (BASE, both, {**BASE, "requestedAssurance": "proof_required"}):
            expected = {**version_100(c), "modelVersion": "esg-materiality-1.1.0"}
            self.assertEqual(esg_materiality(c), expected)


if __name__ == "__main__":
    unittest.main()
