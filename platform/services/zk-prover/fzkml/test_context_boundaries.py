"""Real public-relation mutations; unsupported application context stays blocked."""
import copy
from dataclasses import replace
import unittest
from unittest.mock import patch
from jsonschema import ValidationError
from test_adapter import Adapter, CONFIG, GOLDEN, reference_output
from gefi_contracts import canonical_statement_digest

class ContextBoundaryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.adapter=Adapter(CONFIG)
        cls.statement=copy.deepcopy(GOLDEN["statement"])
        cls.artifact=cls.adapter.prove(cls.statement)

    def test_native_relation_version_substitution(self):
        for relation in ["deterministic_stub","private-transition-v1","other"]:
            altered=replace(self.artifact,result=replace(self.artifact.result,contract_version=relation))
            self.assertFalse(self.adapter.verify(self.statement,altered))

    def test_independently_expected_parent_weight(self):
        expected=copy.deepcopy(self.statement)
        expected["weight"]="7"
        expected["output"]=str(reference_output(expected))
        substituted=replace(self.artifact,statement_hash=canonical_statement_digest(expected))
        self.assertFalse(self.adapter.verify(expected,substituted))

    def test_ordered_clients_and_weights_are_bound(self):
        for mutation in ["reorder","count","input"]:
            expected=copy.deepcopy(self.statement)
            if mutation == "reorder":
                expected["clients"][0],expected["clients"][1]=expected["clients"][1],expected["clients"][0]
            elif mutation == "count":
                expected["clients"][1]["count"]=3
            else:
                expected["clients"][0]["x"]="15"
            expected["output"]=str(reference_output(expected))
            substituted=replace(self.artifact,statement_hash=canonical_statement_digest(expected))
            self.assertFalse(self.adapter.verify(expected,substituted),mutation)

    def test_unsupported_application_context_rejected_before_setup(self):
        # This public relation cannot establish tenant/round/policy authorization.
        # Reject unsupported fields rather than silently omit them from the statement.
        for field in ["tenantId","roundId","rosterRoot","policy","parentState"]:
            adapter=Adapter(CONFIG)
            with self.assertRaises((ValidationError,ValueError)):
                adapter.prove({**self.statement,field:"caller-controlled"})
            self.assertIsNone(adapter._session)

    def test_oversized_proofs_rejected_before_native_work(self):
        # Mock only a forbidden expensive call, never a successful proof result.
        with patch.object(self.adapter._session,"verify",side_effect=AssertionError("unexpected native work")):
            for size in [129,4096,1000000]:
                altered=replace(self.artifact,result=replace(self.artifact.result,proof=b"x"*size))
                self.assertFalse(self.adapter.verify(self.statement,altered))

if __name__ == "__main__":
    unittest.main()
