// Fictional people for audit exports (#1557).
export const ORG = "15570000-0000-4000-8000-00000000000a", OTHER = "15570000-0000-4000-8000-00000000000b";
export const PEOPLE = ["owner", "controller", "analyst", "auditor", "second"] as const;
export type Person = typeof PEOPLE[number];
export const personId = (person: Person, org = ORG) => `15570000-0000-4000-8000-0000000${org.at(-1)}00${(PEOPLE.indexOf(person) + 1).toString().padStart(2, "0")}`;
/** Signing in needs a GitHub-shaped subject. */
export const subject = (person: Person, org = ORG) => `github|${(org === ORG ? 9500 : 9600) + PEOPLE.indexOf(person)}`;
