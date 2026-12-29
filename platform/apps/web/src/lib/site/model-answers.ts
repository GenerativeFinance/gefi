/**
 * The fixed questions about one model and their answers. Every answer is copied from the page view of the model: its
 * record, its measured results, its run state and the sentences that these modules print when nothing is recorded. This
 * module adds the questions, the choice of the texts and the links. No text is generated, and nothing here is an AI.
 *
 * Server only, like the page view. A browser component imports the type alone.
 */
import type { ExampleState } from "./model-example-questions.ts";
import { measureGlance } from "./model-measure.ts";
import { partAnchor, partTitle, viewAnchor, withoutReferences, type ModelPartId } from "./model-page-parts.ts";
import { INTENDED, fieldUnit, modelActions, type ModelPageView } from "./model-page-view.ts";
import { entryName, otherVersionNote, plainText, type FieldSide, type ModelRecord, type RecordedText } from "./model-record.ts";

export type QuestionId = "answers" | "give" | "get" | "tested" | "accuracy" | "not-for" | "people" | "data" | "run";
/** A recorded text, behind its recorded name where it has one. */
export type AnswerLine = Readonly<{ name: string | null; text: string }>;
export type ModelAnswer = Readonly<{
  id: QuestionId;
  question: string;
  /** A sentence that stands beside the question before anybody opens it. It keeps failed tests in sight. */
  open: string | null;
  texts: readonly string[];
  lines: readonly AnswerLine[];
  /** The part of the page that the answer comes from. */
  link: Readonly<{ label: string; href: string }>;
}>;

const to = (id: ModelPartId) => ({ label: partTitle(id), href: `#${partAnchor(id)}` });
const present = (texts: readonly (string | null | undefined)[]): readonly string[] => [...new Set(texts.filter((text): text is string => Boolean(text)))];
const recorded = (record: ModelRecord, items: readonly RecordedText[]): readonly AnswerLine[] =>
  items.map((item) => ({ name: entryName(record, item), text: withoutReferences(plainText(item)) }));

function sideOf(side: FieldSide, sentence: string | null): Pick<ModelAnswer, "texts" | "lines"> {
  if (side.state === "absent") return { texts: present([sentence, side.sentence]), lines: [] };
  return { texts: present([sentence, side.sentence]), lines: side.main.map((field) => ({ name: field.label, text: fieldUnit(field, side) })) };
}

/** The label of the example question. The nine fixed questions below it have no author's name, because their answers are copied. */
export const EXAMPLE_LABEL = "Example question, written by GeFi";
export const EXAMPLE_NOTE = "This question is an example that shows what the model is meant for, and no AI answers it.";
/** How far the record answers the example question, in words. An icon only repeats them. */
export const EXAMPLE_STATES: Readonly<Record<ExampleState, string>> = Object.freeze({
  answered: "The record answers this", partly: "The record answers a part of this", not_yet: "The record does not answer this yet",
});
/** Where a reader finds what the example answer speaks of: the parts, then the chart views. A view stands inside "Charts", so that part is not named beside it. */
export function exampleLinks({ asked, views }: Pick<ModelPageView, "asked" | "views">): readonly ModelAnswer["link"][] {
  return [
    ...asked.parts.filter((id) => id !== "charts" || asked.views.length === 0).map(to),
    ...views.filter(({ id }) => asked.views.includes(id)).map(({ id, title }) => ({ label: `Chart: ${title}`, href: `#${viewAnchor(id)}` })),
  ];
}

/** What is missing for "who checked it": no record of a model names a person who did. */
export const NO_CHECKER = "Nobody is named as having checked it. What can be checked today is the outcome of each test.";

/** The short answer to "Where would my data go?" on a page that only shows records. */
export const NO_DATA = "Reading this page involves no data of yours.";
/** Stands before the allowed use where no separate list of prohibited uses exists. */
export const ALLOWED_USE_TOO = "This is the allowed use on record, word for word. It can also say what is ruled out.";

/** The nine questions in their standard order. */
export function modelAnswers(page: ModelPageView): readonly ModelAnswer[] {
  const { record, lead, answer, measured, run, use } = page, { method, allowedUse, prohibitedUse, otherProhibitedUse } = record;
  const running = modelActions(page, true).find(({ id }) => id === "run")!;
  return [
    { id: "answers", question: "What does it answer?", open: null, texts: present([lead.whole ?? lead.text, lead.note, ...(page.summaryFirst ? [page.summary, INTENDED] : []), lead.purpose?.text, lead.purpose?.note]), lines: [], link: to("method") },
    { id: "give", question: "What do I need to give it?", open: null, ...sideOf(record.inputs, method.state === "absent" ? null : method.give), link: to("inputs") },
    { id: "get", question: "What comes out?", open: null, ...sideOf(record.outputs, method.state === "absent" ? null : method.get), link: to("outputs") },
    {
      id: "tested", question: "How was it tested, and did anything fail?", open: answer.tests,
      texts: present([answer.passed, answer.stored]),
      lines: measured.tests.filter(({ outcome }) => outcome !== "passed").map(({ name, label, note }) => ({ name: `${name} · ${label}`, text: note ?? "" })),
      link: to("tests"),
    },
    {
      id: "accuracy", question: "How accurate was it?", open: null, lines: [], link: to("measured"),
      texts: present([measureGlance(measured.accuracy), ...measured.accuracy.measures.map(({ test }) => test.note)]),
    },
    {
      id: "not-for", question: "What must I not use it for?", open: null, link: to("use"),
      texts: present(prohibitedUse.state === "absent" ? [prohibitedUse.sentence, allowedUse.state === "absent" ? null : ALLOWED_USE_TOO] : []),
      lines: [
        ...(prohibitedUse.state === "recorded" ? recorded(record, prohibitedUse.items) : allowedUse.state === "recorded" ? recorded(record, allowedUse.items) : []),
        ...otherProhibitedUse.flatMap(({ versions, items }) => items.map((item) => ({ name: otherVersionNote(versions), text: withoutReferences(plainText(item)) }))),
      ],
    },
    { id: "people", question: "Who made it, and who checked it?", open: null, texts: [...measured.people.sentences, NO_CHECKER], lines: [], link: to("people") },
    {
      id: "data", question: "Where would my data go?", open: null, lines: [], link: to("deployment"),
      texts: present([run.calculator ? null : NO_DATA, running.why, run.first.find(({ id }) => id === "real_use")?.text, run.runner.text]),
    },
    { id: "run", question: "Can I run it?", open: null, texts: present([use.answer, use.text]), lines: [], link: to("now") },
  ];
}
