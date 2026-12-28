import type { MeasureSet } from "@/lib/site/model-measure";
import { measureGlance } from "@/lib/site/model-measure";
import { asSentence, partAnchor, partTitle } from "@/lib/site/model-page-parts";
import type { ModelPageView } from "@/lib/site/model-page-view";
import { MEASURE_TITLES, measuredAnchor } from "./measured";
import measure from "./measure.module.css";
import styles from "./model-page.module.css";
import { PageLink } from "./pieces";

/** The recorded sentences on what the outcomes of a set say, once each. "Passed" alone would hide that a simple comparison did better. */
const outcomeNotes = (set: MeasureSet): readonly string[] => [...new Set(set.measures.flatMap(({ test }) => test.note ?? []))];

/** "At a glance": what is on record today in five rows, each with a link to the part that explains it. */
export function Glance({ page }: { page: ModelPageView }) {
  const { outputs, measured } = page;
  const ofSet = (set: MeasureSet) => ({
    title: MEASURE_TITLES[set.kind], today: measureGlance(set), more: set.kind === "speed" ? [] : outcomeNotes(set),
    link: { label: `${partTitle("measured")}: ${MEASURE_TITLES[set.kind].toLowerCase()}`, href: `#${measuredAnchor(set.kind)}` },
  });
  const rows = [
    {
      title: "What it outputs", today: outputs.fields.length > 0 ? outputs.fields.map(({ label }) => asSentence(label)).join(" ") : outputs.note!, more: [],
      link: { label: partTitle("outputs"), href: `#${partAnchor("outputs")}` },
    },
    ofSet(measured.accuracy), ofSet(measured.portfolio), ofSet(measured.speed),
    { title: "Contributors and ratings", today: measured.people.sentences.join(" "), more: [], link: { label: partTitle("people"), href: `#${partAnchor("people")}` } },
  ];
  return <>
    <p className={styles.small}>Each part is shown only as far as it was measured. “Not measured” is a fact about this model, not a gap in the page.</p>
    <ul className={measure.glance}>{rows.map(({ title, today, more, link }) => <li key={title} data-glance={title}>
      <h3>{title}</h3>
      <div><p>{today}</p>{more.map((note) => <p key={note} className={styles.small}>{note}</p>)}</div>
      <PageLink className={styles.alone} href={link.href}>{link.label}</PageLink>
    </li>)}</ul>
  </>;
}
