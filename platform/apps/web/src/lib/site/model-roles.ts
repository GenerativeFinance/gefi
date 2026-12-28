/**
 * "Reading this as": seven kinds of reader. A role changes the order of the parts of a model page, marks its key parts
 * with one short reason, and says which questions come first. It never removes a part and never changes a text or a figure.
 *
 * The fixed parts of `MODEL_PARTS` always stand last. A browser component may import this file.
 */
import type { QuestionId } from "./model-answers.ts";
import type { ModelPartId } from "./model-page-parts.ts";

export type ReaderRole = "everyone" | "investor" | "trader" | "institution" | "data-scientist" | "engineer" | "lawyer";
export type RoleView = Readonly<{
  id: ReaderRole;
  label: string;
  /** What the choice puts first, behind "Reading as ...:". */
  focus: string;
  /** The key parts in reading order, each with the reason. */
  key: readonly (readonly [ModelPartId, string])[];
  /** The questions that come first. The others follow in their standard order. */
  questions: readonly QuestionId[];
}>;

/** The name of the choice in the address: ?as=investor. */
export const ROLE_PARAMETER = "as";
export const ROLES: readonly RoleView[] = Object.freeze([
  { id: "everyone", label: "Everyone", focus: "the standard order. No part is marked.", key: [], questions: [] },
  {
    id: "investor", label: "Investor", focus: "what the model answers, how far it was tested and what it cannot tell you.",
    key: [["glance", "What is on record today, in five rows."], ["measured", "What was measured, and what was not."], ["limits", "What the model cannot tell you."],
      ["charts", "The recorded rows, drawn. Never a forecast."], ["use", "What it is for, and what it is not for."]],
    questions: ["answers", "tested", "accuracy", "not-for"],
  },
  {
    id: "trader", label: "Trader", focus: "inputs, outputs, test results and time per calculation. Never a signal or advice.",
    key: [["inputs", "What the calculation needs, with units where they are declared."], ["outputs", "What it gives, with units where they are declared."],
      ["measured", "Results of trading tests and the time of one calculation, only where they were measured."], ["charts", "The recorded rows, drawn. Never a signal."], ["limits", "What the results leave out."]],
    questions: ["give", "get", "tested", "accuracy"],
  },
  {
    id: "institution", label: "Institution", focus: "where it would run, who maintains it, and the evidence with its limits.",
    key: [["deployment", "Where it could run and what must be decided first."], ["people", "Who maintains this page, and that no person is named."], ["tests", "Every recorded test with its outcome."],
      ["measured", "The figures behind the tests."], ["limits", "The limits that a reviewer must know."]],
    questions: ["data", "people", "tested", "run"],
  },
  {
    id: "data-scientist", label: "Data scientist", focus: "method, data, tests and figures, each with its source.",
    key: [["method", "The method and its recorded rules."], ["inputs", "The data it takes, with units where they are declared."], ["tests", "Every recorded test with its outcome."],
      ["measured", "Each figure with its comparison, sample and source."], ["statistics", "How much is on record."], ["charts", "Every recorded row, as a drawing, a table or a file."], ["limits", "What the method does not cover."]],
    questions: ["tested", "accuracy", "give", "answers"],
  },
  {
    id: "engineer", label: "Engineer", focus: "input and output fields, units, and where the model could run.",
    key: [["inputs", "The input fields and how each is counted."], ["outputs", "The output fields, with an example where one is recorded."], ["deployment", "What exists as code and what is not hosted."],
      ["measured", "The time of one calculation, where it was measured."], ["limits", "What must not be built on."]],
    questions: ["give", "get", "run", "data"],
  },
  {
    id: "lawyer", label: "Lawyer", focus: "limits, allowed and forbidden use, where data would go, and who maintains it.",
    key: [["limits", "Every recorded limit, word for word."], ["use", "The allowed and the forbidden use on record."], ["deployment", "What must be decided before real data may be used."], ["people", "Who maintains this page, and that no person is named."]],
    questions: ["not-for", "data", "people", "run"],
  },
]);

/** The role in an address. A missing or unknown value is Everyone. */
export const roleOf = (value: string | null | undefined): RoleView => ROLES.find(({ id }) => id === value) ?? ROLES[0];

/** The same items with the first ones of a role in front. Nothing is added and nothing is lost. */
export function inOrder<Item extends Readonly<{ id: string }>>(items: readonly Item[], first: readonly string[]): readonly Item[] {
  return [...first.flatMap((id) => items.filter((item) => item.id === id)), ...items.filter(({ id }) => !first.includes(id))];
}
