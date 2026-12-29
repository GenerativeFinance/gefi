"use client";
import { useEffect, useId, useRef, useState } from "react";
import { readerHasFocus } from "@/components/m8/focus-on-mount";
import { openingChoice, type ChartChoice } from "@/lib/site/model-chart";
import type { ChartProposal } from "@/lib/site/model-chart-request";
import { viewAnchor as anchor } from "@/lib/site/model-page-parts";
import { ChartFigure, type ChartEntry } from "./chart-figure";
import { ChartRequest } from "./chart-request";
import styles from "./chart.module.css";
import { Outcome } from "./pieces";

/** Below this width of the part the list of views is one menu, and a crowded drawing gives way to its table. `chart.module.css` holds the same width. */
const NARROW = 480;

/**
 * The ready views of a model: a list, or a menu on a phone, and the one view that is chosen. An address that ends with
 * the id of a view opens it. Without scripts the list leads to the views, which then all stand below each other.
 */
export function ChartViews({ model, entries, examples }: {
  model: string; entries: readonly ChartEntry[];
  /** Requests for "Ask for a chart" that work for this model. */
  examples: readonly string[];
}) {
  const root = useRef<HTMLDivElement>(null);
  const menu = useId();
  const [narrow, setNarrow] = useState(false);
  const [chosen, setChosen] = useState(entries[0].view.id);
  const [choices, setChoices] = useState<Readonly<Record<string, ChartChoice>>>({});
  // Which view a link leads to, and whether the link was in the address when the page came.
  const [lead, setLead] = useState<{ id: string; loaded: boolean } | null>(null);
  const [said, setSaid] = useState("");
  // The last drawing that a request asked for. Its number starts the figure again, so that it opens as a drawing or as a table.
  const [asked, setAsked] = useState<Readonly<{ id: string; show: ChartProposal["show"]; number: number }> | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => setNarrow(contentRect.width < NARROW));
    observer.observe(root.current!);
    const follow = (loaded: boolean) => {
      const found = entries.find(({ view }) => location.hash === `#${anchor(view.id)}`);
      if (!found) return;
      setChosen(found.view.id);
      setLead({ id: found.view.id, loaded });
    };
    follow(true);
    const changed = () => follow(false);
    window.addEventListener("hashchange", changed);
    return () => { observer.disconnect(); window.removeEventListener("hashchange", changed); };
  }, [entries]);
  useEffect(() => {
    if (!lead) return;
    const heading = document.getElementById(anchor(lead.id))!;
    if (lead.loaded) heading.scrollIntoView();
    if (!lead.loaded || !readerHasFocus()) heading.focus({ preventScroll: lead.loaded });
  }, [lead]);

  const open = (id: string) => {
    setChosen(id);
    window.history.replaceState(null, "", `#${anchor(id)}`);
  };
  const draw = ({ view, choice, show }: ChartProposal) => {
    setChoices((all) => ({ ...all, [view.id]: choice }));
    setAsked((last) => ({ id: view.id, show, number: (last?.number ?? 0) + 1 }));
    open(view.id);
    setSaid(`Now shown: ${view.title}`);
    setLead({ id: view.id, loaded: false });
  };
  return <div ref={root} className={styles.root} data-chart-model={model} data-narrow={narrow || undefined}>
    <p role="status" className={styles.unseen}>{said}</p>
    <ChartRequest entries={entries} examples={examples} onDraw={draw} />
    <div className={styles.layout} data-many={entries.length > 1 || undefined}>
      {entries.length > 1 && <div>
        <div className={styles.menu}>
          <label htmlFor={menu}>View</label>
          <select id={menu} value={chosen} onChange={({ target }) => {
            open(target.value);
            setSaid(`Now shown: ${entries.find(({ view }) => view.id === target.value)!.view.title}`);
          }}>
            {entries.map(({ view, outcome }) => <option key={view.id} value={view.id}>{view.title} ({outcome.toLowerCase()})</option>)}
          </select>
        </div>
        <ul className={styles.list} aria-label="Views">{entries.map(({ view, outcome }) => <li key={view.id}>
          <a href={`#${anchor(view.id)}`} aria-current={view.id === chosen || undefined} onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            open(view.id);
            setLead({ id: view.id, loaded: false });
          }}>{view.title}</a>
          <Outcome tone={view.test.outcome ?? "absent"}>{outcome}</Outcome>
        </li>)}</ul>
      </div>}
      <div className={styles.figures}>{entries.map((entry) => <div key={entry.view.id} className={styles.place} data-chosen={entry.view.id === chosen}>
        <ChartFigure key={asked?.id === entry.view.id ? asked.number : 0} asked={asked?.id === entry.view.id ? asked.show : null} model={model} entry={entry} anchor={anchor(entry.view.id)} narrow={narrow}
          choice={choices[entry.view.id] ?? openingChoice(entry.view)} onChoose={(choice) => setChoices((all) => ({ ...all, [entry.view.id]: choice }))} />
      </div>)}</div>
    </div>
  </div>;
}
