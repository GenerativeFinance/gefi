import os
from pathlib import Path
import subprocess
import sys
import unittest


class ReferenceStudyGuardTests(unittest.TestCase):
    def test_optimized_python_cannot_suppress_independent_reference_checks(self):
        root=Path(__file__).parents[1]
        env={**os.environ,'PYTHONPATH':str(root)+os.pathsep+str(root/'tests'),'PYTHONDONTWRITEBYTECODE':'1'}
        result=subprocess.run([sys.executable,'-O','-c','from reference_study import execute; execute({})'],env=env,capture_output=True,text=True,timeout=10)
        self.assertNotEqual(result.returncode,0)
        self.assertIn('reference studies require Python assertions',result.stderr)
