"use client";
import Link from "next/link";
import { EXAMPLE_MARKS, LEARNING_PATHS, pathProgress, stepScope } from "@/lib/m8/learning-paths";
import { boardScreen, type BoardState } from "@/lib/m8/g09-decisions";
import { BoardStateNotice, BoardTiles } from "./g09-board";
import { ExactValuesChart, useBrowserOffline, usePageWasReloaded } from "./g09-client";
import { useWorkspace } from "./workspace-provider";
import styles from "./g09-board.module.css";

/**
 * G09-S12: paths over existing guides and references. Marks are the session-only "learning" markers the /learn page
 * keeps; nothing is saved to an account. Saved, pending, failed, two-device and content-changed states need a
 * progress service that does not exist, so they are reachable only as labelled demo states.
 */
export function LearningPaths({ demo }: { demo: BoardState | null }) {
  const screen = boardScreen("paths");
  const { moduleDrafts, keepModuleDraft } = useWorkspace();
  const scopes = moduleDrafts.filter((d) => d.kind === "learning").map((d) => d.scope);
  const p = pathProgress(scopes);
  const offline = useBrowserOffline();
  // After a real reload the marks from before are gone: the board's "Progress was not saved" state, live.
  const reloaded = usePageWasReloaded();
  const lostState = screen.states.find((s) => s.key === "lost")!;
  const mark = (scope: string, version: string) =>
    keepModuleDraft({ kind: "learning", scope, payload: { version, state: "Marked read by the user in this session; not a certificate or assessment" } });

  const live: BoardState =
    p.marked === 0 && reloaded
      ? { ...lostState, text: lostState.text.replace("0 of 5 steps", `0 of ${p.total} steps`) }
      : p.marked === 0
      ? { key: "fresh", label: "This session", tone: "info", title: "No steps marked in this session", text: `0 of ${p.total} steps are marked. Marks are kept in this browser’s memory only and a reload clears them; nothing is stored on a server, so there is no earlier history to bring back.`, task: "open any step and mark it read.", cta: "Start LP-01 at step 1" }
      : p.resume
        ? { ...screen.states[0], title: `Resume ${p.resume.path} at step ${p.resume.step}`, text: `You have marked ${p.paths.find((x) => x.id === p.resume!.path)!.marked} of ${p.resume.of} steps in “${p.paths.find((x) => x.id === p.resume!.path)!.title}”. Your marks are kept in this browser’s memory only. They are not saved to an account, and a mark is not an assessment or a certificate.`, cta: `Resume at step ${p.resume.step}` }
        : { key: "allread", label: "This session", tone: "ok", title: "Every step is marked read", text: "Both paths read “Path read”. That means you marked each step in this session. It is not a completion record, a grade or a certificate.", cta: "Open the guides" };
  const offlineState = screen.states.find((s) => s.key === "offline")!;
  const shown = demo ?? (offline ? offlineState : live);
  const resumeHref = p.resume?.href ?? "/learn";

  return (
    <div className="col" style={{ gap: 16 }}>
      <BoardStateNotice state={shown} demo={!!demo} testId="paths-state" href={demo ? undefined : resumeHref}>
        {demo && ["pending", "savefailed"].includes(demo.key) && (
          <Link className="btn s wrap" href="/learn/paths" style={{ alignSelf: "flex-start", minHeight: 44 }}>{demo.cta}</Link>
        )}
        {demo && ["pending", "savefailed"].includes(demo.key) && <p className="xs mu">No progress service exists, so trying again reads nothing and returns to this session’s marks.</p>}
      </BoardStateNotice>
      <BoardTiles
        label="Learning progress at a glance"
        tiles={[
          ["Resume", p.resume ? `${p.resume.path} · step ${p.resume.step} of ${p.resume.of}` : "Nothing left to resume"],
          ["Marked read", `${p.marked} of ${p.total} steps · this session only`],
          ["Paths started", `${p.started} of ${p.paths.length}`],
          ["Saved to your account", "No · not available"],
        ]}
      />
      {p.marked === 0 && !demo && (
        <div className="acts">
          <button type="button" className="btn wrap" style={{ minHeight: 44 }} onClick={() => EXAMPLE_MARKS.forEach((s) => mark(stepScope(s), LEARNING_PATHS[0].writtenFor))}>
            Mark the example steps (LP-01 steps 1 and 2, demo)
          </button>
        </div>
      )}
      <section className="col" aria-labelledby="lp-cards">
        <h2 className="b" id="lp-cards">Paths</h2>
        <div className="g3">
          {p.paths.map((path) => (
            <article className="card col" key={path.id} data-testid={`path-${path.id}`}>
              <h3 className="b sm">{path.id} · {path.title}</h3>
              <span className={`chip ${path.marked ? "inf" : "ol"}`} style={{ alignSelf: "flex-start" }}>{path.status}</span>
              <dl className="kvs sm">
                <dt>For</dt><dd>{path.audience}</dd>
                <dt>Written for</dt><dd>{path.writtenFor}</dd>
                <dt>Before you start</dt><dd>{path.before}</dd>
                <dt>Next step</dt><dd>{path.next ? `${path.next.n} · ${path.next.title}` : "None · every step marked"}</dd>
              </dl>
              {path.next ? (
                <Link className="btn p wrap" style={{ minHeight: 44 }} href={path.next.href} aria-label={`${path.marked ? "Resume" : "Start"} at step ${path.next.n}, ${path.id}`}>
                  {path.marked ? "Resume" : "Start"} at step {path.next.n}
                </Link>
              ) : <p className="sm mu">Path read. It is not an assessment, a completion record or a certificate.</p>}
            </article>
          ))}
        </div>
      </section>
      <ExactValuesChart
        testId="paths-chart"
        title="Steps marked read, by path"
        period="This session"
        labels={p.paths.map((x) => x.id)}
        series={[{ name: "Marked read", values: p.paths.map((x) => x.marked) }, { name: "Steps in path", values: p.paths.map((x) => x.total) }]}
        format={(n) => String(n)}
        note={`${p.paths.map((x) => `${x.id} has ${x.marked} of its ${x.total} steps marked read`).join("; ")}. Together ${p.marked} of ${p.total} steps (${p.share}%).`}
      />
      <div className="tw" role="region" tabIndex={0} aria-labelledby="lp-steps-cap" data-testid="paths-steps">
        <table className={`tbl fit ${styles.stack}`}>
          <caption id="lp-steps-cap" className={styles.caption}>Steps</caption>
          <thead><tr><th scope="col">Path · step</th><th scope="col">Content</th><th scope="col">Kind</th><th scope="col">Marked read</th><th scope="col">Action</th></tr></thead>
          <tbody>
            {p.paths.flatMap((path) =>
              path.steps.map((s) => (
                <tr key={`${path.id}-${s.n}`} data-testid={`step-${path.id}-${s.n}`}>
                  <th scope="row">{path.id} · {s.n}</th>
                  <td data-label="Content">{s.title}</td>
                  <td data-label="Kind">{s.kind}</td>
                  <td data-label="Marked read">{s.marked ? "Yes · this session" : path.next?.n === s.n ? "No · next step" : "No"}</td>
                  <td data-label="Action">
                    <div className={styles.actionsCol}>
                      <Link className="btn s wrap" href={s.href} aria-label={`Open step ${s.n}, ${path.id}`}>Open step</Link>
                      {!s.marked && (
                        <button type="button" className="btn s wrap" aria-label={`Mark step ${s.n} of ${path.id} read in this session`} onClick={() => mark(s.scope, path.writtenFor)}>
                          Mark read in this session
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <p className="xs mu">
        A mark records only that you marked the step. It is not an assessment, course completion or certificate. Marks
        made here and with “Mark read in this session” on the learn page are the same session-only markers.
      </p>
    </div>
  );
}

/** On /learn: where an open reference sits in a path, and its session-only read marker. */
export function ReferencePathStep({ docId }: { docId: string }) {
  const { moduleDrafts, keepModuleDraft } = useWorkspace();
  const scope = `doc:${docId}`;
  const placements = LEARNING_PATHS.flatMap((path) =>
    path.steps.map((s, i) => ({ path, n: i + 1, s })).filter((x) => x.s.kind === "doc" && x.s.id === docId),
  );
  if (!placements.length) return null;
  const marked = moduleDrafts.some((d) => d.kind === "learning" && d.scope === scope);
  const { path, n } = placements[0];
  return (
    <div className="col" style={{ gap: 6 }} data-testid="reference-path-step">
      <p className="sm">
        Step {n} of {path.steps.length} in <Link href="/learn/paths">{path.id} · {path.title}</Link>.
      </p>
      {marked ? (
        <p className="sm" role="status">Marked read in this session. It is kept in this browser&apos;s memory only and is cleared by a refresh.</p>
      ) : (
        <button type="button" className="btn wrap" style={{ alignSelf: "flex-start", minHeight: 44 }}
          onClick={() => keepModuleDraft({ kind: "learning", scope, payload: { version: path.writtenFor, state: "Marked read by the user in this session; not a certificate or assessment" } })}>
          Mark read in this session
        </button>
      )}
      <p className="xs mu">A read mark is not an assessment, course completion or certificate.</p>
    </div>
  );
}
