# Staging execution cards (#1283, #1284)

Prepared on 14 December 2026, at `main` `7ea8ec55`, by S05. These cards are for an operator who holds the
authorization each one names. **None of them has run.** Nothing here provisions, applies, dispatches,
publishes or deploys anything.

**Why the cards are templates.**

- **No host, region, registry or secret store.** On 23 December 2026 the owner chose web on Pages with the API, workers and PostgreSQL in one managed region (row 1256-1). The provider, the region (1256-5) and the secret store (1256-9) are still open, and no spending is approved.
- **No IaC tool or provider is named.** The cards stop where the host has to be named.

## Status of the staging infrastructure tasks

| Task | Item | State | Blocker | What unblocks it |
|---|---|---|---|---|
| T6 | #1283 pinned staging IaC: API, quant and verifier by digest; PostgreSQL TLS, encryption and backups | blocked | The provider, region and IaC tool are undecided (#1256) | Owner names a provider and answers row 1256-5, or #1250 records that row's default on or after 28 Jan 2027 |
| T7 | #1283 private network rules, secret-name references, time-limited audited operator access | blocked (mapping prepared below) | Same as T6. The break-glass holder is the owner (row 1258-8) | #1256 |
| T8 | #1283 credential-free format, validate and lint workflow, with its merge-contract entry | blocked | The workflow's commands depend on the IaC tool (T6). New workflows and merge-contract entries go through S02 | T6, then S02 |
| T9 | #1283 redacted plan procedure and staging-only resource and cost review | card prepared (below); not run | Needs owner credentials and an independent reviewer | Owner credentials; a reviewer other than the author |
| T10 | #1284 dispatch-only image build record | blocked (spec below; no workflow committed) | The registry follows the provider, which is undecided (#1256). The workflow and its merge-contract entry go through S02. The protected environment needs a repository settings change, which is not authorized | #1256, S02, and the owner creating the environment |

## Secret-name references (T7), mapped to S04's inventory

The inventory is `platform/docs/security/secrets-inventory.md` in draft PR #1305, at head `196834d1`, for #1282.
It holds names only. No value appears here.

| Staging need | Inventory entry | Kind | Notes |
|---|---|---|---|
| API database connection | `DATABASE_URL` | secret | The staging store is the ADR-0002 secret manager (column blank until #1256) |
| Staging web Google sign-in | `GOOGLE_OAUTH_CLIENT_SECRET` | secret | A staging Pages binding. The production binding is unchanged |
| Web-to-API forwarding | `API_INTERNAL_URL` | non-secret configuration | Must be the private API address |
| Runtime mode | `GEFI_MODE` | non-secret configuration | The staging value comes from #1271 (PR #1343) and #1293 |
| API identity verification | `GEFI_IDENTITY_AUDIENCE`, `GEFI_AUTH_ORIGIN` | non-secret configuration | Issuers and MFA come from #1272 (PR #1332) |
| Tenant served | `GEFI_ORGANIZATION_ID` | non-secret configuration | |
| Pulling images by digest from the registry | **not in the inventory** | secret, or workload identity | Gap for S04 and #1282. Workload identity is preferred, so that no stored credential is needed |
| Restore check against an isolated database (#1285, PR #1303) | **not in the inventory** (`RESTORE_CHECK_ADMIN_URL`) | secret | Gap for S04 and #1282. The value needs create and drop rights for `release-validation-*` databases only |
| Operator break-glass database access | **not in the inventory** | time-limited credential | The holder is the owner (row 1258-8). Each use is logged (#1282) and reviewed at the next gate review |

There are three gaps. Nothing was sent to S04. The gaps are listed in the S05 handoff for S04.

## Card T9: credentialed plan, no apply (#1283 acceptance 3)

- **Who may run it:** the operator holding the owner's staging credentials.
- **Who checks it:** a reviewer other than the author.
- **Inputs, fixed before running:**
  - the reviewed #1283 commit (40 hex);
  - the IaC tool and provider versions, pinned in the lock file;
  - the staging workspace name, which contains `staging`.
- **Steps:**
  1. Check out the commit with `git checkout --detach <commit>`.
  2. Confirm that `git status --porcelain` prints nothing.
  3. Initialize with the lock file read-only.
  4. Validate.
  5. Run the plan with input disabled, and write the plan file.
  6. Render the plan as JSON, and as text with the tool's own redaction of sensitive values.
  7. Hash both outputs with `sha256sum`.
- **Redaction check, before attaching the plan:**
  - Search the rendered text for each secret name in the table above. Each may appear only as a reference or as the tool's redaction marker, never with a value.
  - Search for the forms values take, such as `postgres://`, `-----BEGIN` and long base64 runs. Any hit stops the attachment. Handle it under #1282 incident response.
- **Resource and cost review**, recorded on the PR:
  - every planned resource type and its count;
  - every resource and workspace name carries `staging`;
  - no `production` name, tag or workspace;
  - no public ingress except the declared web and API paths;
  - no public PostgreSQL endpoint;
  - estimated monthly cost per resource, from the provider's published price for the ADR-0002 region, with the date of the price.
- **Attach** the redacted text plan, its SHA-256, the tool and provider versions, the commit, the operator role and the time.
- **Separate evidence.** Local `validate` and `lint` output (T8) is not plan evidence. A plan is not apply evidence. The reviewer's approval is recorded separately and by someone other than the operator.
- **If credentials are missing:** the plan criterion reads `blocked: owner staging credentials unavailable`. Validate and lint can still merge.

## Spec T10: image build record (#1284 step 1, not committed as a workflow)

- **Trigger:** `workflow_dispatch` only, with one input, a `commit` of 40 hex characters.
- **Commit check:** the job refuses unless `git merge-base --is-ancestor <commit> origin/main` succeeds and the commit is reachable from `main`.
- **Job `build` (permissions `contents: read`, no secrets):**
  - Check out the commit.
  - Build the api, quant and verifier images from `platform/infra/docker/` with `--label org.opencontainers.image.revision=<commit>` and `--output type=oci`.
  - Record each image's manifest digest.
  - Run `container_inventory.py`, `image_sbom.py` and the scan policy (PR #1365) on each layout.
  - Read the commit's `Platform / Required` conclusion. Record it as found, and do not rerun it.
  - Upload `build-record.json`, holding the commit, digests, labels, the Required conclusion, the SBOM digests, the scan results, and the run id and attempt.
- **Job `publish`:**
  - Runs only after `build`, in a GitHub environment `staging-images` with required reviewers. Creating that environment is a repository settings change for the owner.
  - Pushes each OCI layout by digest to the ADR-0002 registry, using workload identity.
  - Reads back each pushed digest and fails if any differs.
- **Must not happen:** no tag-only push, no `latest`, no deployment, and no production registry path.
- **Not dispatched in this session.**

## Card T14: staging apply, migration and readback (#1284 steps 2 and 3)

The state is **blocked**. Authorized execution needs all of the following:

- #1283 merged and reviewed;
- the build record from T10;
- #1271 staging mode (PR #1343);
- #1272 issuers and MFA (PR #1332);
- #1293 notice;
- the owner's credentials.

**Fixed inputs**, written into the card before running:

| Input | Value |
|---|---|
| Approved commit (40 hex) | from the T10 build record |
| Image set | api, quant and verifier `…@sha256:` digests, from the build record (not tags) |
| Release manifest | `gefi.image-release-manifest/v1` from `buildReleaseManifest` (PR #1314), and its digest |
| Non-secret configuration SHA-256 | SHA-256 of the sorted non-secret configuration (names and values) plus the sorted secret names (names only) |
| Migration manifest digest | `migrationManifestDigest` over `migrationManifestEntries(platform/packages/db/drizzle)` (PR #1314) |
| Rollback target | `none` for the first deployment. After that, the previous readback record's manifest digest |

**Steps:**

1. Verify the release manifest against its approved digest with `verifyReleaseManifest(raw, approvedDigest)`. Any reason stops the run.
2. Apply the reviewed IaC at the commit, with images by digest.
3. Run migrations once with the drizzle migrator. Then confirm the applied history equals the migration manifest, with the same head check as the restore check.
4. Read back each component's running image digest, revision label and readiness. Assess them with `assessComponentReadback(manifest, observations, "staging")`.
5. Link staged to release with `linkStagedRelease` once a release candidate exists.
6. Write `platform/infra/staging/deployments/<UTC time>-<commit8>.json`, holding:
   - the commit, digests, configuration hash and migration digest;
   - the per-component readback result;
   - the operator role, the time and the rollback target.
7. Start the same API image with `GEFI_MODE=production`. Confirm it refuses, and attach the log line.

**Results:**

- A failed or partial apply is kept as evidence, with the rollback it ran.
- `deployment` reads `not_run` until step 2 has happened under authorization.

## Card T15: synthetic account and run checks (#1284 step 4)

**Live evidence counts only if it comes from the deployed candidate named in the T14 readback**, meaning the same
commit and image digests. Evidence from another deployment, a local stack or a preview does not count.

| Check | Request or action | Accepted evidence | Otherwise |
|---|---|---|---|
| Denied membership | Make an authenticated request without membership to a non-demo route | 403 with `membership_required`; the response body and the readback commit are stored | failed |
| MFA | Sign in once with a partner-test account. No real partner data | The #1272 verifier's accepted claims: issuer, subject, and the configured `amr` or `acr` value. No token is stored | `blocked` if the provider cannot assert MFA (#1272) |
| Notice | Fetch a staging workspace page | The page contains "Synthetic data only. Do not enter real company figures." | failed |
| Acknowledgement | The test account acknowledges the notice | The acknowledgement time is earlier than the run's creation time (#1293, through #1273's session record) | failed |
| Producer-revision identity | The account runs GF-M38 (or GF-M32 if #777 merged) on #1261's fictional Northwind inputs. If those inputs have not merged, it runs GF-M31 or GF-M38 on #1279's fictional inputs, and the readback says so | The run's producer revision equals the readback commit, and its image digest equals the deployed API digest | failed if they differ; `not_run` if no run happened |

No real customer, company or partner data is used. A passing synthetic check is not a privacy or certification
claim, and it does not lift production refusal.
