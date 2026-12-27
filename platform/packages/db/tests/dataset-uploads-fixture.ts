// Synthetic people, parties and amounts for uploaded files (#1536). Nothing here describes a real institution.
import { createHash } from "node:crypto";
import type postgres from "postgres";
import { createProvisionedDatasetRepository } from "../../../apps/api/src/project-admission.js";
import { DOMAIN_VERSION } from "../../schemas/src/domain/common.js";
import { LEDGER_FIELDS } from "../../schemas/src/domain/ledger-upload.js";
import type { Repository } from "../src/index.js";

export const ORG = "15360000-0000-4000-8000-00000000000a", OTHER = "15360000-0000-4000-8000-00000000000b", PROJECT = "treasury", DATASET = "ledger", PROVIDER = "synthetic-institution";
const READ = ["datasets:read"], WRITE = [...READ, "datasets:write"], REVIEW = [...READ, "results:review"];
/** `uploader` also holds the reviewer's permission, so only the independence rule stops them reviewing their own file. */
const PERMISSIONS = { uploader: [...WRITE, "results:review"], colleague: WRITE, controller: REVIEW, analyst: READ, outsider: [] as string[] };
export type Person = keyof typeof PERMISSIONS;
export const PEOPLE = Object.keys(PERMISSIONS) as Person[];
export const personId = (person: Person, org = ORG) => `15360000-0000-4000-8000-0000000${org.at(-1)}00${(PEOPLE.indexOf(person) + 1).toString().padStart(2, "0")}`;
/** Signing in needs a GitHub-shaped subject. */
export const subject = (person: Person, org = ORG) => `github|${(org === ORG ? 9300 : 9400) + PEOPLE.indexOf(person)}`;

export async function provision(admin: postgres.Sql) {
  for (const org of [ORG, OTHER]) {
    const name = `upload-${org.at(-1)}`;
    await admin`insert into organizations(id, name, slug) values (${org}, ${name}, ${name})`;
    await admin`insert into domain_projects(organization_id, id) values (${org}, ${PROJECT})`;
    for (const person of PEOPLE) {
      const id = personId(person, org);
      await admin`insert into users(id, email, display_name, identity_subject) values (${id}, ${`${person}@${name}.example.test`}, ${person}, ${subject(person, org)})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${org}, ${id}, 'analyst')`;
      if (PERMISSIONS[person].length) await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, ${PROJECT}, ${id}, ${PERMISSIONS[person]})`;
    }
    for (const person of ["uploader", "colleague"] as const) await admin`insert into domain_dataset_provider_grants(organization_id, project_id, provider_id, user_id) values (${org}, ${PROJECT}, ${PROVIDER}, ${personId(person, org)})`;
  }
}

export const datasetsAs = (repository: Repository, person: Person, org = ORG) => createProvisionedDatasetRepository(repository, { organizationId: org, subject: subject(person, org) });
const scope = (org: string) => ({ tenantId: org, projectId: PROJECT });
export const dataset = (org = ORG, change: object = {}) => ({ schemaVersion: DOMAIN_VERSION, id: DATASET, scope: scope(org), providerId: PROVIDER, name: "Synthetic ledger", storageBoundary: "tenant",
  fields: LEDGER_FIELDS.map(name => ({ name, type: name === "amount" ? "number" : "string", unit: "none" })), ...change });
export const policy = (version: number, change: object = {}, org = ORG) => ({ schemaVersion: DOMAIN_VERSION, id: `policy-${version}`, datasetId: DATASET, scope: scope(org), providerId: PROVIDER, version,
  validFrom: "2026-01-01T00:00:00Z", expiresAt: "2099-01-01T00:00:00Z", revoked: false, permittedUses: ["derived_artifact"], permittedOutputs: ["derived_artifact"], existingArtifactAction: "quarantine", retentionUntil: "2099-01-01T00:00:00Z", ...change });

const HEADER = "Entry,Type,Date,Party,Invoice,Currency,Amount,Reverses";
/** `note` changes the bytes and nothing else, so one test's file is never a duplicate of another's. */
export const ledger = (note: string, rows: string[] = ["E1,invoice,2026-01-05,Acme NOTE,INV-1,USD,\"1,250.00\",", "E2,receipt,2026-01-20,Acme NOTE,INV-1,USD,500.00,", "E3,disbursement,2026-01-28,Fictional Rent,,USD,300.10,"]) =>
  new TextEncoder().encode([HEADER, ...rows.map(row => row.replace("NOTE", note))].join("\r\n") + "\r\n");
export const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const profile = { columns: Object.fromEntries(HEADER.split(",").map((name, i) => [name, LEDGER_FIELDS[i]])), decimalMark: ".", groupMark: ",", dateFormat: "YYYY-MM-DD", delimiter: ",", timeZone: "America/Toronto" };
export const control = { rows: 3, currencies: { USD: { openingCash: "100000", openingReceivable: "0", closingCash: "119990", closingReceivable: "75000" } } };
export const grantFor = (bytes: Uint8Array, change: object = {}) => ({ datasetId: DATASET, format: "ledger-csv-v1", use: "derived_artifact", output: "derived_artifact", source: { sourceId: "tenant-supplied", termsVersion: "tenant-policy-v1" },
  bytes: bytes.length, sha256: sha(bytes), minutes: 30, corrects: null, ...change });
