"""The PostgreSQL test image is fetched by digest, with digest-pinned alternate sources when registries refuse a runner."""
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
SCRIPT = REPO / "platform/ci/fetch-postgres-image.sh"
DIGEST = re.search(r'^digest="(sha256:[0-9a-f]{64})"', SCRIPT.read_text(), re.M).group(1)
HUB, MIRROR, CACHE = (f"{name}@{DIGEST}" for name in ("docker.io/library/postgres", "public.ecr.aws/docker/library/postgres", "mirror.gcr.io/library/postgres"))


class FetchPostgresImageTests(unittest.TestCase):
    def fetch(self, refuse):
        """Run the script with a stand-in docker that logs its calls and refuses pulls whose log line number is in `refuse`."""
        with tempfile.TemporaryDirectory() as folder:
            log, docker = Path(folder, "log"), Path(folder, "docker")
            docker.write_text(f'#!/usr/bin/env bash\necho "$*" >> {log}\nn=$(grep -c ^pull {log})\n'
                              f'[ "$1" != pull ] || case " {" ".join(map(str, refuse))} " in *" $n "*) exit 1;; esac\n')
            docker.chmod(0o755)
            done = subprocess.run([SCRIPT], env={**os.environ, "PATH": f"{folder}:{os.environ['PATH']}", "POSTGRES_IMAGE_WAIT": "0"},
                                  capture_output=True, text=True, timeout=30)
            return done, log.read_text().splitlines()

    def test_uses_docker_hub_when_it_answers(self):
        done, calls = self.fetch([])
        self.assertEqual((done.returncode, calls), (0, [f"pull --quiet {HUB}", f"tag {HUB} postgres:17"]))

    def test_falls_back_to_the_mirror_for_the_same_digest(self):
        done, calls = self.fetch([1])
        self.assertEqual((done.returncode, calls), (0, [f"pull --quiet {HUB}", f"pull --quiet {MIRROR}", f"tag {MIRROR} postgres:17"]))

    def test_falls_back_to_the_google_cache_if_both_other_sources_refuse(self):
        done, calls = self.fetch([1, 2])
        self.assertEqual((done.returncode, calls), (0, [f"pull --quiet {HUB}", f"pull --quiet {MIRROR}",
                                                       f"pull --quiet {CACHE}", f"tag {CACHE} postgres:17"]))

    def test_retries_all_sources_once(self):
        done, calls = self.fetch([1, 2, 3])
        self.assertEqual((done.returncode, calls[-1], len(calls)), (0, f"tag {HUB} postgres:17", 5))

    def test_fails_and_names_the_cause_when_all_refuse(self):
        done, calls = self.fetch(range(1, 7))
        self.assertEqual((done.returncode, calls), (1, [f"pull --quiet {HUB}", f"pull --quiet {MIRROR}", f"pull --quiet {CACHE}"] * 2))
        self.assertIn("::error title=PostgreSQL test image unavailable::", done.stderr)

    def test_the_typescript_job_fetches_it_before_the_suites_run(self):
        job = (REPO / ".github/workflows/platform-ci.yml").read_text().split("\n  typescript:\n")[1].split("\n  python:\n")[0]
        self.assertLess(0, job.index("run: ci/fetch-postgres-image.sh"))
        self.assertLess(job.index("run: ci/fetch-postgres-image.sh"), job.index("run: python ci/run.py typescript"))


if __name__ == "__main__":
    unittest.main()
