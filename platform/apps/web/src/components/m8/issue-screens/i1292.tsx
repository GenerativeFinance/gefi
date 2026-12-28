"use client";
// #1292 Run record with twelve evidence items and status labels
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1292.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return <>{v.hasAcc ? <span style={st.tinyNote}>Northwind Analytics (demo) · PRJ-014</span> : null}</>;
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>{v.pathT}</div>
        <h2 ref={v.hRef} tabIndex={-1} style={st.title}>
          Run record
        </h2>
        {v.hasAcc ? <p style={st.intro}>See where a result came from, what evidence was saved with it, and what is missing.</p> : null}
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Evidence items recorded" value={<>{v.evN} of 12</>} note="evidence-bundle.ts, items" />
          <Kpi label="Failed checks" value={v.kFail} note={v.kFailSub} />
          <Kpi label="Review status" value="Unreviewed" note="result.review" />
          <Kpi label="Result origin" value={v.kOrig} note={<>replayed: {v.kRep}</>} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Run</h3>
            </div>
            <div role="group" aria-label="Run" style={st.wrap8}>
              {(v.runs ?? []).map((o: Values, i0: number) => (
                <button
                  key={i0}
                  type="button"
                  aria-pressed={o?.on}
                  onClick={o?.go}
                  style={{
                    minHeight: "44px",
                    padding: "6px 14px",
                    borderRadius: "8px",
                    border: o?.bd,
                    background: o?.bg,
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "13px",
                    fontWeight: "600",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  {o?.t}
                </button>
              ))}
            </div>
            <p style={st.smallMuted}>{v.rl}</p>
            {v.newRun ? (
              <p
                id="new1292"
                tabIndex={-1}
                role="status"
                style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", borderLeft: "3px solid var(--prit)", paddingLeft: "10px" }}
              >
                {v.newT}
              </p>
            ) : null}
            <dl style={st.factList}>
              {(v.head ?? []).map((d: Values, i0: number) => (
                <div key={i0} style={st.factRow}>
                  <dt style={st.factLabel}>{d?.k}</dt>
                  <dd className={css.num} style={st.factValue}>
                    {d?.v}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Read the stored evidence</h3>
              </div>
              <p style={st.smallMuted}>Fetches the saved files and checks them against the receipt. It never starts a run.</p>
              <div style={st.row}>
                <button type="button" onClick={v.read} style={st.buttonPrimary}>
                  Read stored evidence
                </button>
              </div>
              {v.rdOk ? (
                <p role="status" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                  Checked. The output file matches receipt {v.rcp}. No run was requested.
                </p>
              ) : null}
              {v.rdBad ? (
                <div
                  role="alert"
                  style={{ border: "1px solid var(--bad)", borderRadius: "8px", padding: "12px", fontSize: "14px", lineHeight: "1.5" }}
                >
                  Check failed: the output file does not match its receipt. Its figures are withheld. Report {v.rcp} to A. Okafor.
                </div>
              ) : null}
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Run it again</h3>
              </div>
              <p style={st.smallMuted}>Creates a new run with the same inputs. It is not a reproduction, and this run stays unchanged.</p>
              {v.noDlg ? (
                <div style={st.row}>
                  <button type="button" onClick={v.ask} id="ask1292" style={st.button}>
                    Run again…
                  </button>
                </div>
              ) : null}
              {v.dlg ? (
                <div
                  role="group"
                  aria-labelledby="dlg1292"
                  onKeyDown={v.dlgKey}
                  style={{
                    border: "1px solid var(--control-border)",
                    borderRadius: "8px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                  }}
                >
                  <h4 id="dlg1292" tabIndex={-1} style={{ margin: "0", fontSize: "14px" }}>
                    Start a new run from {v.rid}?
                  </h4>
                  <p style={st.smallMuted}>It gets its own run ID and starts unreviewed.</p>
                  <div style={st.row}>
                    <button type="button" onClick={v.newGo} style={st.buttonPrimary}>
                      Start new run
                    </button>
                    <button type="button" onClick={v.cancel} style={st.button}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Twelve evidence items</h3>
            </div>
            <div role="group" aria-label="Show" style={st.wrap8}>
              {(v.filts ?? []).map((o: Values, i0: number) => (
                <button
                  key={i0}
                  type="button"
                  aria-pressed={o?.on}
                  onClick={o?.go}
                  style={{
                    minHeight: "44px",
                    padding: "6px 14px",
                    borderRadius: "8px",
                    border: o?.bd,
                    background: o?.bg,
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "13px",
                    fontWeight: "600",
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  {o?.t}
                </button>
              ))}
            </div>
            {v.noItems ? <p style={st.text}>No item has failed. “Not recorded” is not a failure: it means no record exists yet.</p> : null}
            <ul style={st.plainList}>
              {(v.items ?? []).map((i: Values, i0: number) => (
                <li key={i0} style={st.disclosure}>
                  <button type="button" id={i?.id} aria-expanded={i?.exp} onClick={i?.tog} style={st.disclosureButton}>
                    <span style={st.disclosureText}>
                      <span style={st.stackMin}>
                        <span style={st.strong14}>
                          {i?.n}. {i?.t}
                        </span>
                        <span style={st.tinyMutedAny}>{i?.v}</span>
                      </span>
                      <span style={{ fontSize: "13px", fontWeight: "600", color: i?.col }}>{i?.st}</span>
                    </span>
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 18 18"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ flex: "none", transform: `rotate(${i?.rot})` }}
                    >
                      <path d="M4 7l5 5 5-5" />
                    </svg>
                  </button>
                  {i?.open ? (
                    <div style={st.disclosureBody}>
                      <dl style={st.factList}>
                        {(i?.d ?? []).map((d: Values, i2: number) => (
                          <div key={i2} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Not recorded and failed are different</h3>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.box}>
                <span
                  className={css.num}
                  style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                >
                  Not recorded for this run
                </span>
                <p style={st.smallMuted}>No record exists yet. The item says what would supply it.</p>
              </div>
              <div style={st.box}>
                <span
                  className={css.num}
                  style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                >
                  Check failed
                </span>
                <p style={st.smallMuted}>A record exists and did not match. Its values are withheld.</p>
              </div>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Review</h3>
            </div>
            <div style={st.row}>
              <Link
                href="/issue-designs/1295"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  minHeight: "44px",
                  padding: "0 16px",
                  borderRadius: "8px",
                  fontSize: "14px",
                  fontWeight: "600",
                  textDecoration: "none",
                  border: "1px solid var(--control-border)",
                  color: "var(--tx)",
                }}
              >
                Open the independent review
              </Link>
              <button type="button" aria-disabled="true" aria-describedby="h1292" style={st.buttonHeld}>
                ⊘ Approve this run
              </button>
            </div>
            <p id="h1292" style={st.tinyMuted}>
              Unavailable here. A second person decides in Reviews.
            </p>
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" aria-pressed={v.altP} onClick={v.alt} style={st.choice}>
                Alter the stored output file: {v.altT}
              </button>
              <button type="button" onClick={v.rep} style={st.button}>
                Repeat the original request
              </button>
              <button type="button" onClick={v.revoke} style={st.button}>
                End access to PRJ-014
              </button>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you did in this demo</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.logNone ? <p style={st.smallMuted}>Nothing yet. Each action is listed here.</p> : null}
            <ul style={st.bulletList}>
              {(v.log ?? []).map((l: Values, i0: number) => (
                <li key={i0} className={css.num} style={st.anywhere}>
                  {l?.t}
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>New run, not a reproduction</h3>
          </div>
          <p style={st.lead}>
            RUN-2320 used the same inputs as RUN-2292. It has its own receipt and starts unreviewed. RUN-2292 is unchanged. This is a
            fixture; a mockup cannot prove that a run was created.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to RUN-2292
            </button>
          </div>
        </div>
      ) : null}
      {v.is?.empty ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ○
            </span>
            <h3 style={st.h18}>No run selected</h3>
          </div>
          <p style={st.lead}>
            Open a run from the run history on /workspace/models once #770 links it here, or use a link that includes project and run IDs.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Open run history
            </button>
          </div>
        </div>
      ) : null}
      {v.is?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Reading run RUN-2292</h3>
          </div>
          <p style={st.lead}>
            Reading manifest, attempts, receipts and artifact through /api/control. Items appear only after each response validates.
          </p>
          <div aria-hidden="true" style={st.skeleton92} />
          <div aria-hidden="true" style={st.skeleton76} />
          <div aria-hidden="true" style={st.skeleton84} />
          <div aria-hidden="true" style={st.skeleton60} />
        </div>
      ) : null}
      {v.is?.denied ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>Not found or not shared with you</h3>
          </div>
          <p style={st.lead}>
            A missing run and a run in a project you cannot open give the same answer. If your access ended, no stored value is shown here.
            Ask A. Okafor, the project owner.
          </p>
          <div>
            <button type="button" onClick={v.restore} style={st.buttonPrimaryBase}>
              Restore access (demo)
            </button>
          </div>
        </div>
      ) : null}
      {v.noAcc ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 ref={v.nRef} tabIndex={-1} style={st.h18}>
              Not found or not shared with you
            </h3>
          </div>
          <p style={st.lead}>
            A missing run and a run in a project you cannot open give the same answer. If your access ended, no stored value is shown here.
            Ask A. Okafor, the project owner.
          </p>
          <div>
            <button type="button" onClick={v.restore} style={st.buttonPrimaryBase}>
              Restore access (demo)
            </button>
          </div>
        </div>
      ) : null}
      {v.is?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>Stored result for a repeated request</h3>
          </div>
          <p style={st.lead}>
            The same request was sent twice, so the result came from storage. Nothing was calculated again, and the original warnings are
            kept.
          </p>
          <div>
            <button type="button" onClick={v.rep} style={st.buttonPrimaryBase}>
              View the stored run
            </button>
          </div>
        </div>
      ) : null}
      {v.is?.recovery ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ↺
            </span>
            <h3 style={st.h18}>This link is not valid</h3>
          </div>
          <p style={st.lead}>
            The run ID in the link is malformed (400 invalid_evidence_identity). Check the link or open the run from run history.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Open RUN-2292
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1292() {
  return <IssueScreen issue={1292} screen={Screen} context={Context} view={View} />;
}
