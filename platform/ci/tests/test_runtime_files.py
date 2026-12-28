"""The runtime images' file system comes only from listed packages with a matching SHA-256 (#1281, #1286)."""
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

DOCKER = Path(__file__).resolve().parents[2]/"infra"/"docker"
sys.path.insert(0, str(DOCKER))
import runtime_files  # noqa: E402

LISTED = runtime_files.packages(runtime_files.LIST.read_text())
RUNTIMES = {"api": "", "web": "", "verifier": "", "quant": " libffi8"}


def package(folder, name):
    """A small synthetic .deb. Its maintainer script would leave a trace if it ran."""
    root = Path(folder)/name
    (root/"DEBIAN").mkdir(parents=True)
    (root/"DEBIAN/control").write_text(f"Package: {name}\nVersion: 1\nArchitecture: amd64\nMaintainer: fixture <fixture@example.invalid>\nDescription: fixture\n")
    (root/"DEBIAN/postinst").write_text(f"#!/bin/sh\ntouch {folder}/script-ran\n")
    (root/"DEBIAN/postinst").chmod(0o755)
    (root/"usr/share/doc").mkdir(parents=True)
    if name == "libstdc++6":
        (root/"usr/share/doc"/name).symlink_to("gcc-16-base")
    else:
        (root/"usr/share/doc"/name).mkdir()
        (root/"usr/share/doc"/name/"copyright").write_text(f"notice of {name}\n")
    (root/"etc").mkdir()
    (root/"DEBIAN/md5sums").write_text(f"{'0' * 32}  usr/share/doc/{name}/copyright\n")
    if name == "ca-certificates":
        (root/"usr/share/ca-certificates/mozilla").mkdir(parents=True)
        for one in ("B", "A"):
            (root/f"usr/share/ca-certificates/mozilla/{one}.crt").write_text(f"certificate {one}\n")
    archive = Path(folder)/f"{name}.deb"
    subprocess.run(["dpkg-deb", "--build", "--root-owner-group", root, archive], check=True, capture_output=True)
    return archive.read_bytes()


class RuntimeFiles(unittest.TestCase):
    def test_both_architectures_have_every_package_at_the_same_version(self):
        for name in (*runtime_files.COMMON, "libffi8"):
            with self.subTest(package=name):
                versions = {LISTED[name, architecture][0].rsplit("_", 1)[0] for architecture in runtime_files.ARCHITECTURES}
                self.assertEqual(len(versions), 1)
        self.assertEqual({name for name, _ in LISTED}, {*runtime_files.COMMON, "libffi8"})

    def test_the_c_library_has_the_fix_for_cve_2026_146838(self):
        # Ubuntu's advisory names 2.43-2ubuntu2.9 as the first fixed version for 26.04.
        version = re.search(r"/libc6_2\.43-2ubuntu2\.(\d+)_amd64\.deb$", LISTED["libc6", "amd64"][0])
        self.assertGreaterEqual(int(version.group(1)), 9)

    def test_a_bad_list_is_refused(self):
        digest = "a" * 64
        for text in (f"libc6 amd64 pool/a.deb {digest[1:]}\n", f"libc6 amd64 pool/a.deb {digest.upper()}\n",
                     f"libc6 amd64 pool/a.deb {digest}\nlibc6 all pool/b.deb {digest}\n", "libc6 amd64 pool/a.deb\n"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                runtime_files.packages(text)

    def test_the_digest_decides_and_not_the_source(self):
        digest = hashlib.sha256(b"package").hexdigest()
        with tempfile.TemporaryDirectory() as folder:
            for name, body in (("good", b"package"), ("changed", b"other")):
                (Path(folder)/name).mkdir()
                (Path(folder)/name/"a.deb").write_bytes(body)
            good, changed, absent = (f"file://{folder}/{name}/" for name in ("good", "changed", "absent"))
            for sources in ((good,), (absent, good), (changed, good)):
                with self.subTest(sources=sources):
                    self.assertEqual(runtime_files.fetch("a.deb", digest, sources, rounds=1), b"package")
            with self.assertRaisesRegex(ValueError, "not the listed one"):
                runtime_files.fetch("a.deb", digest, (absent, changed), rounds=1)
            with self.assertRaises(ValueError):
                runtime_files.fetch("a.deb", digest, (absent,), rounds=1)

    @unittest.skipUnless(shutil.which("dpkg-deb"), "dpkg-deb builds the synthetic packages")
    def test_every_package_keeps_its_record_and_no_maintainer_script_runs(self):
        with tempfile.TemporaryDirectory() as folder:
            names = {path: name for (name, architecture), (path, _) in LISTED.items() if architecture == "amd64"}
            root = Path(folder)/"runtime"
            runtime_files.assemble("amd64", root, ["libffi8"], fetch=lambda path, digest, sources: package(folder, names[path]))
            records = {path.name for path in (root/"var/lib/dpkg/status.d").iterdir()}
            self.assertEqual(records, {f"{name}{end}" for name in (*runtime_files.COMMON, "libffi8") for end in ("", ".md5sums")})
            self.assertEqual((root/"etc/ssl/certs/ca-certificates.crt").read_text(), "certificate A\ncertificate B\n")
            self.assertEqual({(root/link).readlink().as_posix() for link in ("bin", "lib", "lib64", "sbin")},
                             {"usr/bin", "usr/lib", "usr/lib64", "usr/sbin"})
            notice = root/"usr/share/doc/libstdc++6/copyright"
            self.assertEqual((notice.parent.is_symlink(), notice.read_text()), (False, "notice of gcc-16-base\n"))
            self.assertEqual((root/"tmp").stat().st_mode & 0o7777, 0o1777)
            self.assertFalse((Path(folder)/"script-ran").exists())

    def test_the_four_images_use_the_list_on_an_empty_base(self):
        for name, extra in RUNTIMES.items():
            with self.subTest(image=name):
                text = (DOCKER/f"Dockerfile.{name}").read_text()
                self.assertIn(f'RUN python /runtime_files.py "$TARGETARCH" /runtime{extra}\n', text)
                final = text[text.rindex("\nFROM "):]
                self.assertTrue(final.startswith("\nFROM scratch\nCOPY --from=runtime-files /runtime/ /\n"))
                self.assertRegex(final, r"\nUSER [1-9]")


if __name__ == "__main__":
    unittest.main()
