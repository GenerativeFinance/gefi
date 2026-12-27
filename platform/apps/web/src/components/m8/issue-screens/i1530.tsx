"use client";
// #1530 Bound metrics, drafts and matched comparisons
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1530.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · PRJ-014</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/models/builder (with /scenarios and /evaluation)</div>
        <h2 style={st.title}>Saved run and your draft</h2>
        <p style={st.intro}>See which numbers are saved, which are yours, and whether two runs can fairly be compared.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="First month below zero" value={v.kF} note="RUN-2290 (demo); first_deficit" />
          <Kpi label="Lowest month-end cash" value={v.kM} note="RUN-2290 (demo); minimum_cash" />
          <Kpi label="Closing cash, Mar 2027" value={v.kE} note="RUN-2290 (demo); ending_cash" />
          <Kpi label="Your draft" value={v.kD} note={v.kDs} />
        </div>
      ) : null}
      {v.is?.loading ? (
        <div style={st.kpiGrid}>
          <Kpi label="First month below zero" value={v.kF} note="RUN-2290 (demo); first_deficit" />
          <Kpi label="Lowest month-end cash" value={v.kM} note="RUN-2290 (demo); minimum_cash" />
          <Kpi label="Closing cash, Mar 2027" value={v.kE} note="RUN-2290 (demo); ending_cash" />
          <Kpi label="Your draft" value={v.kD} note={v.kDs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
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
                <h3 style={st.h15}>Opening cash</h3>
              </div>
              <p style={st.smallMuted}>Change one input. The saved run never changes.</p>
              <label style={st.fieldLabel}>
                Opening cash, USD
                <input
                  type="text"
                  inputMode="decimal"
                  id="t1530"
                  value={v.t}
                  onChange={v.setT}
                  aria-invalid={v.inv?.tBad}
                  aria-describedby="e-t1530"
                  style={st.input}
                />
              </label>
              {v.tErr ? (
                <p role="alert" id="e-t1530" style={st.fieldError}>
                  {v.tErr}
                </p>
              ) : null}
              <p role="status" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", fontWeight: "600" }}>
                {v.tMsg}
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.calc} style={st.buttonPrimary}>
                  Recalculate draft
                </button>
                <button type="button" onClick={v.undo} style={st.button}>
                  Undo to saved value
                </button>
              </div>
              {v.cMsg ? (
                <p id="c1530" tabIndex={-1} role="status" style={st.callout}>
                  {v.cMsg}
                </p>
              ) : null}
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What does the saved run say?</h3>
              </div>
              <p id="sv1530" tabIndex={-1} style={{ margin: "0", fontSize: "15px", lineHeight: "1.5" }}>
                {v.sen}
              </p>
              {v.hasD ? (
                <p style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", borderLeft: "3px solid var(--wa)", paddingLeft: "10px" }}>
                  {v.senD}
                </p>
              ) : null}
              <p style={st.smallMuted}>
                The March recovery does not undo a February shortfall. These sentences cover January to March 2027 only.
              </p>
              <div style={st.row}>
                <span
                  style={{
                    display: "inline-flex",
                    fontSize: "11px",
                    fontWeight: "700",
                    letterSpacing: ".04em",
                    padding: "2px 8px",
                    borderRadius: "99px",
                    background: "var(--pwas)",
                    color: "var(--pwa)",
                    whiteSpace: "nowrap",
                  }}
                >
                  ◇ SIMULATED
                </span>
                <button type="button" onClick={v.snap} style={st.button}>
                  View the saved inputs
                </button>
              </div>
              {v.snapO ? (
                <dl style={st.factList}>
                  {(v.snapD ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Month by month</h3>
            </div>
            <div role="group" aria-label="Show as" style={st.wrap8}>
              {(v.views ?? []).map((o: Values, i0: number) => (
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
            {v.vC ? (
              <>
                <div role="img" aria-label={v.chartAlt} style={st.stack6}>
                  <div
                    style={{
                      position: "relative",
                      height: "190px",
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
                      <polyline
                        points={v.pS}
                        stroke="var(--prit)"
                        strokeWidth="2.5"
                        strokeDasharray="0"
                        vectorEffect="non-scaling-stroke"
                      />
                      <polyline
                        points={v.pD}
                        stroke="var(--wa)"
                        strokeWidth="2.5"
                        strokeDasharray="6 5"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                    <span
                      style={{ position: "absolute", left: "8px", top: v.zt, fontSize: "12px", lineHeight: "16px", color: "var(--mu)" }}
                    >
                      Zero cash
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                    <span>Jan 2027</span>
                    <span>Month-end cash, USD</span>
                    <span>Mar 2027</span>
                  </div>
                </div>
                <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                  <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                    <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                      <line x1="0" x2="34" y1="3" y2="3" stroke="var(--prit)" strokeWidth="3" strokeDasharray="0" />
                    </svg>
                    <span className={css.num}>Saved, {v.sName}</span>
                  </li>
                  <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                    <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                      <line x1="0" x2="34" y1="3" y2="3" stroke="var(--wa)" strokeWidth="3" strokeDasharray="6 5" />
                    </svg>
                    <span className={css.num}>Draft, {v.dName}</span>
                  </li>
                </ul>
              </>
            ) : null}
            {v.vT ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Month-end cash, USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("20%")}>
                          Month
                        </th>
                        <th scope="col" style={st.columnHead("28%")}>
                          Saved, RUN-2290
                        </th>
                        <th scope="col" style={st.columnHead("26%")}>
                          Draft
                        </th>
                        <th scope="col" style={st.columnHead("26%")}>
                          Below zero in the draft?
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.rows ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.m}
                          </th>
                          <td className={css.num} style={st.cell}>
                            {r?.s}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.d}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.b}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Month-end cash, USD</div>
                    <ul style={st.plainList}>
                      {(v.rows ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.m}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Saved, RUN-2290</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.s}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Draft</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Below zero in the draft?</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>One definition, used everywhere</h3>
            </div>
            <p style={st.smallMuted}>Pick a figure to see its definition and every place that shows it.</p>
            <div role="group" aria-label="Figure" style={st.wrap8}>
              {(v.mets ?? []).map((o: Values, i0: number) => (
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
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.box}>
                <h4 style={st.h14}>Definition</h4>
                <dl style={st.factList}>
                  {(v.mDef ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div style={st.box}>
                <h4 style={st.h14}>Where RUN-2290 shows it</h4>
                <dl style={st.factList}>
                  {(v.mUse ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Compare two runs</h3>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                What did you change on purpose?
                <select
                  value={v.why}
                  onChange={v.setWhy}
                  id="why1530"
                  aria-invalid={v.inv?.whyBad}
                  aria-describedby="e-why1530"
                  style={st.input}
                >
                  <option value="">Choose the intended difference</option>
                  <option value="open">Opening cash</option>
                  <option value="growth">Revenue growth</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Compare RUN-2290 with
                <select value={v.other} onChange={v.setOther} id="oth1530" style={st.input}>
                  <option value="draft">Your recalculated draft</option>
                  <option value="r92">RUN-2292, 24 months</option>
                  <option value="none">A run that no longer exists</option>
                  <option value="score">The weighted score</option>
                </select>
              </label>
            </div>
            {v.whyErr ? (
              <p role="alert" id="e-why1530" style={st.fieldError}>
                {v.whyErr}
              </p>
            ) : null}
            <div style={st.row}>
              <button type="button" onClick={v.cmp} style={st.buttonPrimary}>
                Compare
              </button>
            </div>
            {v.cO ? (
              <div
                id="cmp1530"
                tabIndex={-1}
                role="status"
                style={{
                  border: `1px solid ${v.cBd}`,
                  borderRadius: "8px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <strong style={{ fontSize: "14px" }}>{v.cT}</strong>
                <span style={{ fontSize: "14px", lineHeight: "1.5" }}>{v.cP}</span>
                <dl style={st.factList}>
                  {(v.cD ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                {v.cFix ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.fix} style={st.button}>
                      Get a matched pair
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Rates and scores</h3>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.box}>
                <h4 style={st.h14}>Weighted score: 53.15</h4>
                <p style={st.smallMuted}>42 × 40% + 56 × 35% + 67 × 25% = 16.80 + 19.60 + 16.75. No percentile is derived from it.</p>
              </div>
              <div style={st.box}>
                <h4 style={st.h14}>Action rate: 2.41%</h4>
                <p style={st.smallMuted}>
                  1,204 of 50,000; 2.408% before rounding. This is a share of cases, not a ranking measure such as AUC.
                </p>
              </div>
              <div style={st.box}>
                <h4 id="ov1530" tabIndex={-1} style={{ margin: "0", fontSize: "14px" }}>
                  Override rate: {v.ovV}
                </h4>
                <p style={st.smallMuted}>{v.ovP}</p>
                <div role="group" aria-label="View as" style={st.wrap8}>
                  {(v.roles ?? []).map((o: Values, i0: number) => (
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
              </div>
              <div style={st.box}>
                <h4 style={st.h14}>Recovery time: not measured</h4>
                <p style={st.smallMuted}>— No run has recorded it, so no number is shown. This is not zero.</p>
              </div>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>When paths are missing</h3>
            </div>
            <p style={st.text}>612 of 1,000 simulated paths arrived. Nobody knows why the other 388 are missing.</p>
            <label style={st.checkRow}>
              <input type="checkbox" checked={!!v.ack} onChange={v.setAck} style={st.checkbox} />I understand that 388 paths are missing
            </label>
            <p role="status" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
              {v.ackT}
            </p>
            <dl style={st.factList}>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Scenario envelope</dt>
                <dd className={css.num} style={st.factValue}>
                  The lowest and highest result among scenarios you chose. It is not a probability.
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Simulated quantile</dt>
                <dd className={css.num} style={st.factValue}>
                  A cut-off within simulated paths. It needs the full set.
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Statistical interval</dt>
                <dd className={css.num} style={st.factValue}>
                  Uncertainty about an estimate from a sample.
                </dd>
              </div>
            </dl>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Export preview</h3>
            </div>
            <div role="group" aria-label="What to export" style={st.wrap8}>
              {(v.exps ?? []).map((o: Values, i0: number) => (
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
            <p id="exp1530" tabIndex={-1} role="status" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
              {v.xT}
            </p>
            {v.xO ? (
              <dl style={st.factList}>
                {(v.xD ?? []).map((d: Values, i0: number) => (
                  <div key={i0} style={st.factRow}>
                    <dt style={st.factLabel}>{d?.k}</dt>
                    <dd className={css.num} style={st.factValue}>
                      {d?.v}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <p style={st.tinyMutedText}>This is a preview. No file is made or sent.</p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Open decision: how to round a difference</h3>
            </div>
            <p style={st.text}>
              RUN-2292 closes USD 2,643,025 below RUN-2291 when subtracted first and rounded after. It is USD 2,643,026 when each closing is
              rounded first. Main prints both. The model owner has not chosen one (#99, #108).
            </p>
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <p style={st.smallMuted}>Type an edge case into opening cash.</p>
            <div style={st.row}>
              <button type="button" onClick={v.p1} aria-label="Set opening cash to 15,000.00" style={st.button}>
                15,000.00
              </button>
              <button type="button" onClick={v.p2} aria-label="Set opening cash to 14,999.99" style={st.button}>
                14,999.99
              </button>
              <button type="button" onClick={v.p3} aria-label="Set opening cash to 5000" style={st.button}>
                5000
              </button>
              <button type="button" onClick={v.p4} aria-label="Set opening cash to 5,0O0 with a letter O" style={st.button}>
                5,0O0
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
            <h3 style={st.h18}>Draft calculated</h3>
          </div>
          <p style={st.lead}>
            With opening cash of 6,000.00, your draft closes USD 1,000.00 above RUN-2290 in every month, from the higher opening cash.
            RUN-2290 is unchanged. This is a fixture; a mockup cannot prove that a run was saved.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Back to the results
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
            <h3 style={st.h18}>No result selected</h3>
          </div>
          <p style={st.lead}>Choose a run to read its figures. No number is shown without the run it came from.</p>
          <div>
            <button type="button" onClick={v.back?.open} style={st.buttonPrimaryBase}>
              Open RUN-2290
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
            <h3 style={st.h18}>Calculating draft</h3>
          </div>
          <p style={st.lead}>
            Recalculating with opening cash changed. Saved RUN-2290 values remain visible and labelled &apos;saved&apos;.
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
            <h3 style={st.h18}>Withheld</h3>
          </div>
          <p style={st.lead}>You can see that this metric exists, not its value. Ask the project owner for access.</p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              Show the figures you can see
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
            <h3 style={st.h18}>Draft differs from this run</h3>
          </div>
          <p style={st.lead}>
            Opening cash changed after the run was saved. The saved figures and the review note still belong to RUN-2290. Draft figures
            appear after you recalculate.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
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
            <h3 style={st.h18}>Opening cash was not read</h3>
          </div>
          <p style={st.lead}>5,0O0 contains a letter O. Your text stays in the field, and the saved run is unchanged.</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Correct opening cash
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1530() {
  return <IssueScreen issue={1530} screen={Screen} context={Context} view={View} />;
}
