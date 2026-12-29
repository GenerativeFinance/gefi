// Synthetic people for the stored control register (#1555). Every person, entity, policy and piece of evidence is fictional.
import type postgres from "postgres";
import { createControlRecords } from "../../../apps/api/src/control-records.js";
import type { Repository } from "../src/index.js";

export const ORG = "15550000-0000-4000-8000-00000000000a", OTHER = "15550000-0000-4000-8000-00000000000b", PROJECT = "compliance", SECOND = "compliance-2";
const READ = ["runs:read", "evidence:read"], WRITE = [...READ, "evidence:write"], REVIEW = [...READ, "results:review"];
const PERMISSIONS = { owner: [...WRITE, "results:review"], successor: [...WRITE, "results:review"], clerk: WRITE, tester: REVIEW, head: REVIEW, auditor: READ, reader: READ, outsider: [] as string[] };
export type Person = keyof typeof PERMISSIONS;
const PEOPLE = Object.keys(PERMISSIONS) as Person[];
export const personId = (person: Person, org = ORG) => `15550000-0000-4000-8000-0000000${org.at(-1)}00${(PEOPLE.indexOf(person) + 1).toString().padStart(2, "0")}`;
export const subject = (org: string, person: Person) => `synthetic|control|${org.at(-1)}|${person}`;

export async function provision(admin: postgres.Sql) {
  for (const org of [ORG, OTHER]) {
    const name = `control-${org.at(-1)}`;
    await admin`insert into organizations(id, name, slug) values (${org}, ${name}, ${name})`;
    for (const project of [PROJECT, SECOND]) await admin`insert into domain_projects(organization_id, id) values (${org}, ${project})`;
    for (const person of PEOPLE) {
      const id = personId(person, org);
      await admin`insert into users(id, email, display_name, identity_subject) values (${id}, ${`${person}@${name}.example.test`}, ${person}, ${subject(org, person)})`;
      await admin`insert into memberships(organization_id, user_id, role) values (${org}, ${id}, 'analyst')`;
      if (PERMISSIONS[person].length) for (const project of [PROJECT, SECOND]) await admin`insert into domain_project_grants(organization_id, project_id, user_id, permissions) values (${org}, ${project}, ${id}, ${PERMISSIONS[person]})`;
    }
  }
}
export const controlsAs = (repository: Repository, person: Person, day: string, org = ORG) => createControlRecords(repository, { organizationId: org, subject: subject(org, person) }, () => new Date(`${day}T12:00:00Z`));
