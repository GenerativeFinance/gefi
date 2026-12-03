from copy import deepcopy
import hashlib
import json
from pathlib import Path
import unittest

from gefi_quant.cash import NumericalError
from gefi_quant.cash_artifact import cash_flow_artifact

ROOT=Path(__file__).parents[1]


def fixtures():return json.loads((ROOT/"tests/cash-artifact-producer-fixtures.json").read_text())


class CashArtifactProducerTests(unittest.TestCase):
    def test_complete_producer_fixtures_and_typed_cash_states(self):
        for case in fixtures()["cases"]:
            supplied=deepcopy(case["producerInput"])
            result=cash_flow_artifact(supplied)
            self.assertEqual(supplied,case["producerInput"])
            self.assertEqual(result,case["artifact"])
            self.assertEqual(result["result"]["reconciliationResidualMinor"],"0")
            self.assertIn(result["result"]["staticRunway"]["status"],("finite","unbounded"))
            for period in result["result"]["periods"]:
                self.assertEqual(int(period["openingMinor"])+int(period["inflowsMinor"])-int(period["outflowsMinor"]),int(period["closingMinor"]))
                self.assertTrue(all(isinstance(period[k],str) for k in ("openingMinor","inflowsMinor","outflowsMinor","closingMinor")))

    def test_recorded_owner_validation_and_actual_fixture_digests(self):
        path=ROOT/"tests/cash-artifact-producer-fixtures.json"
        r=json.loads((ROOT/"tests/cash-artifact-producer-observed.json").read_text())
        self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(),r["fixtureArtifactSha256"])
        self.assertEqual(hashlib.sha256((ROOT/"gefi_quant/cash.py").read_bytes()).hexdigest(),r["engineSha256"])
        self.assertEqual(hashlib.sha256((ROOT/"gefi_quant/cash_artifact.py").read_bytes()).hexdigest(),r["producerSha256"])
        self.assertEqual(r["ownerContractRevision"],"7ed6f2bd44525042620777f2cd51a4810c85088c")
        self.assertEqual(r["processExitCode"],0)
        self.assertFalse(r["stdout"]["realRunAdmitted"])
        self.assertFalse(r["stdout"]["realReceiptCreated"])
        self.assertEqual(sum(x["negativeBindingsRejected"] for x in r["stdout"]["cases"]),150)
        # Typed cash inputs contain only ASCII field names/values and bounded
        # integer rate/horizon fields. Verify the domain's exact input digest
        # against the actual owner TS observations, not a made-up hash field.
        for case,receipt in zip(fixtures()["cases"],r["stdout"]["cases"]):
            canonical=json.dumps(case["producerInput"]["input"],sort_keys=True,separators=(",",":"),ensure_ascii=False)
            self.assertEqual(hashlib.sha256(("gefi/domain/v1/cash-input-v1\0"+canonical).encode()).hexdigest(),receipt["inputDigest"])

    def test_binding_identity_is_required_and_proof_claims_are_rejected(self):
        for key,value in (("manifestId",None),("engineDigest","X"*64),("sourceRevision","a"*39),("runId",""),("attemptId",0),("environmentDigest","01")):
            c=deepcopy(fixtures()["cases"][0]["producerInput"]);c["bindings"][key]=value
            with self.assertRaises(NumericalError):cash_flow_artifact(c)
        c=deepcopy(fixtures()["cases"][0]["producerInput"]);c["bindings"]["proof"]={"status":"passed"}
        with self.assertRaises(NumericalError):cash_flow_artifact(c)
        c=deepcopy(fixtures()["cases"][0]["producerInput"]);c["bindings"]["scope"]["tenantId"]="tenant\n"
        with self.assertRaises(NumericalError):cash_flow_artifact(c)

    def test_missing_zero_negative_and_noncanonical_money_do_not_get_defaults(self):
        for mode in ("missing","null","nonfinite","negative","noncanonical"):
            c=deepcopy(fixtures()["cases"][0]["producerInput"])
            if mode=="missing":del c["input"]["growthPpm"]
            if mode=="null":c["input"]["monthlyReceiptsMinor"]=None
            if mode=="nonfinite":c["input"]["openingCashMinor"]="Infinity"
            if mode=="negative":c["input"]["openingCashMinor"]="-1"
            if mode=="noncanonical":c["input"]["openingCashMinor"]="01"
            before=deepcopy(c)
            with self.assertRaises(NumericalError):cash_flow_artifact(c)
            self.assertEqual(c,before)
        c=deepcopy(fixtures()["cases"][0]["producerInput"])
        c["input"].update(openingCashMinor="0",monthlyReceiptsMinor="0",monthlyPaymentsMinor="0")
        r=cash_flow_artifact(c)
        self.assertEqual(r["result"]["staticRunway"]["status"],"unbounded")
        self.assertEqual(r["result"]["periods"][0]["closingMinor"],"0")

    def test_output_does_not_alias_caller_bindings_or_input(self):
        c=deepcopy(fixtures()["cases"][0]["producerInput"]);before=deepcopy(c)
        r=cash_flow_artifact(c)
        r["scope"]["tenantId"]="changed-output"
        r["input"]["monthlyPaymentsMinor"]="0"
        self.assertEqual(c,before)


if __name__=="__main__":unittest.main()
