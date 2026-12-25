# Offline replay of the quant engine

Status: rehearsed once on one machine, with a throwaway key and synthetic inputs (#1528). There is no archive in R2, no custodian and no rights decision. A replay authorises nothing in production.

## What it shows

`scripts/offline_replay.py` stores everything the engine needs by digest and signs the list. It can then rebuild and rerun the engine from that archive with no network.

1. Check the signature, then the rights and expiry date, then every byte. A failure stops here and runs nothing.
2. Unpack the archived base image into an empty directory. Install the archived wheels with `--no-index --require-hashes`.
3. Run the fixtures in namespaces whose only network interface is a loopback that carried nothing.
4. Compare each result with the stored expectation.

| Label | Meaning |
|---|---|
| `exact` | the fixture is registered as exact and the bytes are equal |
| `within_registered_tolerance` | the fixture is registered with limits from a stored protocol and is inside them. It keeps this label even if the bytes are equal |
| `different` | anything else. The replay is not accepted, and the record keeps the values |

## The rehearsal of 23 December 2026

The full record is `research/offline-replay/rehearsal-2026-12-23.json`. To repeat it on Linux with user namespaces, about 500 MB of free space and access to Docker Hub and PyPI for the capture:

```bash
cd platform && python3 research/offline-replay/rehearse.py /empty/work/directory HEAD record.json
```

| Fixture | Expectation came from | Result |
|---|---|---|
| Runway plan | Python 3.13 outside the archive | `exact` |
| Monte Carlo reference, seed 42 | its protocol, frozen before sampling, for the limits | `within_registered_tolerance` |
| Service schema through the archived FastAPI and NumPy | the first sealed run, so this shows repeatability only | `exact` |

Archives with a missing wheel, a changed wheel, a changed image layer or a changed inventory were each refused before anything ran.

## Found on the way

`infra/docker/Dockerfile.quant` pins the base image but installs from version *ranges* in `requirements.txt`. Building it again later can give different packages. The archive freezes what was resolved at capture. It is therefore **not** the environment of any image already built. A locked requirements file for that Dockerfile would close the gap.

The same Dockerfile copies `main.py` but not `gefi_quant`, so the model code in the archive is not in that image.

## Limits

- The seal prevents accidental use of the network and the host. It is not a barrier against a hostile archive.
- The host's kernel and CPU are recorded only as the architecture. Another CPU may give other floating-point bytes, which is what the tolerance class is for.
- The SBOM lists the Python wheels. Debian packages are inside the archived layers and are not listed.
- Only `linux/amd64` was tried.

## Before a real archive

- **Rights.** Someone has to decide, for each kind of object, that it may be kept and replayed. The tool refuses an object without that. The rehearsal used a placeholder.
- **Storage.** A private R2 bucket apart from release artifacts and runtime snapshots, with roles for reading, a retention period and legal hold. A hold must stop deletion; it does not extend the replay date.
- **Key and custodian.** A signing key in a secret store, a named custodian and the date of the next rehearsal. All are empty today.

## When a base image is deprecated

Keep the old archive and its records. Capture a new archive from the new image, replay both, and record the differences. A new archive never replaces an old one, and an old image runs only in the sealed replay.
