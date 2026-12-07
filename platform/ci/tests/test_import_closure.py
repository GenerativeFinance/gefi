"""Local import closure used to check model-version declarations (ci/import_closure.py)."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from import_closure import closure  # noqa: E402

SCRIPT = Path(__file__).resolve().parents[1] / 'import_closure.py'


def tree(files):
    root = Path(tempfile.mkdtemp())
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text)
    return root


class ImportClosureTest(unittest.TestCase):
    def test_follows_relative_absolute_submodule_and_package_imports(self):
        root = tree({
            'pkg/__init__.py': '"""package"""\n',
            'pkg/model.py': 'from fractions import Fraction\nfrom .cash import x\nimport pkg.debt\nfrom pkg import util\n'
                            'def late():\n    from .lazy import y\n',
            'pkg/cash.py': 'from .table import t\n',
            'pkg/table.py': 'import json\n',
            'pkg/debt.py': '',
            'pkg/util.py': '',
            'pkg/lazy.py': '',
            'pkg/unused.py': '',
            'pkg/sub/__init__.py': '',
            'pkg/sub/deep.py': 'from ..cash import x\n',
        })
        self.assertEqual(closure(root, root / 'pkg/model.py'),
                         ['pkg/__init__.py', 'pkg/cash.py', 'pkg/debt.py', 'pkg/lazy.py', 'pkg/table.py', 'pkg/util.py'])
        # A module in a subpackage runs both package __init__ files; `..` resolves to the parent package.
        self.assertEqual(closure(root, root / 'pkg/sub/deep.py'),
                         ['pkg/__init__.py', 'pkg/cash.py', 'pkg/sub/__init__.py', 'pkg/table.py'])

    def test_cycles_terminate_and_exclude_the_file_itself(self):
        root = tree({'pkg/__init__.py': '', 'pkg/a.py': 'from . import b\n', 'pkg/b.py': 'from . import a\n'})
        self.assertEqual(closure(root, root / 'pkg/a.py'), ['pkg/__init__.py', 'pkg/b.py'])

    def test_cli_rejects_files_outside_the_root(self):
        root = tree({'pkg/__init__.py': '', 'pkg/a.py': ''})
        ok = subprocess.run([sys.executable, str(SCRIPT), str(root), 'pkg/a.py'], capture_output=True, text=True)
        self.assertEqual(ok.returncode, 0)
        self.assertEqual(json.loads(ok.stdout), {'pkg/a.py': ['pkg/__init__.py']})
        for name in ['../a.py', 'pkg/missing.py', 'pkg/__init__.pyc']:
            bad = subprocess.run([sys.executable, str(SCRIPT), str(root), name], capture_output=True, text=True)
            self.assertEqual(bad.returncode, 1, name)


if __name__ == '__main__':
    unittest.main()
