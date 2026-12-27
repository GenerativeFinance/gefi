"use client";
// #1294 Venture round pack: price the round and check runway to the next round
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1294.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context() {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo) · PRJ-014</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/venture-round-pack</div>
        <h2 style={st.title}>Venture round pack · Northwind Analytics (demo)</h2>
        <p style={st.intro}>Price the round, see how ownership changes, and check whether cash lasts until the next one.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Implied post-money" value={<>USD {v.kPost}</>} note={<>{v.rid}.post_money; calculated</>} />
          <Kpi label="Implied pre-money" value={<>USD {v.kPre}</>} note={<>{v.rid}.pre_money; calculated</>} />
          <Kpi label="Investor ownership, now to exit" value={v.kOwn} note={<>{v.rid}.required_ownership; calculated</>} />
          <Kpi label="Cash below minimum vs next round" value={v.kCash} note={<>RUN-2302.threshold_crossing; {v.rid} first round date</>} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Your inputs</h3>
              </div>
              <p style={st.smallMuted}>No dataset: every input was entered by you.</p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                    fontSize: "13px",
                    fontWeight: "600",
                    flex: "1 1 160px",
                    minWidth: "0",
                  }}
                >
                  Investment, USD
                  <input
                    type="text"
                    inputMode="decimal"
                    id="i1294-inv"
                    value={v.v?.inv}
                    onChange={v.on?.inv}
                    aria-invalid={v.bad?.inv}
                    aria-describedby="e1294"
                    style={st.input}
                  />
                </label>
                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                    fontSize: "13px",
                    fontWeight: "600",
                    flex: "1 1 160px",
                    minWidth: "0",
                  }}
                >
                  Revenue at exit, USD
                  <input
                    type="text"
                    inputMode="decimal"
                    id="i1294-rev"
                    value={v.v?.rev}
                    onChange={v.on?.rev}
                    aria-invalid={v.bad?.rev}
                    aria-describedby="e1294"
                    style={st.input}
                  />
                </label>
                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                    fontSize: "13px",
                    fontWeight: "600",
                    flex: "1 1 160px",
                    minWidth: "0",
                  }}
                >
                  Exit multiple, × revenue
                  <input
                    type="text"
                    inputMode="decimal"
                    id="i1294-mult"
                    value={v.v?.mult}
                    onChange={v.on?.mult}
                    aria-invalid={v.bad?.mult}
                    aria-describedby="e1294"
                    style={st.input}
                  />
                </label>
                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                    fontSize: "13px",
                    fontWeight: "600",
                    flex: "1 1 160px",
                    minWidth: "0",
                  }}
                >
                  Net debt at exit, USD
                  <input
                    type="text"
                    inputMode="decimal"
                    id="i1294-debt"
                    value={v.v?.debt}
                    onChange={v.on?.debt}
                    aria-invalid={v.bad?.debt}
                    aria-describedby="e1294"
                    style={st.input}
                  />
                </label>
                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                    fontSize: "13px",
                    fontWeight: "600",
                    flex: "1 1 160px",
                    minWidth: "0",
                  }}
                >
                  Target multiple of money, ×
                  <input
                    type="text"
                    inputMode="decimal"
                    id="i1294-tgt"
                    value={v.v?.tgt}
                    onChange={v.on?.tgt}
                    aria-invalid={v.bad?.tgt}
                    aria-describedby="e1294"
                    style={st.input}
                  />
                </label>
                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                    fontSize: "13px",
                    fontWeight: "600",
                    flex: "1 1 150px",
                    minWidth: "0",
                  }}
                >
                  Exit date
                  <input
                    type="date"
                    id="i1294-exit"
                    value={v.v?.exit}
                    onChange={v.on?.exit}
                    aria-invalid={v.bad?.exit}
                    aria-describedby="e1294"
                    style={st.input}
                  />
                </label>
              </div>
              <fieldset
                style={{ border: "1px solid var(--ln)", borderRadius: "8px", margin: "0", padding: "10px 12px 12px", minWidth: "0" }}
              >
                <legend style={{ padding: "0 4px", fontSize: "13px", fontWeight: "600" }}>Series B</legend>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      fontWeight: "600",
                      flex: "1 1 150px",
                      minWidth: "0",
                    }}
                  >
                    Date
                    <input
                      type="date"
                      id="i1294-bd"
                      value={v.v?.bd}
                      onChange={v.on?.bd}
                      aria-invalid={v.bad?.bd}
                      aria-describedby="e1294"
                      style={st.input}
                    />
                  </label>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      fontWeight: "600",
                      flex: "1 1 160px",
                      minWidth: "0",
                    }}
                  >
                    Dilution, %
                    <input
                      type="text"
                      inputMode="decimal"
                      id="i1294-bp"
                      value={v.v?.bp}
                      onChange={v.on?.bp}
                      aria-invalid={v.bad?.bp}
                      aria-describedby="e1294"
                      style={st.input}
                    />
                  </label>
                </div>
              </fieldset>
              <fieldset
                style={{ border: "1px solid var(--ln)", borderRadius: "8px", margin: "0", padding: "10px 12px 12px", minWidth: "0" }}
              >
                <legend style={{ padding: "0 4px", fontSize: "13px", fontWeight: "600" }}>Series C</legend>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      fontWeight: "600",
                      flex: "1 1 150px",
                      minWidth: "0",
                    }}
                  >
                    Date
                    <input
                      type="date"
                      id="i1294-cd"
                      value={v.v?.cd}
                      onChange={v.on?.cd}
                      aria-invalid={v.bad?.cd}
                      aria-describedby="e1294"
                      style={st.input}
                    />
                  </label>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      fontWeight: "600",
                      flex: "1 1 160px",
                      minWidth: "0",
                    }}
                  >
                    Dilution, %
                    <input
                      type="text"
                      inputMode="decimal"
                      id="i1294-cp"
                      value={v.v?.cp}
                      onChange={v.on?.cp}
                      aria-invalid={v.bad?.cp}
                      aria-describedby="e1294"
                      style={st.input}
                    />
                  </label>
                </div>
              </fieldset>
              <label style={st.fieldLabel}>
                Day count
                <select value={v.v?.dc} onChange={v.on?.dc} id="i1294-dc" aria-describedby="e1294" style={st.input}>
                  <option value="na">Not applicable (fixed multiple)</option>
                  <option value="act">Whole 365-day years</option>
                </select>
              </label>
              {v.refT ? (
                <div
                  id="e1294"
                  tabIndex={-1}
                  role="alert"
                  style={{
                    border: "1px solid var(--bad)",
                    borderRadius: "8px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <strong style={{ fontSize: "14px" }}>{v.refT}</strong>
                  <span style={{ fontSize: "13px", lineHeight: "1.5" }}>{v.refM}</span>
                  <span style={{ fontSize: "13px", lineHeight: "1.5" }}>Your inputs are kept.</span>
                  <div style={st.row}>
                    <button type="button" onClick={v.refGo} style={st.button}>
                      {v.refB}
                    </button>
                  </div>
                </div>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.run} style={st.buttonPrimary}>
                  Run valuation
                </button>
                {v.stale ? (
                  <button type="button" onClick={v.restore} style={st.button}>
                    Restore {v.rid} inputs
                  </button>
                ) : null}
              </div>
            </section>
            <div style={st.stack16min}>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Ownership</h3>
                </div>
                {v.stale ? (
                  <p role="status" style={{ margin: "0", fontSize: "13px", fontWeight: "600", lineHeight: "1.5", color: "var(--wa)" }}>
                    Inputs changed since {v.rid}. These results are historical until you run again.
                  </p>
                ) : null}
                <p id="res1294" tabIndex={-1} className={css.num} style={{ margin: "0", fontSize: "15px", lineHeight: "1.5" }}>
                  {v.resT}
                </p>
                <ul style={st.plainList}>
                  {(v.own ?? []).map((b: Values, i0: number) => (
                    <li key={i0} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px", fontSize: "13px" }}>
                        <span>{b?.t}</span>
                        <strong className={css.num}>{b?.p}</strong>
                      </div>
                      <div aria-hidden="true" style={{ height: "10px", borderRadius: "99px", background: "var(--s2)", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: b?.w, background: "var(--prit)" }} />
                      </div>
                    </li>
                  ))}
                </ul>
                <p style={st.tinyMutedText}>{v.work}</p>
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
                  <Link
                    href="/issue-designs/1292"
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
                    Open the run record
                  </Link>
                </div>
              </section>
            </div>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>When does cash run short?</h3>
            </div>
            <p style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", color: "var(--tx)", overflowWrap: "anywhere" }}>{v.cashT}</p>
            <div role="img" aria-label={v.chartAlt} style={st.stack6}>
              <div
                style={{
                  position: "relative",
                  height: "180px",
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
                  <polyline points={v.pR} stroke="var(--wa)" strokeWidth="2.5" strokeDasharray="0" vectorEffect="non-scaling-stroke" />
                </svg>
                <span style={{ position: "absolute", left: "8px", top: v.zt, fontSize: "12px", lineHeight: "16px", color: "var(--mu)" }}>
                  Minimum cash, USD 1,000,000
                </span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                <span>Jan 2027</span>
                <span>Month-end cash, USD</span>
                <span>Dec 2028</span>
              </div>
            </div>
            <dl style={st.factList}>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Below the minimum</dt>
                <dd className={css.num} style={st.factValue}>
                  31 Oct 2028, at USD 957,829.16
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Below zero</dt>
                <dd className={css.num} style={st.factValue}>
                  Not reached by 31 Dec 2028; closes at USD 623,240.65
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Next round, your date</dt>
                <dd className={css.num} style={st.factValue}>
                  {v.nr}
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Not included</dt>
                <dd className={css.num} style={st.factValue}>
                  The new investment. RUN-2302 assumes no new funding.
                </dd>
              </div>
            </dl>
            <p style={st.tinyMutedText}>
              GF-M38 runway RUN-2302 and GF-M32 valuation {v.rid} are two separate stored runs. This page only compares their dates.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What if the exit or later rounds differ?</h3>
            </div>
            <p style={st.smallMuted}>
              Each cell is one stored run using the RUN-2301 inputs, or “Not run”. Values are never estimated between cells.
            </p>
            {v.wide ? (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                <caption style={{ textAlign: "left", fontSize: "14px", fontWeight: "600", padding: "0 0 4px" }}>
                  Implied post-money by exit multiple and number of later rounds, USD
                </caption>
                <thead>
                  <tr>
                    <th
                      scope="col"
                      style={{
                        width: "16%",
                        textAlign: "left",
                        padding: "8px 6px",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--mu)",
                      }}
                    >
                      Exit multiple
                    </th>
                    <th
                      scope="col"
                      style={{
                        width: "21%",
                        textAlign: "left",
                        padding: "8px 6px",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--mu)",
                      }}
                    >
                      No later round
                    </th>
                    <th
                      scope="col"
                      style={{
                        width: "21%",
                        textAlign: "left",
                        padding: "8px 6px",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--mu)",
                      }}
                    >
                      Series B
                    </th>
                    <th
                      scope="col"
                      style={{
                        width: "21%",
                        textAlign: "left",
                        padding: "8px 6px",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--mu)",
                      }}
                    >
                      B and C
                    </th>
                    <th
                      scope="col"
                      style={{
                        width: "21%",
                        textAlign: "left",
                        padding: "8px 6px",
                        fontSize: "12px",
                        fontWeight: "600",
                        color: "var(--mu)",
                      }}
                    >
                      B, C and D
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.rows ?? []).map((r: Values, i0: number) => (
                    <tr key={i0}>
                      <th scope="row" style={{ textAlign: "left", padding: "4px 6px", fontWeight: "600" }}>
                        {r?.t}
                      </th>
                      {(r?.cells ?? []).map((c: Values, i2: number) => (
                        <td key={i2} style={{ padding: "4px 6px" }}>
                          <button
                            type="button"
                            aria-label={c?.aria}
                            aria-pressed={c?.on}
                            onClick={c?.go}
                            className={css.num}
                            style={{
                              width: "100%",
                              minHeight: "48px",
                              padding: "6px 10px",
                              border: c?.bd,
                              borderRadius: "8px",
                              background: c?.bg,
                              color: "var(--tx)",
                              font: "inherit",
                              fontSize: "13px",
                              lineHeight: "1.35",
                              textAlign: "left",
                              cursor: "pointer",
                            }}
                          >
                            <span style={{ display: "block", fontWeight: "600" }}>{c?.v}</span>
                            <span style={{ display: "block", fontSize: "12px", color: "var(--mu)" }}>{c?.r}</span>
                          </button>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {v.narrow ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={st.strong14}>Implied post-money, USD</div>
                {(v.rows ?? []).map((r: Values, i0: number) => (
                  <div key={i0} style={st.box}>
                    <h4 style={{ margin: "0", fontSize: "14px" }}>{r?.t} exit multiple</h4>
                    {(r?.cells ?? []).map((c: Values, i2: number) => (
                      <div key={i2} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <span style={st.tinyNote}>{c?.col}</span>
                        <button
                          type="button"
                          aria-label={c?.aria}
                          aria-pressed={c?.on}
                          onClick={c?.go}
                          className={css.num}
                          style={{
                            width: "100%",
                            minHeight: "48px",
                            padding: "6px 10px",
                            border: c?.bd,
                            borderRadius: "8px",
                            background: c?.bg,
                            color: "var(--tx)",
                            font: "inherit",
                            fontSize: "13px",
                            lineHeight: "1.35",
                            textAlign: "left",
                            cursor: "pointer",
                          }}
                        >
                          <span style={{ display: "block", fontWeight: "600" }}>{c?.v}</span>
                          <span style={{ display: "block", fontSize: "12px", color: "var(--mu)" }}>{c?.r}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
            {v.cel ? (
              <div
                role="status"
                style={{
                  border: "1px solid var(--prit)",
                  borderRadius: "8px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <strong style={{ fontSize: "14px" }}>{v.celT}</strong>
                {v.celRun ? (
                  <>
                    <dl style={st.factList}>
                      {(v.celD ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <div style={st.row}>
                      <Link
                        href="/issue-designs/1292"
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
                        Open the run record
                      </Link>
                    </div>
                  </>
                ) : null}
                {v.celNo ? (
                  <>
                    <p style={st.smallMuted}>No stored run exists for this case, so there is no value to show.</p>
                    <div style={st.row}>
                      <button type="button" onClick={v.runCell} style={st.buttonPrimary}>
                        Run this cell
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Next step</h3>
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
                  background: "var(--prit)",
                  color: "var(--bg)",
                }}
              >
                Send to an independent reviewer
              </Link>
              <button type="button" aria-disabled="true" aria-describedby="h1294" style={st.buttonHeld}>
                ⊘ Send pack to investors
              </button>
            </div>
            <p id="h1294" style={st.tinyMuted}>
              Unavailable. GeFi does not make, send or arrange investments. This page prices a fictional round.
            </p>
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <p style={st.smallMuted}>Load inputs the model refuses, then run the valuation.</p>
            <div style={st.row}>
              <button type="button" onClick={v.ex?.full} style={st.button}>
                Full dilution
              </button>
              <button type="button" onClick={v.ex?.own} style={st.button}>
                Ownership above 100%
              </button>
              <button type="button" onClick={v.ex?.late} style={st.button}>
                Round after exit
              </button>
              <button type="button" onClick={v.ex?.dc} style={st.button}>
                Multiple with a day count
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
            <h3 style={st.h18}>RUN-2301 is stored</h3>
          </div>
          <p style={st.lead}>
            The valuation and its ownership path are ready for a second person to review. This is a fixture; a mockup cannot prove that a
            run was stored.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to the pack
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
            <h3 style={st.h18}>No valuation run yet</h3>
          </div>
          <p style={st.lead}>
            Enter the investment, exit, target and later rounds, then run the valuation. Every grid cell reads “Not run” until it has its
            own stored run.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Enter inputs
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
            <h3 style={st.h18}>Running GF-M32</h3>
          </div>
          <p style={st.lead}>
            The request was sent once with its own key. Your inputs stay on the page. If the answer does not arrive, retrying uses the same
            key, so a second run is not created.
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
            <h3 style={st.h18}>You can&apos;t run models in PRJ-014</h3>
          </div>
          <p style={st.lead}>Your grant is viewer (J. Park) or has ended. Stored runs remain readable if shared; no new run is sent.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to project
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
            <h3 style={st.h18}>Inputs changed since RUN-2301</h3>
          </div>
          <p style={st.lead}>Series B dilution changed from 20% to 25%. The results shown are still from RUN-2301 until you run again.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to the inputs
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
            <h3 style={st.h18}>Refused: full future dilution</h3>
          </div>
          <p style={st.lead}>
            The investor retains no ownership after the final round, so the valuation is undefined. Your inputs are kept. Three other cases
            are refused: ownership above 100%, a round after exit, and a fixed multiple with a day count.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Edit the dilution
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1294() {
  return <IssueScreen issue={1294} screen={Screen} context={Context} view={View} />;
}
