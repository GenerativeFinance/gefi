# Staging on Google Cloud, Frankfurt

Terraform for the staging API, its workers and PostgreSQL in `europe-west3` (#1283). The owner chose Google Cloud and
Frankfurt on 24 December 2026.

**Nothing here has been created.** The code has been formatted, validated and planned against a mocked provider. It has not
been planned against a real project. Applying it creates paid resources and needs the owner's separate approval.

## What it describes

- **The API, both workers, the identity relay and the tunnel** run in one Cloud Run worker pool with one instance
  (`runtime.tf`). They talk over loopback. Issue #1283 asks for a private address that is not loopback; loopback is
  stricter, because nothing outside the instance can open a connection. A Cloudflare Tunnel, opened from the inside, is the
  only way in. If the relay or the API stops, both stop and the container restarts (`start-api.mjs`).
- **PostgreSQL 17** on Cloud SQL (`database.tf`): private address only, TLS required, daily backups in the region, seven days
  of point-in-time recovery, deletion protection, pgAudit. One zone by default.
- **The network** (`network.tf`) refuses all incoming connections. Outgoing, it allows the database, the `gefi-auth` host
  and Cloudflare's tunnel endpoints, one port each.
- **Two jobs**, `gefi-staging-db-setup` and `gefi-staging-db-migrate`, run
  [`deploy-database.ts`](../../packages/db/scripts/deploy-database.ts). Terraform creates them but does not run them.
- **Access for people** (`access.tf`) is temporary only: one hour at most, with a reason and another person's approval, and
  logged. At least two people are therefore needed.
- **Images** come from the project's own registry and are named by digest. A tag is refused.

## Secrets

Terraform creates empty containers. A person adds each value, so none is in this code, a plan or the state. The names are in
the [inventory](../../docs/security/secrets-inventory.md).

| Name | Used in | Read by |
|---|---|---|
| `DATABASE_URL` | `runtime.tf`, container `api` | `gefi-staging-runtime` |
| `TUNNEL_TOKEN` | `runtime.tf`, container `tunnel` | `gefi-staging-runtime` |
| `DATABASE_URL_MIGRATOR` | `runtime.tf`, job `migrate` | `gefi-staging-migrator` |
| `DATABASE_URL_ADMIN` | `runtime.tf`, job `setup` | `gefi-staging-setup` |

The containers in the worker pool share one service account, so a compromised worker could ask Google for the API's two
secrets. Separate pools would prevent that but need addresses that other machines can reach.

## Checks without credentials

```bash
platform/infra/staging/check.sh
```

`check.sh --self-test` also breaks copies of the code in nine ways, such as a public database address or a demo-mode API, and
expects each to be refused. CI runs both on every pull request that changes this folder.

## First deployment

Every step needs the owner's approval. Commands run in this folder.

1. Create a project whose ID contains `staging`, with billing, and a versioned state bucket in `europe-west3` with public
   access prevention. Privileged Access Manager also needs its service agent role, granted at organisation level.
2. Copy `example.tfvars` to `staging.tfvars` and fill it in. Then:

   ```bash
   terraform init -backend-config=bucket=STATE_BUCKET -backend-config=prefix=staging
   ```

3. Create the registry first, because the images must exist before the rest:

   ```bash
   terraform apply -var-file=staging.tfvars -target=google_artifact_registry_repository.gefi
   ```

   Build the images from one clean commit. The command prints the tags to push:

   ```bash
   python3 platform/scripts/release_images.py build --repository REGISTRY/PROJECT/gefi --out record.json
   ```

   After the push, this prints the digests for `staging.tfvars`. Add the `cloudflared` digest by hand:

   ```bash
   python3 platform/scripts/release_images.py pushed --record record.json
   ```
4. Create the secret containers and the database:

   ```bash
   terraform apply -var-file=staging.tfvars -target=google_secret_manager_secret.staging -target=google_sql_user.operators -target=google_sql_database.gefi
   ```

   Set the administrator's password with `gcloud sql users set-password postgres --prompt-for-password`, then add
   `DATABASE_URL_ADMIN`. Every database address ends with `?sslmode=require`.
5. In Cloudflare, create the tunnel and a hostname that points to `http://127.0.0.1:8787`. Protect it with an Access policy
   of type Service Auth that accepts only the web application's service token. Add `TUNNEL_TOKEN`. Terraform does not
   manage Cloudflare here.
6. Add first versions of `DATABASE_URL` and `DATABASE_URL_MIGRATOR` for the roles `gefi_app` and `gefi_migrator`, with new
   random passwords. Cloud Run refuses to start without them.
7. Review the full plan, then apply exactly that plan:

   ```bash
   terraform plan -var-file=staging.tfvars -out=staging.tfplan
   ```

   ```bash
   terraform apply staging.tfplan
   ```

8. With an approved `db-deploy` grant, run the setup job. It creates the roles without passwords, so then set the two
   passwords from step 6 with `gcloud sql users set-password`. Run the migration job. Destroy the versions of
   `DATABASE_URL_ADMIN`.
9. Restart the pool. Check `/ready` through the tunnel with the service token, and check that a request without it is refused.

Do not use `gcloud sql users create` for the GeFi roles: Cloud SQL would make them members of its administrator role.

## Later changes

For a new release, put the new digests in `staging.tfvars`, plan and apply, run the migration job, then check `/ready`.

Then compare what runs with the build record. Keep both files with the release:

```bash
gcloud beta run worker-pools describe POOL --region REGION --format=json > observed.json
```

```bash
python3 platform/scripts/release_images.py check --record record.json --observed observed.json --out readback.json
```

To remove staging, set `deletion_protection` and `deletion_protection_enabled` to `false`, apply, then run
`terraform destroy`. That deletes the database and its backups for good. The state bucket and Cloudflare are removed by hand.

## Not proven yet

- **The image build record and the comparison** are tested with stand-in Docker and platform answers, not with a real registry or pool.
- **Setup on Cloud SQL.** The migrator and operator roles need `BYPASSRLS`. Whether Cloud SQL's administrator may grant it is
  unconfirmed. If not, setup stops with an error and changes nothing.
- **Certificate check.** `sslmode=require` encrypts the connection but does not verify the server's certificate.
- **Emergency access.** The database has no public address. Whether Cloud SQL Studio reaches it is unconfirmed; otherwise
  an operator needs a temporary machine inside the network.
- **`gefi-auth`** has no public address that the relay could call (#61).
- **The first organisation and its owner.** The API does not start until the organisation exists, and nobody can sign in until it has
  an owner. Both are still added by hand, as in [Persistence](../../docs/persistence.md). No job does it yet.
- **Demo workers.** The quant and verifier services start only in demo mode and must not be used for financial decisions.
