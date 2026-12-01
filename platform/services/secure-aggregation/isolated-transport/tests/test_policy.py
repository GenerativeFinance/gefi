from pathlib import Path
import subprocess
import base64
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from role import Coordinator,digest,sha
class BoundaryTests(unittest.TestCase):
    def test_required_protected_gate_exits_blocked(self):
        p=subprocess.run([sys.executable,str(Path(__file__).resolve().parents[1]/'pilot.py')],capture_output=True,text=True)
        self.assertEqual(p.returncode,2);self.assertIn('blocked',p.stdout);self.assertNotIn('passed',p.stdout)
    def test_client_context_never_defines_authorized_enrollment(self):
        c=Coordinator({'enrollment':{'public-certificate-fingerprint':'participant-1'},'contextDigest':digest({'round':'frozen'}),'expectedArtifactDigest':sha(bytes(128)),'allowRelease':True})
        msg={'identity':'participant-1','op':'release','contextDigest':digest({'round':'changed'}),'epoch':c.epoch,'releaseId':'public-transport-delivery-v1'}
        self.assertEqual(c.handle('invented-peer',msg)['code'],'unenrolled_or_revoked_peer')
        self.assertEqual(c.handle('public-certificate-fingerprint',msg)['code'],'context_mismatch')
        self.assertFalse(c.artifacts)
    def test_missing_or_malformed_trusted_artifact_binding_fails_before_listen(self):
        for value in [None, "", "a" * 63, "A" * 64, "a" * 64 + "\n", True]:
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "artifact_binding"):
                Coordinator({"expectedArtifactDigest": value})

    def test_three_enrolled_peers_cannot_authorize_a_substituted_artifact(self):
        enrollment = {f"peer-{i}": f"participant-{i}" for i in (1, 2, 3)}
        enrollment.update({f"recipient-peer-{i}": f"recipient-{i}" for i in (1, 2)})
        c = Coordinator({"enrollment": enrollment, "contextDigest": digest({"round": "frozen"}),
                         "expectedArtifactDigest": sha(bytes(128)), "allowRelease": True})
        def message(identity, op, **extra):
            return {"identity": identity, "op": op, "contextDigest": c.config["contextDigest"],
                    "epoch": c.epoch, **extra}
        for i in (1, 2, 3):
            result = c.handle(f"peer-{i}", message(f"participant-{i}", "contribute",
                             artifact=base64.b64encode(bytes([1]) * 128).decode()))
            self.assertEqual(result, {"status": "failed", "code": "unapproved_artifact"})
        self.assertEqual(c.artifacts, {})
        for i in (1, 2):
            self.assertEqual(c.handle(f"recipient-peer-{i}", message(f"recipient-{i}", "ready"))["status"], "passed")
        result = c.handle("recipient-peer-1", message("recipient-1", "release", releaseId="public-transport-delivery-v1"))
        self.assertEqual(result["code"], "insufficient_participants")
        self.assertIsNone(c.release)

    def test_truthy_release_flags_cannot_enable_authorization(self):
        for value in [None, 0, 1, "false", "true"]:
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "boolean_release"):
                Coordinator({"expectedArtifactDigest": sha(bytes(128)), "allowRelease": value})

if __name__=='__main__':unittest.main()
