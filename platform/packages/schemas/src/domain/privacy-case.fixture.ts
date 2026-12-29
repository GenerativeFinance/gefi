/** Fictional people and systems for the #2328 rehearsal. Nothing here is a real person, address, request or company. */
import { privacyDesk, type PersonalRecord, type SystemInput } from "./privacy-case";

const record = (id: string, about: string[], fields: Record<string, string>, derivedFrom: string[] = []): PersonalRecord => ({ id, about, fields, derivedFrom, salt: `fictional-salt-${id}` });
export const A = "subject:sub-fictional-ada", B = "subject:sub-fictional-ben", CR1 = "request:cr_00000000000000000000000000000001", CR2 = "request:cr_00000000000000000000000000000002";

/** Ada and Ben work at one firm and both have an account. Ada changed her address. Cleo only ever sent a contact request. */
export const systems = (): SystemInput[] => [
  { id: "contact", external: true, append: false, disclose: ["name", "email", "organisation", "topic", "message"], records: [
    record("c1", [CR1], { name: "Cleo Fictional", email: "cleo@nonmember.example", organisation: "Fictional Firm", topic: "privacy", message: "Fictional question" }),
    record("c2", [CR2], { name: "Ada Fictional", email: "ada.old@firm.example", organisation: "Fictional Firm", topic: "access", message: "Fictional access request" }),
  ] },
  { id: "accounts", external: false, append: false, disclose: ["email", "display_name"], records: [
    record("u1", [A], { email: "ada.new@firm.example", display_name: "Ada Fictional" }),
    record("u2", [B], { email: "ben@firm.example", display_name: "Ben Fictional" }),
    record("l1", [A, B], { note: "Fictional member list: Ada and Ben" }, ["u1", "u2"]),
  ] },
  { id: "personal", external: false, append: false, disclose: ["inputs", "result", "name"], records: [
    record("w1", [A], { name: "Ada's workspace" }),
    record("r1", [A], { inputs: "fictional inputs 731", result: "fictional result 947" }, ["w1"]),
    record("d1", [A], { choices: "fictional draft" }, ["r1"]),
  ] },
  { id: "audit", external: false, append: true, disclose: ["event", "time"], records: [
    record("a1", [A], { event: "signed_in", time: "2026-12-01T09:00:00Z" }),
    record("a2", [B, A], { event: "member_invited", time: "2026-12-01T08:00:00Z", invited_by: "Ben Fictional" }),
  ] },
];
export const identity = {
  sessions: new Map([["session-ada", "sub-fictional-ada"], ["session-ben", "sub-fictional-ben"], ["session-new", "sub-fictional-nobody"]]),
  replies: new Map([["reply-cleo", "cleo@nonmember.example"], ["reply-ben", "ben@firm.example"], ["reply-stranger", "stranger@elsewhere.example"]]),
};
export const start = "2026-12-01T10:00:00Z";
export const desk = () => privacyDesk(systems(), identity, start);
/** Everything in the fixture that would name a person or show their content. The decision log may hold none of it. */
export const personalValues = () => [...new Set(systems().flatMap(s => s.records.flatMap(r => [r.id, r.salt, ...r.about, ...r.about.map(k => k.split(":")[1]!), ...Object.values(r.fields)])))]
  .concat("Fictional", "example", ...identity.sessions.keys(), ...identity.replies.keys()).filter(v => !["privacy", "access"].includes(v));
