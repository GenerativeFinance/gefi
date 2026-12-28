/**
 * One example question for each of the 92 models, written by GeFi, and what the record of that model says to it. Each was
 * checked against its model before it was published. The question shows what the model is meant for. Nothing is generated.
 *
 * Server only: the file holds the questions of all models. A page gets the entry of its own model through
 * `model-page-view.ts`. A browser component imports the types alone.
 */
import file from "./model-example-questions.json" with { type: "json" };
import { MODEL_PARTS, type ModelPartId } from "./model-page-parts.ts";

const STATES = ["answered", "partly", "not_yet"] as const;
/**
 * How far the record answers the question. It says nothing about the outcome of a test. The record includes the stored
 * files that the page links: an answer that stands only in such a file counts, and `says` then tells the reader so.
 */
export type ExampleState = (typeof STATES)[number];
export type ExampleQuestion = Readonly<{
  question: string;
  state: ExampleState;
  /** What the record says, in whole sentences and without a figure. The figures stand in the parts and the views. */
  says: string;
  /** The parts of the page that hold it. */
  parts: readonly ModelPartId[];
  /** The ids of the chart views of the same model that show it. */
  views: readonly string[];
}>;

const FIELDS = ["parts", "question", "says", "state", "views"];
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() === value && value.length > 0;
const isList = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isText) && new Set(value).size === value.length;

/** The entries of a file, by model id. A wrong entry stops the page, so that no half answer is shown. */
export function readExampleQuestions(source: unknown): ReadonlyMap<string, ExampleQuestion> {
  if (source === null || typeof source !== "object" || Array.isArray(source)) throw new Error("model_example_questions_shape");
  return new Map(Object.entries(source).map(([model, entry]: [string, unknown]) => {
    const wrong = (field: string) => new Error(`model_example_question_${field}:${model}`);
    if (!/^GF-M\d\d$/.test(model)) throw wrong("model");
    if (entry === null || typeof entry !== "object" || Object.keys(entry).sort().join() !== FIELDS.join()) throw wrong("fields");
    const { question, state, says, parts, views } = entry as Readonly<Record<string, unknown>>;
    if (!isText(question) || !/^[A-Z][^?]+\?$/.test(question)) throw wrong("question");
    if (!STATES.some((known) => known === state)) throw wrong("state");
    if (!isText(says) || !/^[A-Z].*\.$/.test(says) || /\d/.test(says)) throw wrong("says");
    if (!isList(parts) || parts.length === 0 || !parts.every((id) => MODEL_PARTS.some((part) => part.id === id))) throw wrong("parts");
    if (!isList(views)) throw wrong("views");
    return [model, { question, state: state as ExampleState, says, parts: parts as readonly ModelPartId[], views }];
  }));
}

const QUESTIONS = readExampleQuestions(file);
export const EXAMPLE_MODELS: readonly string[] = [...QUESTIONS.keys()];

export function exampleQuestionFor(model: string): ExampleQuestion {
  const found = QUESTIONS.get(model);
  if (!found) throw new Error(`model_example_question_missing:${model}`);
  return found;
}
