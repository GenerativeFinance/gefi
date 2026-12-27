import Link from "next/link";
import { useId, type ReactNode } from "react";
import type { ChipTone } from "@/lib/site/model-evidence";
import type { ExampleState } from "@/lib/site/model-example-questions";
import { TONE_ICONS, VALUE_LENGTH, partAnchor, partTitle, shortValue, type ModelPartId } from "@/lib/site/model-page-parts";
import styles from "./model-page.module.css";

/** One part of a model page. Its heading takes the focus when a link such as one in "On this page" leads to it. */
export function Part({ id, children }: { id: ModelPartId; children: ReactNode }) {
  const own = id === "own" || id === "technical";
  return <section className={own ? styles.group : styles.part} aria-labelledby={partAnchor(id)} data-part={id}>
    <h2 id={partAnchor(id)} tabIndex={-1}>{partTitle(id)}</h2>
    {children}
  </section>;
}

/** An outcome or an evidence label. The words say it; the icon, the border and the colour repeat it. "absent" is the look of a missing outcome. */
export function Outcome({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return <span className={styles.outcome} data-tone={tone}>
    <Icon path={TONE_ICONS[tone]} />
    <span>{children}</span>
  </span>;
}
const Icon = ({ path }: { path: string }) => <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;

const STATE_ICONS: Readonly<Record<ExampleState, string>> = { answered: TONE_ICONS.passed, partly: `${TONE_ICONS.not_run}M8 2.5v11`, not_yet: TONE_ICONS.not_run };
/** How far the record answers the example question. It looks like an outcome but has no colour, because it says nothing about a test. */
export function AnswerState({ state, children }: { state: ExampleState; children: ReactNode }) {
  return <span className={styles.outcome} data-answer-found={state}><Icon path={STATE_ICONS[state]} /><span>{children}</span></span>;
}

/**
 * One recorded value. A long decimal is cut and never rounded; the switch of `LongValues` around it shows every digit.
 * Another long number, such as a fraction, may go over several lines. A word may not.
 */
export function RecordedValue({ text }: { text: string }) {
  const short = shortValue(text);
  if (short !== null) return <><span className={styles.short}>{short}</span><span className={`${styles.whole} ${styles.digits}`}>{text}</span></>;
  return text.length > VALUE_LENGTH && /\d/.test(text) ? <span className={styles.digits}>{text}</span> : text;
}

/** Puts one switch above a table or a list whose `texts` hold a long number. It needs no script. */
export function LongValues({ texts, children }: { texts: readonly (string | null)[]; children: ReactNode }) {
  const id = useId();
  if (!texts.some((text) => text !== null && shortValue(text) !== null)) return children;
  return <div className={styles.values}>
    <input id={id} type="checkbox" /><label htmlFor={id}>Show every recorded digit. A number that ends in “…” is cut, not rounded.</label>
    <div>{children}</div>
  </div>;
}

/** A link inside the page or to another page. A plain link inside the page also moves the focus to its heading. */
export function PageLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return href.startsWith("#") ? <a className={className} href={href}>{children}</a> : <Link className={className} href={href}>{children}</Link>;
}

/** A link to a committed file. Its words say that it leaves this site. */
export function SourceLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return <a className={className} href={href}>{children} on GitHub</a>;
}
