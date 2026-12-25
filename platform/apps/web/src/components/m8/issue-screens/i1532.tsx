"use client";
// #1532 Worked cash-timing lesson and transfer case
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1532.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context() {
  return (
    <>
      <span style={st.tinyNote}>Public site · no sign-in</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/learn/paths (a public /learning entry is proposed)</div>
        <h2 style={st.title}>Does March fix February?</h2>
        <p style={st.intro}>Predict, check the evidence, then answer in your own order. Your analysis stays as you left it.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="This lesson" value="Proposed draft" note="no reviewer or answer key is approved" />
          <Kpi label="Your outcome" value={v.kO} note="this lesson only; not a certificate" />
          <Kpi label="Released lessons" value="0" note="none of the 41 proposed items is released" />
          <Kpi label="Your progress" value={v.kP} note={v.kPs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>{v.anT}</h3>
            </div>
            {v.runOk ? (
              <p style={st.text}>
                RUN-2292 · Assumptions &amp; graph, in PRJ-014 Atlas Runway Plan. Its revenue growth is 2% a month. Nothing in this lesson
                changes it.
              </p>
            ) : null}
            <div style={st.row}>
              {v.runOk ? (
                <button type="button" onClick={v.ret} style={st.button}>
                  Return to your analysis: RUN-2292
                </button>
              ) : null}
              {v.runNo ? (
                <p style={st.text}>
                  Your session-only run is no longer available. None of it can be restored, and no other run was put in its place.
                </p>
              ) : null}
            </div>
            {v.retM ? (
              <p id="ret1532" tabIndex={-1} role="status" style={st.callout}>
                {v.retM}
              </p>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>1. Predict</h3>
            </div>
            <p id="q1532" tabIndex={-1} style={{ margin: "0", fontSize: "16px", lineHeight: "1.5", fontWeight: "600" }}>
              Cash is short at the end of February and positive again at the end of March. Does March resolve the February deficit?
            </p>
            <div role="group" aria-label="Your prediction" style={st.wrap8}>
              {(v.prs ?? []).map((o: Values, i0: number) => (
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
              <button type="button" onClick={v.show} style={st.buttonPrimary}>
                Show the evidence
              </button>
            </div>
            {v.prE ? (
              <p role="alert" id="e-pr1532" style={st.fieldError}>
                {v.prE}
              </p>
            ) : null}
            {v.evN ? <p style={st.smallMuted}>Steps 2 to 4 open after you predict.</p> : null}
          </section>
          {v.evO ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>2. Check the evidence</h3>
              </div>
              <p id="ev1532" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                You predicted: {v.prT}. Now read the month-end figures.
              </p>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Month-end cash, USD (fictional)</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("34%")}>
                        Month
                      </th>
                      <th scope="col" style={st.columnHead("33%")}>
                        Close
                      </th>
                      <th scope="col" style={st.columnHead("33%")}>
                        Change
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Jan 2027
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        15,000.00
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        —
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Feb 2027
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        −10,000.00
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        −25,000.00
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Mar 2027
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        2,500.00
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        +12,500.00
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : null}
              {v.narrow ? (
                <div style={st.stack8}>
                  <div style={st.strong14}>Month-end cash, USD (fictional)</div>
                  <ul style={st.plainList}>
                    <li style={st.item}>
                      <div style={st.strong}>Jan 2027</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Close</dt>
                          <dd className={css.num} style={st.pairValue}>
                            15,000.00
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Change</dt>
                          <dd className={css.num} style={st.pairValue}>
                            —
                          </dd>
                        </div>
                      </dl>
                    </li>
                    <li style={st.item}>
                      <div style={st.strong}>Feb 2027</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Close</dt>
                          <dd className={css.num} style={st.pairValue}>
                            −10,000.00
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Change</dt>
                          <dd className={css.num} style={st.pairValue}>
                            −25,000.00
                          </dd>
                        </div>
                      </dl>
                    </li>
                    <li style={st.item}>
                      <div style={st.strong}>Mar 2027</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Close</dt>
                          <dd className={css.num} style={st.pairValue}>
                            2,500.00
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Change</dt>
                          <dd className={css.num} style={st.pairValue}>
                            +12,500.00
                          </dd>
                        </div>
                      </dl>
                    </li>
                  </ul>
                </div>
              ) : null}
              <p style={st.smallMuted}>
                In words: cash closes January at 15,000.00, February at 10,000.00 below zero, and March at 2,500.00.
              </p>
            </section>
          ) : null}
          {v.evO ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>3. Answer in four parts</h3>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Which figures did you use?
                  <select
                    value={v.f?.inp}
                    onChange={v.sf?.inp}
                    id="i1532"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="">Choose</option>
                    <option value="three">January to March closes</option>
                    <option value="mar">March close only</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Largest shortfall
                  <input
                    type="text"
                    inputMode="decimal"
                    id="a1532"
                    value={v.f?.amt}
                    onChange={v.sf?.amt}
                    aria-invalid={v.inv?.amE}
                    aria-describedby="e-a1532"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  />
                </label>
                <label style={st.fieldLabel}>
                  Currency
                  <select
                    value={v.f?.cur}
                    onChange={v.sf?.cur}
                    id="c1532"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="">Choose</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Does March resolve the deficit?
                  <select
                    value={v.f?.dec}
                    onChange={v.sf?.dec}
                    id="d1532"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="">Choose</option>
                    <option value="no">No, the deficit still happened</option>
                    <option value="yes">Yes, it is resolved</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  What can these figures not tell you?
                  <select
                    value={v.f?.lim}
                    onChange={v.sf?.lim}
                    id="l1532"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="">Choose</option>
                    <option value="within">What happened between month-ends</option>
                    <option value="none">Nothing; they are complete</option>
                  </select>
                </label>
              </div>
              {v.amE ? (
                <p role="alert" id="e-a1532" style={st.fieldError}>
                  {v.amE}
                </p>
              ) : null}
              {v.noRes ? (
                <div style={st.row}>
                  <button type="button" onClick={v.check} style={st.buttonPrimary}>
                    Check my answer
                  </button>
                  <button type="button" onClick={v.hint} style={st.button}>
                    Show a hint
                  </button>
                </div>
              ) : null}
              {v.hO ? (
                <p
                  id="h1532"
                  tabIndex={-1}
                  role="status"
                  style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", borderLeft: "3px solid var(--wa)", paddingLeft: "10px" }}
                >
                  Look at each month-end on its own. A later deposit cannot change an earlier balance. This attempt is now marked assisted.
                </p>
              ) : null}
              {v.resO ? (
                <>
                  <div id="r1532" tabIndex={-1} role="status" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <strong style={{ fontSize: "16px" }}>{v.resT}</strong>
                    <span style={{ fontSize: "14px", lineHeight: "1.5" }}>{v.resP}</span>
                  </div>
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Each part is scored on its own</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("24%")}>
                            Part
                          </th>
                          <th scope="col" style={st.columnHead("22%")}>
                            Result
                          </th>
                          <th scope="col" style={st.columnHead("54%")}>
                            Why
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.parts ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th scope="row" style={st.cellHead}>
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cell}>
                              {r?.b}
                            </td>
                            <td className={css.num} style={st.cell}>
                              {r?.c}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>Each part is scored on its own</div>
                      <ul style={st.plainList}>
                        {(v.parts ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Result</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Why</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                            </dl>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" onClick={v.again} style={st.button}>
                      Try again
                    </button>
                  </div>
                </>
              ) : null}
            </section>
          ) : null}
          {v.evO ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>4. An unseen case, one cent apart</h3>
              </div>
              <p style={st.smallMuted}>
                January still closes at 15,000.00 and March at 2,500.00. Only February is different. Choose its close.
              </p>
              <div role="group" aria-label="February close" style={st.wrap8}>
                {(v.cents ?? []).map((o: Values, i0: number) => (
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
              <p style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", fontWeight: "600" }}>February closes at USD {v.febT}.</p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Is February a deficit?
                  <select
                    value={v.u?.d}
                    onChange={v.su?.d}
                    id="u1532"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="">Choose</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  How far below zero?
                  <select
                    value={v.u?.a}
                    onChange={v.su?.a}
                    id="ua1532"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="">Choose</option>
                    <option value="0">Not below zero</option>
                    <option value="1">USD 0.01</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Does March resolve it?
                  <select
                    value={v.u?.r}
                    onChange={v.su?.r}
                    id="ur1532"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="">Choose</option>
                    <option value="no">No, the deficit still happened</option>
                    <option value="yes">Yes, it is resolved</option>
                    <option value="na">There was no deficit</option>
                  </select>
                </label>
              </div>
              <div style={st.row}>
                <button type="button" onClick={v.uCheck} style={st.button}>
                  Check this case
                </button>
              </div>
              {v.uMsg ? (
                <p id="um1532" tabIndex={-1} role="status" style={st.callout}>
                  {v.uMsg}
                </p>
              ) : null}
            </section>
          ) : null}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 290px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Seven days later</h3>
              </div>
              <p style={st.text}>Today is {v.today} (demo clock).</p>
              {v.trNo ? <p style={st.text}>A different case opens on 30 Dec 2026.</p> : null}
              {v.trYes ? (
                <>
                  <p style={st.text}>Closes: April 2,000.00, May 750.00, June −1,250.00, July 300.00.</p>
                  <label style={st.fieldLabel}>
                    First month below zero
                    <select
                      value={v.u?.t}
                      onChange={v.su?.t}
                      id="t1532"
                      style={{
                        minHeight: "44px",
                        boxSizing: "border-box",
                        width: "100%",
                        border: "1px solid var(--mu2)",
                        borderRadius: "8px",
                        padding: "0 12px",
                        background: "var(--bg)",
                        color: "var(--tx)",
                        font: "inherit",
                        fontSize: "14px",
                      }}
                    >
                      <option value="">Choose</option>
                      <option value="5">May</option>
                      <option value="6">June</option>
                      <option value="7">July</option>
                    </select>
                  </label>
                  <div style={st.row}>
                    <button type="button" onClick={v.tCheck} style={st.button}>
                      Check the new case
                    </button>
                  </div>
                  {v.tMsg ? (
                    <p id="tm1532" tabIndex={-1} role="status" style={st.callout}>
                      {v.tMsg}
                    </p>
                  ) : null}
                </>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.week} style={st.button}>
                  {v.wkB}
                </button>
              </div>
              <div style={st.row}>
                <button type="button" aria-disabled="true" aria-describedby="rem1532" style={st.buttonHeld}>
                  ⊘ Remind me
                </button>
              </div>
              <p id="rem1532" style={st.tinyMuted}>
                Unavailable. No message service is allowed in the pilot.
              </p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Your progress</h3>
              </div>
              <div role="group" aria-label="How progress is kept" style={st.wrap8}>
                {(v.mods ?? []).map((o: Values, i0: number) => (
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
              <p style={st.text}>{v.modP}</p>
              {v.revS ? <p style={st.text}>{v.revP}</p> : null}
              <div style={st.row}>
                <button type="button" onClick={v.lcF} style={st.button}>
                  {v.lcB}
                </button>
              </div>
              {v.rev2 ? (
                <div style={st.row}>
                  <button type="button" onClick={v.rev2go} style={st.button}>
                    Start revision 2
                  </button>
                </div>
              ) : null}
              {v.attO ? (
                <ul style={st.plainList}>
                  {(v.atts ?? []).map((a: Values, i0: number) => (
                    <li key={i0} style={{ fontSize: "14px", lineHeight: "1.5" }}>
                      {a?.t}
                    </li>
                  ))}
                </ul>
              ) : null}
              {v.attN ? <p style={st.smallMuted}>No attempts to show.</p> : null}
              <div style={st.row}>
                <button type="button" onClick={v.reload} style={st.button}>
                  Simulate a reload
                </button>
              </div>
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Does it last? Synthetic follow-up</h3>
            </div>
            <p style={st.smallMuted}>These counts are invented to show the arithmetic. No learner is enrolled.</p>
            <dl style={st.factList}>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Enrolled</dt>
                <dd className={css.num} style={st.factValue}>
                  10
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Attempted</dt>
                <dd className={css.num} style={st.factValue}>
                  8
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Completed</dt>
                <dd className={css.num} style={st.factValue}>
                  6
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Returned after seven days</dt>
                <dd className={css.num} style={st.factValue}>
                  4 of 10 enrolled (40%); the 6 who did not return stay in the count
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Second scorer</dt>
                <dd className={css.num} style={st.factValue}>
                  Scorer A: correct. Scorer B: incomplete. Agreed: incomplete, because the currency was missing
                </dd>
              </div>
            </dl>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Catalogue</h3>
            </div>
            <div role="group" aria-label="Show" style={st.wrap8}>
              {(v.cats ?? []).map((o: Values, i0: number) => (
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
            <p style={st.text}>{v.catP}</p>
            {v.catL ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Proposed items</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("22%")}>
                          Item
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          Objective
                        </th>
                        <th scope="col" style={st.columnHead("22%")}>
                          Prerequisites and environment
                        </th>
                        <th scope="col" style={st.columnHead("18%")}>
                          Model family
                        </th>
                        <th scope="col" style={st.columnHead("14%")}>
                          Reviewer
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.catR ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cell}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.c}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.d}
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
                    <div style={st.strong14}>Proposed items</div>
                    <ul style={st.plainList}>
                      {(v.catR ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Objective</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Prerequisites and environment</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Model family</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Reviewer</dt>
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
            <p style={st.tinyMutedText}>Opening an item starts no job and contacts nobody. Specifications have no run link.</p>
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <p style={st.smallMuted}>Break something and see what the learner is told.</p>
            <div style={st.row}>
              <button type="button" aria-pressed={v.rnP} onClick={v.rnF} style={st.choice}>
                RUN-2292 available: {v.rnT}
              </button>
              <button type="button" onClick={v.badAmt} style={st.button}>
                Type “ten thousand”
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
            <h3 style={st.h18}>Attempt checked: 2 of 4 parts</h3>
          </div>
          <p style={st.lead}>
            The figures and the decision are right. The currency and the limitation are missing. You can try again, with a hint if you want
            one; this attempt is kept. This is a fixture; a mockup cannot prove that anything was learned.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              See the result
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
            <h3 style={st.h18}>No released labs in this path</h3>
          </div>
          <p style={st.lead}>No lesson is released yet. This draft can be tried, but it is not counted anywhere.</p>
          <div>
            <button type="button" onClick={v.back?.q} style={st.buttonPrimaryBase}>
              Try the draft lesson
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
            <h3 style={st.h18}>Loading the case</h3>
          </div>
          <p style={st.lead}>The lesson figures are loading. The answer stays hidden until you check yours.</p>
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
            <h3 style={st.h18}>Progress cannot be saved to an account</h3>
          </div>
          <p style={st.lead}>You are not signed in, so attempts stay in this tab. You can still do the whole lesson.</p>
          <div>
            <button type="button" onClick={v.back?.q} style={st.buttonPrimaryBase}>
              Continue in this tab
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
            <h3 style={st.h18}>This lesson changed</h3>
          </div>
          <p style={st.lead}>
            Revision 2 replaced the one you tried. Your earlier attempt is kept as an earlier version and does not count for revision 2.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Start revision 2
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
            <h3 style={st.h18}>That amount could not be read</h3>
          </div>
          <p style={st.lead}>“ten thousand” is still in the field and nothing was scored. Enter an amount such as 10,000.00.</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Correct the amount
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1532() {
  return <IssueScreen issue={1532} screen={Screen} context={Context} view={View} light />;
}
