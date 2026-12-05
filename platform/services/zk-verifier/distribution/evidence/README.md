# Exact distribution candidates before and after notice recovery (#92)

Both candidates were built with `package.py` and assessed with Session 02's unchanged inventory schema and flat-tar
scanner (`4e29ade`) on one Linux host, using Rust 1.91.1 and upstream FZKML `1a8192fb`.

| | `base-8531268` (main) | `after-e679ec2` (this branch) |
|---|---|---|
| Inspection tar SHA-256 | `3a5b1274…ce55e` (27,955,200 bytes) | `03dc8872…7ebe73` (27,965,440 bytes) |
| Normal binary SHA-256 | `1525f7c0…7ee7fb9` | same |
| Cargo.lock SHA-256 | `a82fee7f…287545a3` | same |
| Components | 224 | 224 |
| Packaged files | 413 | 415 (+2 license texts) |
| Owner-assessment failures | 230 | 228 |
| Producer blocking findings | 9 | 7 |
| Package tests | 10/10 (main's suite) | 16/16 |
| Release gate | blocked, exit 2 | blocked, exit 2 |

Each directory holds:
- `build-inputs.json`: source, build command, rustc, Cargo.lock, scanner and upstream sources, tar digest;
- `scan.json`: every packaged path with its SHA-256 and size;
- `report.json`, `owner-assessment.json`, `release-gate.json` and `package-tests.txt`;
- `findings.json`: findings grouped by cause, and the difference between the two candidates;
- `license-evidence.json` (after only): declared license, shipped text with its origin, and unresolved interpretation,
  recorded separately for each component.

The 27 MB tar is not committed. Rebuilding the same tree reproduces its digest.
