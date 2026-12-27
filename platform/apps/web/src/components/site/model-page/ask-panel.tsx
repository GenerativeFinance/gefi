import type { ReactNode } from "react";
import { ASSISTANT_STATE } from "@/lib/m8/assistant-permissions";
import { EXAMPLE_LABEL, EXAMPLE_NOTE, EXAMPLE_STATES, exampleLinks, modelAnswers } from "@/lib/site/model-answers";
import { withoutReferences } from "@/lib/site/model-page-parts";
import type { ModelPageView } from "@/lib/site/model-page-view";
import { QUESTION_KIND_WORDS } from "@/lib/site/model-record";
import styles from "./ask.module.css";
import page_ from "./model-page.module.css";
import { AnswerState, PageLink } from "./pieces";
import { QuestionOrder } from "./role-order";

/** The example question of the model, what the record says to it, and where to read that. */
function ExampleQuestion({ page }: { page: ModelPageView }) {
  const { question, state, says } = page.asked;
  return <div className={styles.example} data-example-question={state}>
    <p className={styles.small}>{EXAMPLE_LABEL}</p>
    <h3>{question}</h3>
    <p><AnswerState state={state}>{EXAMPLE_STATES[state]}</AnswerState></p>
    <p>{says}</p>
    <ul aria-label="Where to read this">{exampleLinks(page).map(({ label, href }) => <li key={href}><PageLink className={page_.alone} href={href}>{label}</PageLink></li>)}</ul>
    <p className={styles.small}>{EXAMPLE_NOTE}</p>
  </div>;
}

/**
 * "Questions about this model": the example question that GeFi wrote, then fixed questions with answers copied from the record, each with a link to its part, then
 * the other questions on record. The children say what an assistant could use, on the page that shows it. The other page
 * links there.
 */
export function AskPanel({ page, children }: { page: ModelPageView; children?: ReactNode }) {
  const { question } = page.record, answers = modelAnswers(page);
  return <>
    <ExampleQuestion page={page} />
    <p><b>From this model’s record. Not an AI answer.</b> The answers to the questions below are copied from the parts of this page.</p>
    <p className={page_.small}>{ASSISTANT_STATE}</p>
    <QuestionOrder ids={answers.map(({ id }) => id)}>{answers.map(({ id, question: asked, open, texts, lines, link }) => <details key={id} className={`${page_.more} ${styles.question}`} data-question={id}>
      <summary>{asked}{open && <span className={styles.open}>{open}</span>}</summary>
      <div className={page_.moreBody}>
        {texts.map((text) => <p key={text}>{withoutReferences(text)}</p>)}
        {lines.length > 0 && <ul className={page_.list}>{lines.map(({ name, text }, at) => <li key={at}>{name && <b>{withoutReferences(name[0].toUpperCase() + name.slice(1))}{/[.?!]$/.test(name) ? " " : ": "}</b>}{text}</li>)}</ul>}
        <p>From: <PageLink className={page_.alone} href={link.href}>{link.label}</PageLink></p>
      </div>
    </details>)}</QuestionOrder>
    {question.state === "recorded" && question.others.length > 0 && <details className={page_.more}>
      <summary>Show {question.others.length === 1 ? "one other question" : `${question.others.length} other questions`} on record, without an answer here</summary>
      <ul className={page_.list}>{question.others.map(({ text, kind }) => <li key={text}>{withoutReferences(text)}<span className={page_.unit}>{QUESTION_KIND_WORDS[kind]}.</span></li>)}</ul>
    </details>}
    {children ? <div className={styles.assistant}>{children}</div>
      : <p>What an assistant could use for this model, and what it would never do, stands on <PageLink href={`/models/${page.record.slug}#assistant-heading`}>the workspace page of this model</PageLink>.</p>}
  </>;
}
