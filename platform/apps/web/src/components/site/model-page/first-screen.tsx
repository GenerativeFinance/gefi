import type { ReactNode } from "react";
import { INTENDED, type ModelPageView } from "@/lib/site/model-page-view";
import styles from "./model-page.module.css";
import { Outcome, PageLink } from "./pieces";

/**
 * What a visitor needs in the first minute: the question that the model answers, what comes out, whether it can be used
 * now, what the evidence says, and one main link. Both addresses of a model use it; each brings its own heading.
 */
export function FirstScreen({ page, heading, evidence, status, links }: {
  page: ModelPageView;
  /** The h1 and what stands around it. */
  heading: ReactNode;
  /** The label and the sentence of the evidence register, when the page prints them in its own form. */
  evidence?: ReactNode;
  /** A notice about something on this page that does not work now. */
  status?: ReactNode;
  /** More links beside the main one. */
  links?: ReactNode;
}) {
  const { lead, outputs, use, answer, main, other } = page;
  return <div className={styles.page} data-address={page.address} data-first-screen>
    <div>{heading}</div>
    <div>
      <p className={styles.lead} id={lead.kind === "summary" ? "what" : undefined}>{lead.text}</p>
      <div className={styles.under}>
        <p className={styles.note}>{lead.note}</p>
        {lead.whole && <details className={styles.more}><summary>Read the whole text</summary><p>{lead.whole}</p></details>}
        {lead.purpose && <details className={styles.more}><summary>Read the purpose on record</summary><p>{lead.purpose.text}</p><p className={styles.small}>{lead.purpose.note}</p></details>}
      </div>
      {page.summaryFirst && <p id="what" className={styles.designed}><b>What it is designed to do:</b> {page.summary} <span className={styles.small}>{INTENDED}</span></p>}
    </div>
    {status}
    <div className={styles.answers}>
      <div className={styles.answer} data-answer="outputs">
        <h2>What comes out</h2>
        {outputs.fields.length > 0 && <ul>{outputs.fields.map(({ label, unit }) => <li key={label}><span className={styles.strong}>{label}</span><span className={styles.unit}>{unit}</span></li>)}</ul>}
        {outputs.note && <p className={outputs.fields.length > 0 ? styles.small : undefined}>{outputs.note}</p>}
      </div>
      <div className={styles.answer} data-answer="use">
        <h2>Can I use it now?</h2>
        <p className={styles.strong}>{use.answer}</p>
        <p>{use.text}</p>
      </div>
      <div className={styles.answer} data-answer="evidence">
        <h2>What the evidence says</h2>
        {evidence ?? <><p><Outcome tone={answer.tone}>{answer.label}</Outcome></p><p>{answer.sentence}</p></>}
        <p className={styles.strong}>{answer.tests}</p>
        {answer.stored && <p>{answer.stored}</p>}
        {answer.passed && <p className={styles.small}>{answer.passed}</p>}
      </div>
    </div>
    <div className={styles.links}>
      <PageLink className="btn p" href={main.href}>{main.label}</PageLink>
      {links}
      <PageLink href={other.href}>{other.label}</PageLink>
    </div>
  </div>;
}
