"""Local import closure of Python source files, found by reading the source (no execution).

    python ci/import_closure.py <root> <file relative to root> [...]

Prints a JSON object: each file -> the sorted other files under <root> that Python would run when importing it, directly
or transitively. Covers `import a.b`, `from a.b import c` (c may itself be a module), relative imports, and the package
`__init__.py` files that Python runs implicitly for any module inside a package. Imports of modules outside <root>
(the standard library, installed packages) are not followed. Imports inside functions count: they may run.

The same rule as `local_imports` in evaluation/gfm_experiments.py, with the root as a parameter, so a model-version
declaration's pinned dependencies can be checked against the producer's actual imports.
"""
from __future__ import annotations

import ast
import json
import sys
from pathlib import Path


def closure(root: Path, path: Path) -> list[str]:
    root, path = root.resolve(), path.resolve()

    def module_files(name):
        parts, files = name.split('.'), []
        for i in range(1, len(parts) + 1):
            base = root.joinpath(*parts[:i])
            if (base / '__init__.py').is_file():
                files.append(base / '__init__.py')
            elif i == len(parts) and base.with_suffix('.py').is_file():
                files.append(base.with_suffix('.py'))
            else:
                break
        return files

    def package_of(file):
        return list(file.relative_to(root).parent.parts)

    seen, pending = set(), [path]
    pending += [f.resolve() for f in module_files('.'.join(package_of(path))) if package_of(path)]
    while pending:
        current = pending.pop()
        if current in seen:
            continue
        seen.add(current)
        for node in ast.walk(ast.parse(current.read_text(), filename=str(current))):
            names = []
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                package = package_of(current)
                if node.level:
                    if node.level - 1 > len(package):
                        continue
                    base = package[:len(package) - (node.level - 1)]
                    module = '.'.join(base + ([node.module] if node.module else []))
                else:
                    module = node.module or ''
                names = [module] + [f'{module}.{alias.name}' if module else alias.name for alias in node.names]
            for name in filter(None, names):
                pending += [c.resolve() for c in module_files(name) if c.resolve() not in seen]
    seen.discard(path)
    return sorted(p.relative_to(root).as_posix() for p in seen)


def main(argv):
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    root = Path(argv[0])
    result = {}
    for name in argv[1:]:
        path = (root / name).resolve()
        if not path.is_file() or not path.is_relative_to(root.resolve()) or path.suffix != '.py':
            print(f'import_closure_invalid_file:{name}', file=sys.stderr)
            return 1
        result[name] = closure(root, path)
    print(json.dumps(result, indent=2, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
