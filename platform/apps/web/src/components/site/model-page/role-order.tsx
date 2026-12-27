"use client";
import { useEffect, useId, useRef, useSyncExternalStore, type ReactElement } from "react";
import { OnThisPage } from "@/components/m8/on-this-page";
import { partAnchor, type ModelPartId } from "@/lib/site/model-page-parts";
import { ROLES, ROLE_PARAMETER, inOrder, roleOf, type RoleView } from "@/lib/site/model-roles";
import styles from "./ask.module.css";
import list from "./role-order.module.css";

type PartEntry = Readonly<{ id: ModelPartId; title: string }>;

/* The choice stands in the address and nowhere else, so a link carries it and a reload keeps it. */
const readers = new Set<() => void>();
function follow(changed: () => void) {
  readers.add(changed);
  window.addEventListener("popstate", changed);
  return () => { readers.delete(changed); window.removeEventListener("popstate", changed); };
}
const inAddress = () => new URLSearchParams(window.location.search).get(ROLE_PARAMETER);
/** The role that the address names. The server and the first drawing in the browser show the standard order. */
const useRole = (): RoleView => roleOf(useSyncExternalStore(follow, inAddress, () => null));
function choose(id: string) {
  const address = new URL(window.location.href);
  if (id === ROLES[0].id) address.searchParams.delete(ROLE_PARAMETER);
  else address.searchParams.set(ROLE_PARAMETER, id);
  window.history.replaceState(null, "", address);
  readers.forEach((changed) => changed());
}

/**
 * "Reading this as", the list of links and the parts of a model page. The finished parts are the children, in the order
 * `parts`, then `fixed`: the place of a child says which part it is, because a browser component gets most children as
 * references without a key. A role moves the parts themselves, so the order in the page, for the keyboard and for the eye
 * stay one, and a part keeps what a reader has opened or chosen in it.
 */
export function RoleOrder({ parts, fixed, children }: {
  /** The parts whose order may change. */
  parts: readonly PartEntry[];
  /** The parts that always stand last. */
  fixed: readonly PartEntry[];
  children: readonly ReactElement[];
}) {
  const role = useRole(), heading = useId();
  const reasons = new Map(role.key);
  const shown = [...inOrder(parts, role.key.map(([id]) => id)), ...fixed];
  const places = [...parts, ...fixed];
  // An address with a role and a part: the parts have moved since the browser went there. A choice does not move the page.
  const chosen = useRef(false);
  useEffect(() => {
    if (!chosen.current && role.key.length > 0 && location.hash.length > 1) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }, [role]);
  const pick = (id: string) => { chosen.current = true; choose(id); };
  return <>
    <section className={styles.roles} aria-labelledby={heading} data-reading-as={role.id}>
      <p id={heading} className={styles.title}>Reading this as</p>
      <div role="group" aria-labelledby={heading} className={styles.choices}>
        {ROLES.map(({ id, label }) => <button key={id} type="button" aria-pressed={id === role.id} onClick={() => pick(id)}>{label}</button>)}
      </div>
      <div className={styles.menu}>
        <select aria-labelledby={heading} value={role.id} onChange={({ target }) => pick(target.value)}>{ROLES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select>
      </div>
      <p role="status">Reading as {role.label}: {role.focus}{role.key.length > 0 && ` The ${role.key.length} key parts stand first.`}</p>
      <p className={styles.small}>Every choice shows the same parts, figures and limits. Only the order and the marks change.</p>
    </section>
    <div className={list.list}><OnThisPage sections={shown.map(({ id, title }) => [partAnchor(id), reasons.has(id) ? `${title} (key)` : title] as const)} /></div>
    {shown.map(({ id }) => <div key={id} className={styles.place} data-place={id}>
      {reasons.has(id) && <p className={styles.mark} data-key-part><b>Key part.</b> {reasons.get(id)}</p>}
      {children[places.findIndex((part) => part.id === id)]}
    </div>)}
  </>;
}

/** The fixed questions, with the first ones of the role in front. `ids` names the children by their place. */
export function QuestionOrder({ ids, children }: { ids: readonly string[]; children: readonly ReactElement[] }) {
  const { questions } = useRole();
  return <div className={styles.questions}>{inOrder(ids.map((id, at) => ({ id, at })), questions).map(({ id, at }) => <div key={id}>{children[at]}</div>)}</div>;
}
