"use client";
// #1531 Decision-accuracy study variants
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1531.mjs";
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
        <div style={st.tinyNote}>/models/builder (G10 study variant; also /reviews/record and /reports)</div>
        <h2 style={st.title}>Can people decide correctly?</h2>
        <p style={st.intro}>
          Four short tasks with fictional figures. Take the time you need, and use the table instead of the chart if you prefer.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Where you are" value={v.kT} note="session; four tasks at most" />
          <Kpi label="Time limit" value="None" note="you can stop at any time" />
          <Kpi label="Data" value="Fictional" note="no real company or customer" />
          <Kpi label="Viewing as" value={v.kV} note="rehearsal; no session has been run" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Rehearsal</h3>
            </div>
            <p style={st.smallMuted}>No participant has taken part. This shows how a session would work.</p>
            <div role="group" aria-label="Viewing as" style={st.wrap8}>
              {(v.vws ?? []).map((o: Values, i0: number) => (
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
          </section>
          {v.vP ? (
            <>
              {v.noCon ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Consent is needed first</h3>
                  </div>
                  <p id="con1531" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                    No task can start until your consent is recorded. It is kept apart from the session notes.
                  </p>
                  <div style={st.row}>
                    <button type="button" onClick={v.consent} style={st.buttonPrimary}>
                      Record consent (demo)
                    </button>
                  </div>
                </section>
              ) : null}
              {v.run ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>{v.qT}</h3>
                  </div>
                  <p id="task1531" tabIndex={-1} style={{ margin: "0", fontSize: "15px", lineHeight: "1.5" }}>
                    {v.qP}
                  </p>
                  {v.t?.bounded ? (
                    <>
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
                        <div role="img" aria-label={v.chartAlt} style={st.stack6}>
                          <div
                            style={{
                              position: "relative",
                              height: "170px",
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
                              <line
                                x1="0"
                                x2="100"
                                y1={v.zy}
                                y2={v.zy}
                                stroke="var(--mu)"
                                strokeWidth="1"
                                vectorEffect="non-scaling-stroke"
                              />
                              <polyline
                                points={v.pS}
                                stroke="var(--prit)"
                                strokeWidth="2.5"
                                strokeDasharray="0"
                                vectorEffect="non-scaling-stroke"
                              />
                            </svg>
                            <span
                              style={{
                                position: "absolute",
                                left: "8px",
                                top: v.zt,
                                fontSize: "12px",
                                lineHeight: "16px",
                                color: "var(--mu)",
                              }}
                            >
                              Zero cash
                            </span>
                          </div>
                          <div
                            style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}
                          >
                            <span>Jan 2027</span>
                            <span>Month-end cash, USD</span>
                            <span>Mar 2027</span>
                          </div>
                        </div>
                      ) : null}
                      {v.vT ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.tableClip}>
                              <caption style={st.caption}>Month-end cash, {v.vRun}</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("50%")}>
                                    Month
                                  </th>
                                  <th scope="col" style={st.columnHead("50%")}>
                                    USD
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.vRows ?? []).map((r: Values, i0: number) => (
                                  <tr key={i0}>
                                    <th scope="row" style={st.cellHead}>
                                      {r?.a}
                                    </th>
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
                              <div style={st.strong14}>Month-end cash, {v.vRun}</div>
                              <ul style={st.plainList}>
                                {(v.vRows ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>USD</dt>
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
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          First month below zero
                          <select value={v.a?.m} onChange={v.sa?.m} id="q1531-m" style={st.input}>
                            <option value="">Choose an answer</option>
                            <option value="jan">January 2027</option>
                            <option value="feb">February 2027</option>
                            <option value="mar">March 2027</option>
                            <option value="no">None</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Cash in that month, with currency
                          <input
                            type="text"
                            id="q1531-amt"
                            value={v.a?.amt}
                            onChange={v.sa?.amt}
                            aria-invalid={v.inv?.amtBad}
                            aria-describedby="e-q1531-amt"
                            style={st.input}
                          />
                        </label>
                        <label style={st.fieldLabel}>
                          Does this need action?
                          <select value={v.a?.act} onChange={v.sa?.act} id="q1531-act" style={st.input}>
                            <option value="">Choose an answer</option>
                            <option value="yes">Yes</option>
                            <option value="no">No</option>
                          </select>
                        </label>
                      </div>
                    </>
                  ) : null}
                  {v.t?.stale ? (
                    <>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Saved run</dt>
                          <dd className={css.num} style={st.factValue}>
                            RUN-2291, 6% revenue growth a month
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Saved closing cash</dt>
                          <dd className={css.num} style={st.factValue}>
                            USD 1,196,313, Dec 2028
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Draft on screen</dt>
                          <dd className={css.num} style={st.factValue}>
                            4% revenue growth a month
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Draft closing cash</dt>
                          <dd className={css.num} style={st.factValue}>
                            — not calculated
                          </dd>
                        </div>
                      </dl>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Which growth rate produced USD 1,196,313?
                          <select value={v.a?.m} onChange={v.sa?.m} id="q1531-m" style={st.input}>
                            <option value="">Choose an answer</option>
                            <option value="6">6%</option>
                            <option value="4">4%</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          What would you do next?
                          <select value={v.a?.act} onChange={v.sa?.act} id="q1531-act" style={st.input}>
                            <option value="">Choose an answer</option>
                            <option value="calc">Calculate the draft as a new run</option>
                            <option value="rep">Replace the saved result with the draft</option>
                            <option value="use">Use the figure as it is</option>
                          </select>
                        </label>
                      </div>
                    </>
                  ) : null}
                  {v.t?.launch ? (
                    <>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Last result</dt>
                          <dd className={css.num} style={st.factValue}>
                            RUN-2290, still available
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Your request</dt>
                          <dd className={css.num} style={st.factValue}>
                            {v.lReq}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Response</dt>
                          <dd className={css.num} style={st.factValue}>
                            {v.lRes}
                          </dd>
                        </div>
                      </dl>
                      <div style={st.row}>
                        {v.lStart ? (
                          <button type="button" onClick={v.lGo} style={st.buttonPrimary}>
                            Start run
                          </button>
                        ) : null}
                        {v.lLost ? (
                          <>
                            <button type="button" onClick={v.lRetry} style={st.button}>
                              Retry the same request
                            </button>
                            <button type="button" onClick={v.lOpen} style={st.button}>
                              Reopen the accepted run
                            </button>
                          </>
                        ) : null}
                      </div>
                      {v.lMsg ? (
                        <p id="l1531" tabIndex={-1} role="status" style={st.callout}>
                          {v.lMsg}
                        </p>
                      ) : null}
                      {v.lLost ? (
                        <label style={st.fieldLabel}>
                          How many runs were accepted?
                          <select value={v.a?.m} onChange={v.sa?.m} id="q1531-m" style={st.input}>
                            <option value="">Choose an answer</option>
                            <option value="0">None</option>
                            <option value="1">One</option>
                            <option value="2">Two</option>
                          </select>
                        </label>
                      ) : null}
                    </>
                  ) : null}
                  {v.t?.old ? (
                    <>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Artifact</dt>
                          <dd className={css.num} style={st.factValue}>
                            Runway assumptions (demo)
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Version 3</dt>
                          <dd className={css.num} style={st.factValue}>
                            Approved by the assigned reviewers
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Version 4</dt>
                          <dd className={css.num} style={st.factValue}>
                            Current. No review recorded
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Status</dt>
                          <dd className={css.num} style={st.factValue}>
                            Stale: a new review is required
                          </dd>
                        </div>
                      </dl>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Which version was approved?
                          <select value={v.a?.m} onChange={v.sa?.m} id="q1531-m" style={st.input}>
                            <option value="">Choose an answer</option>
                            <option value="3">Version 3</option>
                            <option value="4">Version 4</option>
                            <option value="b">Both</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          What would you tell a colleague who wants to use version 4?
                          <select value={v.a?.act} onChange={v.sa?.act} id="q1531-act" style={st.input}>
                            <option value="">Choose an answer</option>
                            <option value="wait">It needs its own review</option>
                            <option value="go">It is approved; go ahead</option>
                          </select>
                        </label>
                      </div>
                    </>
                  ) : null}
                  {v.t?.export ? (
                    <>
                      <p style={st.text}>
                        The reader may see closing cash and the first month below zero. Monthly figures and account names must stay out.
                      </p>
                      <div role="group" aria-label="What to export" style={st.wrap8}>
                        {(v.scopes ?? []).map((o: Values, i0: number) => (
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
                      {v.fO ? (
                        <div style={st.box}>
                          <h4 style={st.h14}>File preview</h4>
                          <dl style={st.factList}>
                            {(v.fD ?? []).map((d: Values, i0: number) => (
                              <div key={i0} style={st.factRow}>
                                <dt style={st.factLabel}>{d?.k}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {d?.v}
                                </dd>
                              </div>
                            ))}
                          </dl>
                          <p style={st.tinyMutedText}>Only this preview exists. Nothing was sent.</p>
                        </div>
                      ) : null}
                      {v.scErr ? (
                        <p role="alert" id="e-sc1531" style={st.fieldError}>
                          {v.scErr}
                        </p>
                      ) : null}
                      <label style={st.fieldLabel}>
                        Does the file hold only what the reader may see?
                        <select value={v.a?.act} onChange={v.sa?.act} id="q1531-act" style={st.input}>
                          <option value="">Choose an answer</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      </label>
                    </>
                  ) : null}
                  {v.bad ? (
                    <div
                      id="bad1531"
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
                      <strong style={{ fontSize: "14px" }}>{v.badT}</strong>
                      <ul style={st.plainList}>
                        {(v.badL ?? []).map((b: Values, i0: number) => (
                          <li key={i0}>
                            <button type="button" onClick={b?.go} style={st.button}>
                              {b?.t}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" onClick={v.submit} style={st.buttonPrimary}>
                      Submit answer
                    </button>
                    <button type="button" onClick={v.stop} style={st.button}>
                      Stop this task
                    </button>
                  </div>
                </section>
              ) : null}
              {v.conf ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Answer recorded</h3>
                  </div>
                  <p id="conf1531" tabIndex={-1} style={{ margin: "0", fontSize: "15px", lineHeight: "1.5" }}>
                    How confident are you in that answer? 1 is a guess and 5 is certain.
                  </p>
                  <div role="group" aria-label="Confidence" style={st.wrap8}>
                    {(v.cs ?? []).map((o: Values, i0: number) => (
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
                  <div style={st.row}>
                    <button type="button" onClick={v.skip} style={st.button}>
                      Skip this question
                    </button>
                  </div>
                </section>
              ) : null}
              {v.halt ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Please pause here</h3>
                  </div>
                  <p id="halt1531" tabIndex={-1} style={{ margin: "0", fontSize: "15px", lineHeight: "1.5" }}>
                    The moderator needs to look at this task. You did nothing wrong.&#123;hNx&#125;
                  </p>
                  <div style={st.row}>
                    <button type="button" onClick={v.next} style={st.buttonPrimary}>
                      {v.hBt}
                    </button>
                  </div>
                </section>
              ) : null}
              {v.done ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>That was the last task</h3>
                  </div>
                  <p id="done1531" tabIndex={-1} style={{ margin: "0", fontSize: "15px", lineHeight: "1.5" }}>
                    Thank you. The moderator will close the session. Your answers are not scored on this page.
                  </p>
                </section>
              ) : null}
            </>
          ) : null}
          {v.vM ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Before any real session</h3>
                </div>
                <dl style={st.factList}>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Studies mapped</dt>
                    <dd className={css.num} style={st.factValue}>
                      0 of 24. The register that describes PD01 to PD24 is not in the repository
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Priorities</dt>
                    <dd className={css.num} style={st.factValue}>
                      10 P0, 9 P1 and 5 P2, as counted in #1531
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Protocol</dt>
                    <dd className={css.num} style={st.factValue}>
                      Draft for approval, on main (#1889); approval not requested
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Answer key</dt>
                    <dd className={css.num} style={st.factValue}>
                      Missing for the bounded cash task
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Consent text and private store</dt>
                    <dd className={css.num} style={st.factValue}>
                      Open
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Decision owner for each task</dt>
                    <dd className={css.num} style={st.factValue}>
                      Not named
                    </dd>
                  </div>
                </dl>
                <div style={st.row}>
                  <button type="button" onClick={v.pd} aria-expanded={v.pdX} style={st.button}>
                    {v.pdB}
                  </button>
                </div>
                {v.pdO ? (
                  <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "2px" }}>
                    {(v.pds ?? []).map((d: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          gap: "0 12px",
                          fontSize: "13px",
                          lineHeight: "1.7",
                        }}
                      >
                        <strong>{d?.k}</strong>
                        <span>Untested: source register missing</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
              {v.mm ? (
                <p id="mm1531" tabIndex={-1} role="status" style={st.callout}>
                  {v.mm}
                </p>
              ) : null}
              {v.halt ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Task stopped: {v.hCrit}</h3>
                  </div>
                  <p style={st.text}>
                    This task only. It stays in the totals, and a repaired version needs a clean retest before anyone relies on it.
                  </p>
                  <div style={st.row}>
                    <button type="button" onClick={v.next} style={st.buttonPrimary}>
                      {v.hBm}
                    </button>
                  </div>
                </section>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>This session</h3>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Round
                    <select value={v.rnd} onChange={v.setRnd} id="rnd1531" style={st.input}>
                      <option value="1">1, first formative round</option>
                      <option value="2">2, after repairs</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Participant role
                    <select value={v.rol} onChange={v.setRol} id="rol1531" style={st.input}>
                      <option value="Analyst">Analyst</option>
                      <option value="Reviewer">Reviewer</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Variant (numbers)
                    <select value={v.vr} onChange={v.setVr} id="vr1531" style={st.input}>
                      <option value="a">a</option>
                      <option value="b">b</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Order
                    <select value={v.ord} onChange={v.setOrd} id="ord1531" style={st.input}>
                      <option value="1">1: as listed</option>
                      <option value="2">2: last two first</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Tasks
                    <select value={v.set} onChange={v.setSet} id="set1531" style={st.input}>
                      <option value="A">Leaves out the redacted export</option>
                      <option value="B">Leaves out the older review</option>
                    </select>
                  </label>
                </div>
                <p style={st.tinyMutedText}>Changing any of these starts a new session. The participant never sees this view.</p>
                {v.open1 ? (
                  <label style={st.fieldLabel}>
                    Help given in this task
                    <select value={v.help} onChange={v.setHelp} id="help1531" style={st.input}>
                      <option value="A0">A0: none</option>
                      <option value="A1">A1: a neutral prompt</option>
                      <option value="A2">A2: a hint where to look</option>
                      <option value="A3">A3: told or shown the step</option>
                    </select>
                  </label>
                ) : null}
                {v.run ? (
                  <div style={st.box}>
                    <h4 style={st.h14}>Current task: {v.mName}</h4>
                    <dl style={st.factList}>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>Pass rule</dt>
                        <dd className={css.num} style={st.factValue}>
                          {v.mPass}
                        </dd>
                      </div>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>Critical error</dt>
                        <dd className={css.num} style={st.factValue}>
                          {v.mCrit}
                        </dd>
                      </div>
                    </dl>
                    {v.canDup ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.dup} style={st.button}>
                          Record a second accepted launch
                        </button>
                      </div>
                    ) : null}
                    <label style={st.fieldLabel}>
                      Reason, if this task cannot run
                      <input
                        type="text"
                        id="nr1531"
                        value={v.nr}
                        onChange={v.setNr}
                        aria-invalid={v.inv?.nrErr}
                        aria-describedby="e-nr1531"
                        style={st.input}
                      />
                    </label>
                    {v.nrErr ? (
                      <p role="alert" id="e-nr1531" style={st.fieldError}>
                        {v.nrErr}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.notRun} style={st.button}>
                        Mark this task not run
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Attempts</h3>
                </div>
                <p style={st.smallMuted}>{v.ses}</p>
                {v.noAtt ? <p style={st.text}>No attempt yet.</p> : null}
                {v.hasAtt ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.tableClip}>
                        <caption style={st.caption}>Recorded in this rehearsal</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("24%")}>
                              Task
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              Outcome
                            </th>
                            <th scope="col" style={st.columnHead("14%")}>
                              Help
                            </th>
                            <th scope="col" style={st.columnHead("16%")}>
                              Confidence
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              Critical error
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.atts ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.t}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.o}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.h}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.c}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.e}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Recorded in this rehearsal</div>
                        <ul style={st.plainList}>
                          {(v.atts ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.t}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Outcome</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.o}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Help</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.h}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Confidence</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Critical error</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.e}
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
                  <h3 style={st.h15}>Rates</h3>
                </div>
                <div role="group" aria-label="Which attempts" style={st.wrap8}>
                  {(v.srcs ?? []).map((o: Values, i0: number) => (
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
                <dl style={st.factList}>
                  {(v.rates ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p style={st.tinyMutedText}>
                  A rate with nothing to divide by reads “Unavailable”, never 0%. Rounds, roles and synthetic examples are never pooled.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Independent checks</h3>
                </div>
                <dl style={st.factList}>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Answer key</dt>
                    <dd className={css.num} style={st.factValue}>
                      Not checked; no approved key exists
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Accepted run count</dt>
                    <dd className={css.num} style={st.factValue}>
                      Not checked
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Exported file</dt>
                    <dd className={css.num} style={st.factValue}>
                      Not checked
                    </dd>
                  </div>
                </dl>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Accessibility runs</h3>
                </div>
                <p style={st.smallMuted}>
                  Kept apart from participant results. An automated check does not count as a screen-reader result.
                </p>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Same journey, four ways</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("24%")}>
                          Way
                        </th>
                        <th scope="col" style={st.columnHead("18%")}>
                          Result
                        </th>
                        <th scope="col" style={st.columnHead("34%")}>
                          Browser, device, tool, revision
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          Unresolved barriers
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Keyboard only
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Not run
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          —
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Not recorded
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Screen reader
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Not run
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          —
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Not recorded
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          320 px wide
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Not run
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          —
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Not recorded
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          200% zoom
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Not run
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          —
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Not recorded
                        </td>
                      </tr>
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Same journey, four ways</div>
                    <ul style={st.plainList}>
                      <li style={st.item}>
                        <div style={st.strong}>Keyboard only</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Result</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not run
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Browser, device, tool, revision</dt>
                            <dd className={css.num} style={st.pairValue}>
                              —
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Unresolved barriers</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not recorded
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>Screen reader</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Result</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not run
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Browser, device, tool, revision</dt>
                            <dd className={css.num} style={st.pairValue}>
                              —
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Unresolved barriers</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not recorded
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>320 px wide</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Result</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not run
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Browser, device, tool, revision</dt>
                            <dd className={css.num} style={st.pairValue}>
                              —
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Unresolved barriers</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not recorded
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>200% zoom</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Result</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not run
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Browser, device, tool, revision</dt>
                            <dd className={css.num} style={st.pairValue}>
                              —
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Unresolved barriers</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not recorded
                            </dd>
                          </div>
                        </dl>
                      </li>
                    </ul>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Decision</h3>
                </div>
                <p style={st.text}>Revise, hold or proceed: blank. A named decision owner records it, for one task at a time.</p>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="pub1531" style={st.buttonHeld}>
                    ⊘ Publish aggregate findings
                  </button>
                </div>
                <p id="pub1531" style={st.tinyMuted}>
                  Unavailable. No session has run, and only cleared totals may ever be published.
                </p>
              </section>
            </>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" aria-pressed={v.conP} onClick={v.conF} style={st.choice}>
                Consent recorded: {v.conT}
              </button>
              <button type="button" onClick={v.drop} style={st.button}>
                Lose the connection
              </button>
            </div>
            {v.dMsg ? (
              <p id="d1531" tabIndex={-1} role="status" style={st.callout}>
                {v.dMsg}
              </p>
            ) : null}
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
            <h3 style={st.h18}>Answer recorded</h3>
          </div>
          <p style={st.lead}>
            Next you rate your confidence, then move to the following task. The page never says whether an answer was right. This is a
            fixture; no session has been run.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Rate your confidence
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
            <h3 style={st.h18}>No task assigned</h3>
          </div>
          <p style={st.lead}>This session has no tasks left. The moderator will close it.</p>
        </div>
      ) : null}
      {v.is?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Preparing the task</h3>
          </div>
          <p style={st.lead}>Loading fictional figures. No real project is opened.</p>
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
            <h3 style={st.h18}>Consent is needed first</h3>
          </div>
          <p style={st.lead}>No task can start until consent is recorded in its own store, apart from the session notes.</p>
          <div>
            <button type="button" onClick={v.back?.con} style={st.buttonPrimaryBase}>
              Go to consent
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
            <h3 style={st.h18}>This build changed</h3>
          </div>
          <p style={st.lead}>
            The screen no longer matches the revision in the protocol. The task is marked not run, with that reason, instead of being
            scored.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Open the moderator view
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
            <h3 style={st.h18}>You are back where you left off</h3>
          </div>
          <p style={st.lead}>The session dropped. Your last result, RUN-2290, is still here, and the run was not started twice.</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Continue the task
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1531() {
  return <IssueScreen issue={1531} screen={Screen} context={Context} view={View} />;
}
