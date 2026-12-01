"""Canonical CLI refuses implicit simulation and delegates real bounded native work."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from test_adapter import GOLDEN, PLATFORM
from gefi_contracts import validate

CLI = PLATFORM / "services/zk-prover/prove.py"
HERE = Path(__file__).resolve().parent

class ProverCliTests(unittest.TestCase):
    def run_cli(self, *args):
        return subprocess.run([sys.executable, str(CLI), *map(str,args)],
                              capture_output=True, text=True, timeout=30)

    def legacy_args(self, kind, output):
        if kind == "client-update":
            return [kind,"--model-hash","a"*64,"--update-commitment","b"*64,"--out",str(output)]
        return [kind,"--model-hash","a"*64,"--round-id","public-fixture", "--aggregate-commitment","b"*64,
                "--cohort-size","3","--out",str(output)]

    def test_capability_query_needs_no_native_setup(self):
        result=self.run_cli("capabilities")
        self.assertEqual(result.returncode,0,result.stderr)
        capability=json.loads(result.stdout)
        self.assertEqual(capability["relation"],"fzknum-1.0.0")
        self.assertEqual(capability["status"],"research_candidate")
        self.assertEqual(capability["encoding"]["proofBytes"],128)

    def test_default_legacy_commands_do_not_write_stubs(self):
        with tempfile.TemporaryDirectory() as temporary:
            for kind in ["client-update","aggregate"]:
                output=Path(temporary)/kind
                result=self.run_cli(*self.legacy_args(kind,output))
                self.assertNotEqual(result.returncode,0)
                self.assertIn("genuine_client_or_aggregation_proof_unavailable",result.stderr)
                self.assertEqual(result.stdout,"")
                self.assertFalse(output.exists())

    def test_explicit_simulation_remains_exact_v1_stub_contract(self):
        with tempfile.TemporaryDirectory() as temporary:
            for kind in ["client-update","aggregate"]:
                output=Path(temporary)/kind
                result=self.run_cli(*self.legacy_args(kind,output),"--simulation")
                self.assertEqual(result.returncode,0,result.stderr)
                artifact=validate("ProofManifest",json.loads(result.stdout))
                self.assertEqual(artifact["prover"],"deterministic_stub")
                self.assertNotIn("verified",artifact)
                path=next(output.glob("*.proof.json"))
                self.assertEqual(json.loads(path.read_text()),artifact)

    def test_invalid_simulation_parameters_rejected_before_artifacts(self):
        spec=importlib.util.spec_from_file_location("prover_cli_under_test",CLI)
        prover=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(prover)
        with tempfile.TemporaryDirectory() as temporary:
            output=Path(temporary)/"must-not-exist"
            for clip in [float("nan"),float("inf"),0,-1,1e10,10**1000,True,"1"]:
                with self.assertRaises(ValueError):
                    prover.prove_client_update("a"*64,"b"*64,clip,output)
                self.assertFalse(output.exists())
            for count in [0,-1,65,True,3.0]:
                with self.assertRaises(ValueError):
                    prover.prove_aggregation("public-fixture","b"*64,count,output,"a"*64)
                self.assertFalse(output.exists())
            for round_id in ["", "a"*129,"line\nbreak",None]:
                with self.assertRaises(ValueError):
                    prover.prove_aggregation(round_id,"b"*64,3,output,"a"*64)
                self.assertFalse(output.exists())
            with self.assertRaises(ValueError):
                prover.prove_client_update("invalid-hash","b"*64,1,output)
            self.assertFalse(output.exists())

    def test_unsupported_genuine_capabilities_do_not_fall_back(self):
        with tempfile.TemporaryDirectory() as temporary:
            for option,value in [("--relation","full_financial_model"),("--features",2),("--clients",4),
                                 ("--scale",32),("--optimizer","adam"),("--steps",2)]:
                output=Path(temporary)/option.lstrip("-")
                result=self.run_cli("fzknum-fixture","--out",output,option,value)
                self.assertNotEqual(result.returncode,0)
                self.assertEqual(result.stdout,"")
                self.assertIn("unsupported relation",result.stderr)
                self.assertFalse(output.exists())

    def test_canonical_command_executes_genuine_proof_and_tampering_cases(self):
        with tempfile.TemporaryDirectory() as temporary:
            output=Path(temporary)/"genuine"
            result=self.run_cli("fzknum-fixture","--out",output)
            self.assertEqual(result.returncode,0,result.stderr)
            summary=json.loads(result.stdout)
            self.assertEqual(summary["output"],"9")
            self.assertTrue(all(summary["outcomes"].values()))
            self.assertEqual(len((output/"proof.bin").read_bytes()),128)
            self.assertEqual((output/"statement.bin").read_bytes().hex(),GOLDEN["bytesHex"])
            self.assertEqual(validate("Evidence",json.loads((output/"evidence.json").read_text()))["status"],"passed")
            # There is deliberately no misleading ezkl/stub ProofManifest.
            self.assertFalse(list(output.glob("*.proof.json")))
            original=(output/"proof.bin").read_bytes()
            retry=self.run_cli("fzknum-fixture","--out",output)
            self.assertNotEqual(retry.returncode,0)
            self.assertIn("research_output_directory_must_be_new",retry.stderr)
            self.assertEqual((output/"proof.bin").read_bytes(),original)

    def test_optimized_python_cannot_skip_failed_verification(self):
        with tempfile.TemporaryDirectory() as temporary:
            output=Path(temporary)/"must-not-exist"
            # Inject only a verifier failure, never a mocked successful proof.
            # The native prover is still real; -O must not erase this acceptance check.
            code=("import sys;from pathlib import Path;"
                  "sys.path.insert(0,sys.argv[1]);import run_fixture;"
                  "run_fixture.Adapter.verify=lambda *args:False;"
                  "run_fixture.worker(Path(sys.argv[2]))")
            result=subprocess.run([sys.executable,"-O","-c",code,str(HERE),str(output)],
                                  capture_output=True,text=True,timeout=30)
            self.assertNotEqual(result.returncode,0)
            self.assertIn("genuine proof rejected",result.stderr)
            self.assertFalse(output.exists())

if __name__ == "__main__":
    unittest.main()
