from pathlib import Path
import subprocess
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from role import Coordinator,digest,sha
class BoundaryTests(unittest.TestCase):
    def test_required_protected_gate_exits_blocked(self):
        p=subprocess.run([sys.executable,str(Path(__file__).resolve().parents[1]/'pilot.py')],capture_output=True,text=True)
        self.assertEqual(p.returncode,2);self.assertIn('blocked',p.stdout);self.assertNotIn('passed',p.stdout)
    def test_client_context_never_defines_authorized_enrollment(self):
        c=Coordinator({'enrollment':{'public-certificate-fingerprint':'participant-1'},'contextDigest':digest({'round':'frozen'}),'allowRelease':True})
        msg={'identity':'participant-1','op':'release','contextDigest':digest({'round':'changed'}),'epoch':c.epoch,'releaseId':'public-transport-delivery-v1'}
        self.assertEqual(c.handle('invented-peer',msg)['code'],'unenrolled_or_revoked_peer')
        self.assertEqual(c.handle('public-certificate-fingerprint',msg)['code'],'context_mismatch')
        self.assertFalse(c.artifacts)
if __name__=='__main__':unittest.main()
