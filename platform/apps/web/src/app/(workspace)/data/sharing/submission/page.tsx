import Link from "next/link";
import { FocusOnMount } from "@/components/m8/focus-on-mount";
import { Shell } from "@/components/m8/shell";
import { StatePanel } from "@/components/m8/state-panel";
import tableStyles from "@/components/m8/dataset-versions.module.css";
import styles from "@/components/m8/submission-answers.module.css";
import { SHARING_CONTEXT } from "@/lib/m8/provider-sharing";
import { REVIEW_LINKS } from "@/lib/m8/sharing-review";
import { SUBMISSION_ANSWERS, SUBMISSION_CONTEXT, answerFor, answerHref, writeLabel } from "@/lib/m8/submission-answers";

export const metadata = { title: "What the service answered — GeFi" };

const COLUMNS = ["Service answer", "Write that refused", "Plain meaning", "What is kept", "What to do next"] as const;
// Codes break at underscores: a zero-width break opportunity after each one.
const breakable = (code: string) => code.split("_").flatMap((part, i) => (i ? [<wbr key={i} />, `_${part}`] : [part]));

// Design source: G03-S12 "What the service answered" (#100, #85). No provider write route exists, so nothing has
// been sent: every answer is a worked example, selected with ?answer=. Server-rendered; a small client helper moves
// focus to the selected answer's heading.
export default async function SubmissionAnswersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const dataset = typeof params.dataset === "string" ? params.dataset : SHARING_CONTEXT.datasetId;
  const asked = params.answer;
  const answer = answerFor(asked);
  return (
    <Shell project="Atlas Runway Plan" active="data" crumbs={["Data", "Sharing method", "Submission answers"]} role="Data provider">
      <div className="ph">
        <div>
          <h1 id="h-submission" tabIndex={-1}>What the service answered</h1>
          <p>
            A submission is three writes in order: the dataset, its terms, then the version. Each can be refused for its
            own reason. Each answer says which write stopped, why, what was kept, and the one thing to do next.
          </p>
        </div>
      </div>
      {dataset !== SHARING_CONTEXT.datasetId ? (
        <StatePanel title="Dataset not found" tone="warning" action={{ href: REVIEW_LINKS.self, label: "Back to save and review" }}>
          <p><span className="mono">{dataset}</span> has no submission in this browser. Nothing was looked up on a service.</p>
        </StatePanel>
      ) : (
        <>
          <p className="sm mu"><span className={`mono ${styles.wrap}`}>{SUBMISSION_CONTEXT}</span></p>
          <section className="st warn" aria-labelledby="h-submission-none">
            <h2 id="h-submission-none" className="sm b">Nothing has been sent</h2>
            <p>
              GeFi cannot receive provider submissions yet, so the service has not answered anything about your data.
              Every answer below is a worked example of what a submission can receive, so you know what each would mean
              before the action exists.
            </p>
          </section>

          <section className="col" aria-labelledby="h-submission-answers">
            <h2 id="h-submission-answers" className="sm b">Every answer a submission can receive</h2>
            <div className="tw" role="region" tabIndex={0} aria-label="Write answers and recoveries">
              <table className={`tbl sm ${tableStyles.stack}`}>
                <thead>
                  <tr>{COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}<th scope="col">Show</th></tr>
                </thead>
                <tbody>
                  {SUBMISSION_ANSWERS.map((a) => (
                    <tr key={a.key}>
                      <th scope="row" className={styles.wrap}>
                        {a.label}
                        <br />
                        {a.code ? <code className={styles.code}>{breakable(a.code)}</code>
                          : <span className="xs mu">{a.notServiceAnswer ? "Not a service answer" : "Acknowledgement"}</span>}
                      </th>
                      <td data-label={COLUMNS[1]}><span className="mono">{writeLabel(a)}</span></td>
                      <td data-label={COLUMNS[2]} className={styles.wrap}>{a.meaning}</td>
                      <td data-label={COLUMNS[3]} className={styles.wrap}>{a.kept}</td>
                      <td data-label={COLUMNS[4]} className={styles.wrap}>{a.cta.label}</td>
                      <td data-label="Show">
                        <Link prefetch={false} scroll={false} className={`btn s ${styles.action}`} href={answerHref(a.key)}
                          aria-current={answer?.key === a.key ? "true" : undefined}>
                          Show “{a.label}”
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {answer ? (
            <section className="card col" aria-labelledby="answer" role={answer.tone}>
              <FocusOnMount key={answer.key} id="answer" />
              <p className="xs mu">Worked example · {answer.notServiceAnswer ? "not a service answer" : answer.code ? "refusal" : "acknowledgement"}</p>
              <h2 id="answer" tabIndex={-1} className="b">{answer.heading}</h2>
              {answer.code && <p className="sm">Answer: <code className={styles.code}>{breakable(answer.code)}</code></p>}
              <p className="sm">{answer.message}</p>
              <p className="sm mu">You can still: keep your draft, which stays in this browser, and read every answer above.</p>
              <div className="row">
                <Link prefetch={false} className={`btn p ${styles.action}`} href={answer.cta.href}>{answer.cta.label}</Link>
              </div>
            </section>
          ) : asked !== undefined ? (
            <section className="card col" role="alert" aria-labelledby="answer">
              <FocusOnMount key="unavailable" id="answer" />
              <h2 id="answer" tabIndex={-1} className="b">Answer unavailable</h2>
              <p className="sm">
                The address named an answer this page does not have. Choose one of: {SUBMISSION_ANSWERS.map((a) => a.label).join(", ")}.
              </p>
            </section>
          ) : null}
        </>
      )}
    </Shell>
  );
}
