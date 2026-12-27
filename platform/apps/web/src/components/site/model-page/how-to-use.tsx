import { EXAMPLE_ANCHOR, partAnchor } from "@/lib/site/model-page-parts";
import type { ModelPageView } from "@/lib/site/model-page-view";
import { otherVersionNote } from "@/lib/site/model-record";
import styles from "./model-page.module.css";
import { PageLink } from "./pieces";
import { RecordedList } from "./recorded-list";

/** "How to use it": the steps a reader can take today, then the uses that the files allow and forbid. */
export function HowToUse({ page }: { page: ModelPageView }) {
  const { record, views, main, measured } = page;
  const unclear = measured.tests.some(({ outcome }) => outcome === "failed" || outcome === "inconclusive");
  return <>
    <ol className={styles.list}>
      {main.kind === "calculator" && <li>For figures of your own, <PageLink href={main.href}>open the public calculator</PageLink>. It is a separate calculation.</li>}
      {record.example.state === "recorded" && <li><a href={`#${EXAMPLE_ANCHOR}`}>Read the worked example</a>. It shows one case from the first number to the result.</li>}
      <li>{record.inputs.state === "absent" ? <><a href={`#${partAnchor("method")}`}>Read how it works</a>.</>
        : <><a href={`#${partAnchor("inputs")}`}>Compare what goes in</a> with the data you have.</>}</li>
      {views.length > 0 && <li><a href={`#${partAnchor("charts")}`}>Look at the recorded results</a>{unclear && ", also where a test failed or gave no clear answer"}.</li>}
      <li><a href={`#${partAnchor("limits")}`}>Read the limits</a> before you quote a figure from this page.</li>
    </ol>
    <h3>Allowed use on record</h3>
    {record.allowedUse.state === "absent" ? <p>{record.allowedUse.sentence}</p> : <RecordedList record={record} items={record.allowedUse.items} />}
    <h3>What it must not be used for</h3>
    {record.prohibitedUse.state === "absent" ? <p>{record.prohibitedUse.sentence} {record.allowedUse.state === "absent" ? <a href={`#${partAnchor("limits")}`}>Read the limits.</a> : "The allowed use above can also say what is ruled out, so read all of it."}</p> : <RecordedList record={record} items={record.prohibitedUse.items} />}
    {record.otherProhibitedUse.map(({ versions, items }) => <div key={versions[0]} className={styles.moreBody}><p>{otherVersionNote(versions)}</p><RecordedList record={record} items={items} /></div>)}
  </>;
}
