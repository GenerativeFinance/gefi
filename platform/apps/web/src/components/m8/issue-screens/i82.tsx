"use client";
// #82 Resume a saved runway scenario and compare a draft with its last durable run
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i82.mjs";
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
        <div style={st.tinyNote}>/models</div>
        <h2 ref={v.hRef} tabIndex={-1} style={st.title}>
          {v.h1T}
        </h2>
        {v.hasAcc ? (
          <p style={st.intro}>Move one payment, run the draft and compare it with the last stored result. Stored runs never change.</p>
        ) : null}
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Last stored closing cash" value={<>USD {v.stC}</>} note={<>{v.stId}.closing_cash; recorded</>} />
          <Kpi label="Full months of runway" value={v.stM} note={<>{v.stId}.runway_full_months</>} />
          <Kpi label="First month below zero" value={v.stF} note={<>{v.stId}.first_negative_month</>} />
          <Kpi label="Draft" value={v.drK} note={v.drSub} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Scenario</h3>
            </div>
            <div role="group" aria-label="Scenario" style={st.wrap8}>
              {(v.scs ?? []).map((o: Values, i0: number) => (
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
            <p style={st.smallMuted}>{v.scText}</p>
          </section>
          {v.canRun ? (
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
                  <h3 style={st.h15}>Payment date</h3>
                </div>
                <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                  The saved scenario pays USD 300,000 for equipment in July 2028. Move it and see what changes.
                </p>
                <label style={st.fieldLabel}>
                  Equipment payment month
                  <select id="pay82" value={v.pay} onChange={v.setPay} aria-describedby="d82" style={st.input}>
                    {(v.months ?? []).map((m: Values, i0: number) => (
                      <option key={i0} value={m?.v}>
                        {m?.t}
                      </option>
                    ))}
                  </select>
                </label>
                <p id="d82" className={css.num} style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                  {v.diff}
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.run} style={st.buttonPrimary}>
                    Run draft
                  </button>
                  {v.dirty ? (
                    <button type="button" onClick={v.discard} style={st.button}>
                      Discard change
                    </button>
                  ) : null}
                </div>
                {v.msg ? (
                  <p
                    tabIndex={-1}
                    id="msg82"
                    role="status"
                    style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", borderLeft: "3px solid var(--prit)", paddingLeft: "10px" }}
                  >
                    {v.msg}
                  </p>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Warnings kept with {v.stId}</h3>
                </div>
                <ul style={st.bulletList}>
                  <li>Caller-supplied inputs only</li>
                  <li>{v.warn2}</li>
                </ul>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-start" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      fontSize: "11px",
                      fontWeight: "700",
                      letterSpacing: ".04em",
                      padding: "2px 8px",
                      borderRadius: "99px",
                      background: "var(--poks)",
                      color: "var(--pok)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    ■ RECORDED
                  </span>
                  <p style={st.tinyMutedText}>They stay with the run after a reload. A new run has its own warnings.</p>
                </div>
              </section>
            </div>
          ) : null}
          {v.canRun ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Compare stored runs</h3>
              </div>
              {v.dirty ? (
                <p role="status" style={{ margin: "0", fontSize: "13px", fontWeight: "600", lineHeight: "1.5", color: "var(--wa)" }}>
                  The draft has not been run, so it has no result or line below.
                </p>
              ) : null}
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Closing cash and runway, in USD</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("28%")}>
                        Scenario
                      </th>
                      <th scope="col" style={st.columnHead("16%")}>
                        Run
                      </th>
                      <th scope="col" style={st.columnHead("22%")}>
                        Closing cash, Dec 2028
                      </th>
                      <th scope="col" style={st.columnHead("20%")}>
                        First month below zero
                      </th>
                      <th scope="col" style={st.columnHead("14%")}>
                        Full months
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.runs ?? []).map((r: Values, i0: number) => (
                      <tr key={i0}>
                        <th scope="row" style={st.cellHead}>
                          {r?.n}
                        </th>
                        <td className={css.num} style={st.cell}>
                          {r?.id}
                        </td>
                        <td className={css.num} style={st.cell}>
                          {r?.c}
                        </td>
                        <td className={css.num} style={st.cell}>
                          {r?.f}
                        </td>
                        <td className={css.num} style={st.cell}>
                          {r?.m}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {v.narrow ? (
                <div style={st.stack8}>
                  <div style={st.strong14}>Closing cash and runway, in USD</div>
                  <ul style={st.plainList}>
                    {(v.runs ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.n}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Run</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.id}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Closing cash, Dec 2028</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>First month below zero</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.f}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Full months</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.m}
                            </dd>
                          </div>
                        </dl>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div role="img" aria-label={v.chartAlt} style={st.stack6}>
                <div
                  style={{
                    position: "relative",
                    height: "200px",
                    border: "1px solid var(--ln)",
                    borderRadius: "8px",
                    background: "var(--bg)",
                    overflow: "hidden",
                  }}
                >
                  <svg
                    aria-hidden="true"
                    width="100%"
                    height="100%"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    fill="none"
                    style={{ display: "block" }}
                  >
                    <line x1="0" x2="100" y1={v.zy} y2={v.zy} stroke="var(--mu)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                    <polyline points={v.pB} stroke="var(--tx)" strokeWidth="2.5" strokeDasharray="0" vectorEffect="non-scaling-stroke" />
                    <polyline points={v.pS} stroke="var(--wa)" strokeWidth="2.5" strokeDasharray="8 5" vectorEffect="non-scaling-stroke" />
                    <polyline
                      points={v.pN}
                      stroke="var(--prit)"
                      strokeWidth="2.5"
                      strokeDasharray="2 4"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  <span style={{ position: "absolute", left: "8px", top: v.zt, fontSize: "12px", lineHeight: "16px", color: "var(--mu)" }}>
                    Zero cash
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                  <span>Jan 2027</span>
                  <span>Month-end cash, USD</span>
                  <span>Dec 2028</span>
                </div>
              </div>
              <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                  <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                    <line x1="0" x2="34" y1="3" y2="3" stroke="var(--tx)" strokeWidth="3" strokeDasharray="0" />
                  </svg>
                  <span className={css.num}>Baseline, RUN-2291</span>
                </li>
                <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                  <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                    <line x1="0" x2="34" y1="3" y2="3" stroke="var(--wa)" strokeWidth="3" strokeDasharray="8 5" />
                  </svg>
                  <span className={css.num}>July 2028 payment, RUN-2310</span>
                </li>
                {v.hasN ? (
                  <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                    <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                      <line x1="0" x2="34" y1="3" y2="3" stroke="var(--prit)" strokeWidth="3" strokeDasharray="2 4" />
                    </svg>
                    <span className={css.num}>{v.newLeg}</span>
                  </li>
                ) : null}
              </ul>
              <p style={st.text}>{v.cmp}</p>
            </section>
          ) : null}
          {v.noRun ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>GF-M64 cannot run here</h3>
              </div>
              <p style={st.text}>
                The catalogue lists it, but no version is activated for PRJ-014 and its registered experiment failed. There is no run
                control because no run is possible.
              </p>
              <div style={st.row}>
                <Link
                  href="/issue-designs/1280"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    minHeight: "44px",
                    padding: "0 16px",
                    borderRadius: "8px",
                    fontSize: "14px",
                    fontWeight: "600",
                    textDecoration: "none",
                    background: "var(--prit)",
                    color: "var(--bg)",
                  }}
                >
                  See its evidence
                </Link>
                <button type="button" onClick={v.toEq} style={st.button}>
                  Back to the saved scenario
                </button>
              </div>
            </section>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Outside the pilot</h3>
            </div>
            <div style={st.row}>
              <button type="button" aria-disabled="true" aria-describedby="h82" style={st.buttonHeld}>
                ⊘ Compare all scenarios
              </button>
            </div>
            <p id="h82" style={st.tinyMuted}>
              Unavailable. Advanced comparisons stay out of pilot navigation.
            </p>
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" onClick={v.reload} style={st.button}>
                Reload the page
              </button>
              <button type="button" onClick={v.again} style={st.button}>
                Send the last request again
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
            <h3 style={st.h18}>RUN-2311 stored beside RUN-2310</h3>
          </div>
          <p style={st.lead}>
            Moving the equipment payment from July to October 2028 moves the first month below zero from July to August 2028. Closing cash
            is the same. This is a fixture; a mockup cannot prove that a run was stored.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Compare the runs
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
            <h3 style={st.h18}>No saved scenarios in PRJ-014</h3>
          </div>
          <p style={st.lead}>MDL-0007 v1.3 has no stored scenario or run yet. Add a scenario from ASM-0007 v4 to start a run history.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Add scenario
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
            <h3 style={st.h18}>Reopening Downside scenario</h3>
          </div>
          <p style={st.lead}>
            Loading MDL-0007 v1.3, ASM-0007 v4 and run history for PRJ-014. Previous figures are not shown until every response validates.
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
            <h3 style={st.h18}>Your access to PRJ-014 has ended</h3>
          </div>
          <p style={st.lead}>
            Your access was removed or expired, so no scenario, run or warning is shown. Ask A. Okafor, the project owner, to restore it. A
            scenario that does not exist shows “Not found” instead.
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
              Your access has ended
            </h3>
          </div>
          <p style={st.lead}>
            Your access was removed or expired, so no scenario, run or warning is shown. Ask A. Okafor, the project owner, to restore it. A
            scenario that does not exist shows “Not found” instead.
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
            <h3 style={st.h18}>Your draft has not been run</h3>
          </div>
          <p style={st.lead}>The payment date changed after RUN-2310. The figures shown are still from RUN-2310 until you run the draft.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to the draft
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
            <h3 style={st.h18}>This run was already submitted</h3>
          </div>
          <p style={st.lead}>
            The same request returned the same run. No second run was created, and the original run ID and warnings are shown.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              View the run
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue82() {
  return <IssueScreen issue={82} screen={Screen} context={Context} view={View} />;
}
