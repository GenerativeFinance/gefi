import { partAnchor, withoutReferences, type ModelPartId } from "@/lib/site/model-page-parts";
import type { ModelPageView } from "@/lib/site/model-page-view";
import { QUESTION_KIND_WORDS } from "@/lib/site/model-record";
import styles from "./model-page.module.css";

const QUESTIONS: readonly (readonly [string, ModelPartId])[] = [
  ["What does it need from me?", "inputs"],
  ["What do I get back?", "outputs"],
  ["How close were its results in a test?", "measured"],
  ["Which tests failed?", "tests"],
  ["What does it leave out?", "limits"],
  ["What can I do with it today?", "now"],
  ["Who works on it?", "people"],
];

/** "Questions about this model": fixed questions, each with a link to the part that answers it, then the other questions on record. */
export function AskPanel({ page }: { page: ModelPageView }) {
  const { question } = page.record;
  return <>
    <p className={styles.small}>From this model’s record. Not an AI answer. AI assistance is off.</p>
    <ul className={styles.plain}>{QUESTIONS.map(([text, part]) => <li key={part}><a className={styles.alone} href={`#${partAnchor(part)}`}>{text}</a></li>)}</ul>
    {question.state === "recorded" && question.others.length > 0 && <>
      <h3>Other questions on record</h3>
      <ul className={styles.list}>{question.others.map(({ text, kind }) => <li key={text}>{withoutReferences(text)}<span className={styles.unit}>{QUESTION_KIND_WORDS[kind]}.</span></li>)}</ul>
    </>}
  </>;
}
