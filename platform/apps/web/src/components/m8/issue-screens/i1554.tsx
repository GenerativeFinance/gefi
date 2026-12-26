"use client";
// #1554 Scheduled report definition and delivery history
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1554.mjs";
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
        <div style={st.tinyNote}>/reports / Monthly board cash{v.full ? <> / Schedule SCH-007</> : null}</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <p style={st.intro}>{v.inTx} In this demo it is 15 Dec 2026, 11:00 UTC. All data is fictional, and nothing is scheduled or sent.</p>
      </div>
      {v.is?.primary && v.see ? (
        <div style={st.kpiGrid}>
          <Kpi label="Next report" value={v.k1} note={v.k1s} />
          <Kpi label="Cutoff for December" value={v.k2} note={v.k2s} />
          <Kpi label="Recipients" value={v.k3} note={v.k3s} />
          <Kpi label="Undecided or failed deliveries" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.see ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Will December’s board cash report be issued once, to the right people?</h3>
                  <span style={st.pill}>Proposed, not in the product</span>
                </div>
                <p id="out1554" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <p style={st.text}>{v.nx}</p>
                <p style={st.smallMuted}>
                  <strong>Set a cutoff.</strong> It is the moment the cash data is taken from: before the due time, and no more than 48
                  hours before it.
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Report
                    <select value={v.cp} onChange={v.setCp} id="cp1554" style={st.input}>
                      <option value="2026-12">December 2026</option>
                      <option value="2027-01">January 2027</option>
                      <option value="2027-02">February 2027</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Cutoff, London time
                    <input
                      type="datetime-local"
                      id="cv1554"
                      value={v.cv}
                      onChange={v.setCv}
                      aria-invalid={v.inv?.eCv}
                      aria-describedby="e-cv1554"
                      style={{
                        minHeight: "44px",
                        boxSizing: "border-box",
                        width: "100%",
                        border: "1px solid var(--control-border)",
                        borderRadius: "8px",
                        padding: "0 12px",
                        background: "var(--bg)",
                        color: "var(--tx)",
                        font: "inherit",
                        fontSize: "14px",
                        colorScheme: "dark",
                        minWidth: "0",
                      }}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Reason for the change
                    <input
                      type="text"
                      id="cr1554"
                      value={v.cr}
                      onChange={v.setCr}
                      aria-invalid={v.inv?.eCr}
                      aria-describedby="e-cr1554"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.eCv ? (
                  <p role="alert" id="e-cv1554" style={st.fieldError}>
                    {v.eCv}
                  </p>
                ) : null}
                {v.eCr ? (
                  <p role="alert" id="e-cr1554" style={st.fieldError}>
                    {v.eCr}
                  </p>
                ) : null}
                <p style={st.smallMuted}>{v.cN}</p>
                <div style={st.row}>
                  <button type="button" onClick={v.cGo} style={st.buttonPrimary}>
                    Save this cutoff
                  </button>
                  <p style={st.smallMuted}>Only A. Okafor can save it, because it changes the schedule. Saving runs nothing.</p>
                </div>
                {v.mCut ? (
                  <p id="mCut1554" tabIndex={-1} role="status" style={st.callout}>
                    {v.mCut}
                  </p>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>The next three reports</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                    gap: "12px",
                  }}
                >
                  {(v.runs ?? []).map((r: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        border: "1px solid var(--ln)",
                        borderTop: `4px solid ${r?.c}`,
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                        minWidth: "0",
                      }}
                    >
                      <span style={{ fontSize: "13px", color: "var(--mu)" }}>{r?.m}</span>
                      <span className={css.num} style={{ fontSize: "20px", fontWeight: "700", lineHeight: "1.25" }}>
                        {r?.d}
                      </span>
                      <span
                        className={css.num}
                        style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                      >
                        {r?.z}
                      </span>
                      <span
                        className={css.num}
                        style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: r?.sc, overflowWrap: "anywhere" }}
                      >
                        {r?.s}
                      </span>
                      <p style={st.smallMuted}>Cutoff: {r?.k}</p>
                      <p style={st.smallMuted}>Reference: {r?.f}</p>
                    </li>
                  ))}
                </ul>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What is scheduled, and its versions</h3>
                  <span style={st.pill}>Demo data</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <span
                      className={css.num}
                      style={{ fontSize: "14px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                    >
                      Report definition DEF-0007 r3, schedule SCH-007 rev {v.rev}
                    </span>
                    <p style={st.text}>
                      The last business day of each month, 09:00, Europe/London, with bank holidays for England and Wales. Data at most 48
                      hours old. Sent to the role Board cash reader. {v.stN}
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.ruP} onClick={v.ruF} style={st.choice}>
                        Show all the rules: {v.ruT}
                      </button>
                    </div>
                    {v.ruO ? (
                      <dl style={st.factList}>
                        {(v.rules ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </div>
                  <div style={st.stack12min}>
                    <h4 style={st.h14}>Every version of the schedule</h4>
                    <ul style={st.plainList}>
                      {(v.vers ?? []).map((v_0: Values, i0: number) => (
                        <li key={i0} style={st.disclosure}>
                          <button type="button" id={v_0?.id} aria-expanded={v_0?.exp} onClick={v_0?.tog} style={st.disclosureButton}>
                            <span style={st.disclosureText}>
                              <span style={st.stackMin}>
                                <span style={st.strong14}>{v_0?.t}</span>
                                <span style={st.tinyMutedAny}>{v_0?.s}</span>
                              </span>
                              <span style={{ fontSize: "13px", fontWeight: "600", color: v_0?.col }}>{v_0?.r}</span>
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
                              style={{ flex: "none", transform: `rotate(${v_0?.rot})` }}
                            >
                              <path d="M4 7l5 5 5-5" />
                            </svg>
                          </button>
                          {v_0?.open ? (
                            <div style={st.disclosureBody}>
                              <dl style={st.factList}>
                                {(v_0?.d ?? []).map((d: Values, i2: number) => (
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
                    {v.hasPv ? (
                      <>
                        <h4 style={st.h14}>Pauses</h4>
                        <ul style={st.bulletList}>
                          {(v.pvs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.anywhere}>
                              {r?.t}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What was made, and who received it</h3>
                  <span style={st.pill}>Demo data</span>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Reports so far</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("26%")}>
                          Report
                        </th>
                        <th scope="col" style={st.columnHead("22%")}>
                          Made
                        </th>
                        <th scope="col" style={st.columnHead("15%")}>
                          Approved
                        </th>
                        <th scope="col" style={st.columnHead("10%")}>
                          Available
                        </th>
                        <th scope="col" style={st.columnHead("9%")}>
                          Opened
                        </th>
                        <th scope="col" style={st.columnHead("18%")}>
                          Failed or unknown
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.hist ?? []).map((r: Values, i0: number) => (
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
                          <td className={css.num} style={st.cell}>
                            {r?.f}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Reports so far</div>
                    <ul style={st.plainList}>
                      {(v.hist ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Made</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Approved</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Available</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Opened</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Failed or unknown</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.f}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p style={st.small}>{v.cnt}</p>
                <p style={st.smallMuted}>
                  Available: the inbox confirmed it holds the copy. Opened: the person opened it. One never proves the other. An opened copy
                  may have been kept, and cannot be recalled. A usage entry is a count, not a charge.
                </p>
                <div style={st.row}>
                  <div role="group" aria-label="Show one report" style={st.wrap8}>
                    {(v.reps ?? []).map((o: Values, i0: number) => (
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
                  <div style={{ flex: "1 1 300px", minWidth: "0" }}>
                    <p id="rp1554" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.rpT}
                    </p>
                  </div>
                </div>
                <p style={st.small}>{v.rpP}</p>
                {v.needA ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.apGo} style={st.buttonPrimary}>
                      Approve this copy
                    </button>
                    <p style={st.smallMuted}>Only M. Haddad approves. {v.apN}</p>
                  </div>
                ) : null}
                {v.mHis ? (
                  <p id="mHis1554" tabIndex={-1} role="status" style={st.callout}>
                    {v.mHis}
                  </p>
                ) : null}
                {v.ppl ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.ppC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("14%")}>
                              Person
                            </th>
                            <th scope="col" style={st.columnHead("22%")}>
                              Delivery
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Available
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Opened
                            </th>
                            <th scope="col" style={st.columnHead("24%")}>
                              Failed, withheld or unknown
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.pp ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>{v.ppC}</div>
                        <ul style={st.plainList}>
                          {(v.pp ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Delivery</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Available</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Opened</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Failed, withheld or unknown</dt>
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
                {v.noN ? (
                  <p style={st.smallMuted}>
                    Names and delivery results are shown only to A. Okafor and R. Lindqvist, so that no recipient learns who else is on the
                    list.
                  </p>
                ) : null}
              </section>
              {v.op ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Did T. Weber get November’s report?</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p id="un1554" tabIndex={-1} role="status" style={st.answer}>
                    {v.uT}
                  </p>
                  <p style={st.text}>{v.uP}</p>
                  {v.uAny ? (
                    <div style={st.stack12min}>
                      <div style={st.stack6}>
                        <h4 style={st.h14}>Duplicate check for DLV-0093</h4>
                        <dl
                          style={{
                            margin: "0",
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 175px), 1fr))",
                            gap: "8px",
                          }}
                        >
                          {(v.uD ?? []).map((r: Values, i0: number) => (
                            <div
                              key={i0}
                              style={{
                                background: "var(--bg)",
                                border: "1px solid var(--ln)",
                                borderRadius: "8px",
                                padding: "8px 10px",
                                fontSize: "13px",
                                lineHeight: "1.45",
                                minWidth: "0",
                              }}
                            >
                              <dt style={st.muted}>{r?.a}</dt>
                              <dd className={css.num} style={{ margin: "0", fontWeight: "600", overflowWrap: "anywhere" }}>
                                {r?.b}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                          gap: "16px",
                          alignItems: "start",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Demo: what the inbox does next
                          <select value={v.ia} onChange={v.setIa} id="ia1554" style={st.input}>
                            <option value="yes">It answers: the copy is there</option>
                            <option value="no">It answers: the copy is not there</option>
                            <option value="lost">It does not answer</option>
                            <option value="off">It cannot be reached</option>
                          </select>
                        </label>
                        <div style={{ alignSelf: "end" }}>
                          <div style={st.row}>
                            {v.uC ? (
                              <button type="button" onClick={v.chkGo} style={st.buttonPrimary}>
                                Check the inbox
                              </button>
                            ) : null}
                            {v.uR ? (
                              <button type="button" onClick={v.retGo} style={st.button}>
                                Send the same copy again
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}
                  {v.mUnd ? (
                    <p id="mUnd1554" tabIndex={-1} role="status" style={st.callout}>
                      {v.mUnd}
                    </p>
                  ) : null}
                </section>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Pause, run a missed period, or correct a report</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <div role="group" aria-label="Action" style={st.wrap8}>
                  {(v.oas ?? []).map((o: Values, i0: number) => (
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
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  {v.oBf ? (
                    <label style={st.fieldLabel}>
                      Period to run
                      <select value={v.bp} onChange={v.setBp} id="bp1554" style={st.input}>
                        <option value="2026-08">August 2026</option>
                        <option value="2026-09">September 2026</option>
                        <option value="2026-10">October 2026</option>
                        <option value="2026-11">November 2026</option>
                        <option value="2026-12">December 2026</option>
                      </select>
                    </label>
                  ) : null}
                  {v.oCo ? (
                    <label style={st.fieldLabel}>
                      Report to correct
                      <select value={v.kp} onChange={v.setKp} id="kp1554" style={st.input}>
                        <option value="2026-09">September 2026</option>
                        <option value="2026-10">October 2026</option>
                        <option value="2026-11">November 2026</option>
                      </select>
                    </label>
                  ) : null}
                  <label style={st.fieldLabel}>
                    Reason, kept with the history
                    <input
                      type="text"
                      id="or1554"
                      value={v.orr}
                      onChange={v.setOr}
                      aria-invalid={v.inv?.eOr}
                      aria-describedby="e-or1554"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.eOr ? (
                  <p role="alert" id="e-or1554" style={st.fieldError}>
                    {v.eOr}
                  </p>
                ) : null}
                <p id="op1554" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.oT}
                </p>
                <p style={st.small}>{v.oP}</p>
                <div style={st.stack6}>
                  <h4 style={st.h14}>Duplicate check</h4>
                  <dl
                    style={{
                      margin: "0",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 175px), 1fr))",
                      gap: "8px",
                    }}
                  >
                    {(v.oD ?? []).map((r: Values, i0: number) => (
                      <div
                        key={i0}
                        style={{
                          background: "var(--bg)",
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          padding: "8px 10px",
                          fontSize: "13px",
                          lineHeight: "1.45",
                          minWidth: "0",
                        }}
                      >
                        <dt style={st.muted}>{r?.a}</dt>
                        <dd className={css.num} style={{ margin: "0", fontWeight: "600", overflowWrap: "anywhere" }}>
                          {r?.b}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <div style={st.row}>
                  <button type="button" onClick={v.oGo} style={st.buttonPrimary}>
                    {v.oB}
                  </button>
                  <p style={st.smallMuted}>A. Okafor or R. Lindqvist can do this. Nothing real is run or sent.</p>
                </div>
                {v.mOp ? (
                  <p id="mOp1554" tabIndex={-1} role="status" style={st.callout}>
                    {v.mOp}
                  </p>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Test December before it is real</h3>
                  <span style={st.pill}>Test only, never history</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <label style={st.fieldLabel}>
                    What happens in the test
                    <select value={v.tc} onChange={v.setTc} id="tc1554" style={st.input}>
                      <option value="norm">Nothing goes wrong</option>
                      <option value="two">Two start signals, at 09:00 and 09:02</option>
                      <option value="lost">The answer is lost, and the signal is sent again</option>
                      <option value="half">Source right withdrawn halfway</option>
                      <option value="after">Source right withdrawn before delivery</option>
                      <option value="before">Source right ended before the start</option>
                      <option value="ref">Data refreshed after the cutoff</option>
                      <option value="chg">Data changed between two attempts</option>
                      <option value="empty">No cash rows in the period</option>
                      <option value="off">M. Haddad’s inbox is offline</option>
                      <option value="off3">M. Haddad’s inbox stays offline</option>
                      <option value="fail">Every attempt fails</option>
                      <option value="late">Started more than an hour late</option>
                    </select>
                  </label>
                  <div style={st.stack6min}>
                    <p id="te1554" tabIndex={-1} role="status" style={st.answer}>
                      {v.tT}
                    </p>
                    <p style={st.small}>{v.tP}</p>
                  </div>
                </div>
                {v.tRan ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.stack12min}>
                      <h4 style={st.h14}>What happened</h4>
                      <ol
                        style={{
                          margin: "0",
                          paddingLeft: "20px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                          fontSize: "13px",
                          lineHeight: "1.5",
                        }}
                      >
                        {(v.tS ?? []).map((r: Values, i0: number) => (
                          <li key={i0} className={css.num} style={st.anywhere}>
                            {r?.t}
                          </li>
                        ))}
                      </ol>
                      {v.tF ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.tGo} style={st.buttonPrimary}>
                            {v.tB}
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <div style={st.stack12min}>
                      <dl style={st.factList}>
                        {(v.tC ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {v.tPp ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>Who has it, in this test</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("34%")}>
                                    Person
                                  </th>
                                  <th scope="col" style={st.columnHead("66%")}>
                                    Result
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.tR ?? []).map((r: Values, i0: number) => (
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
                              <div style={st.strong14}>Who has it, in this test</div>
                              <ul style={st.plainList}>
                                {(v.tR ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Result</dt>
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
                    </div>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Check a clock change or a month end</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.box}>
                    <label style={st.fieldLabel}>
                      Clock change to check, London time
                      <input
                        type="datetime-local"
                        id="cl1554"
                        value={v.cl}
                        onChange={v.setCl}
                        aria-invalid={v.inv?.eCl}
                        aria-describedby="e-cl1554"
                        style={{
                          minHeight: "44px",
                          boxSizing: "border-box",
                          width: "100%",
                          border: "1px solid var(--control-border)",
                          borderRadius: "8px",
                          padding: "0 12px",
                          background: "var(--bg)",
                          color: "var(--tx)",
                          font: "inherit",
                          fontSize: "14px",
                          colorScheme: "dark",
                          minWidth: "0",
                        }}
                      />
                    </label>
                    {v.eCl ? (
                      <p role="alert" id="e-cl1554" style={st.fieldError}>
                        {v.eCl}
                      </p>
                    ) : null}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                      <button type="button" aria-pressed={v.q1p} onClick={v.q1} style={st.choice}>
                        28 Mar 2027, 01:30
                      </button>
                      <button type="button" aria-pressed={v.q2p} onClick={v.q2} style={st.choice}>
                        25 Oct 2026, 01:30
                      </button>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        If the time is skipped
                        <select value={v.sk} onChange={v.setSk} id="sk1554" style={st.input}>
                          <option value="shift_forward">Move forward</option>
                          <option value="do_not_run">Do not run</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        If the time happens twice
                        <select value={v.rp2} onChange={v.setRp} id="rs1554" style={st.input}>
                          <option value="first">Use the first</option>
                          <option value="second">Use the second</option>
                        </select>
                      </label>
                    </div>
                    <p id="cr1554b" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.clT}
                    </p>
                    <p style={st.smallMuted}>{v.clP}</p>
                  </div>
                  <div style={st.box}>
                    <label style={st.fieldLabel}>
                      Month end to check
                      <select value={v.mo2} onChange={v.setMo} id="mo1554" style={st.input}>
                        <option value="2026-09">September 2026</option>
                        <option value="2026-10">October 2026</option>
                        <option value="2026-11">November 2026</option>
                        <option value="2026-12">December 2026</option>
                        <option value="2027-01">January 2027</option>
                        <option value="2027-02">February 2027</option>
                        <option value="2027-03">March 2027</option>
                        <option value="2027-04">April 2027</option>
                        <option value="2027-05">May 2027</option>
                        <option value="2027-06">June 2027</option>
                        <option value="2027-07">July 2027</option>
                        <option value="2027-08">August 2027</option>
                        <option value="2027-09">September 2027</option>
                        <option value="2027-10">October 2027</option>
                        <option value="2027-11">November 2027</option>
                        <option value="2027-12">December 2027</option>
                      </select>
                    </label>
                    <p id="mt1554" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.moT}
                    </p>
                    <h4 style={st.h14}>Due date under each calendar</h4>
                    <dl style={st.factList}>
                      {(v.moR ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p style={st.tinyMutedText}>The official holiday list could not be checked for late additions.</p>
                  </div>
                </div>
              </section>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Your own copies</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p id="in1554" tabIndex={-1} role="status" style={st.textStrong}>
                    {v.inT}
                  </p>
                  {v.inH ? (
                    <ul
                      style={{
                        listStyle: "none",
                        margin: "0",
                        padding: "0",
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                        gap: "8px",
                      }}
                    >
                      {(v.inb ?? []).map((r: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            border: "1px solid var(--ln)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "8px 16px",
                            justifyContent: "space-between",
                            alignItems: "center",
                          }}
                        >
                          <span style={{ display: "flex", flexDirection: "column", minWidth: "0", fontSize: "14px" }}>
                            <strong>{r?.t}</strong>
                            <span style={{ fontSize: "13px", color: "var(--mu)" }}>{r?.s}</span>
                          </span>
                          {r?.can ? (
                            <button type="button" onClick={r?.go} style={st.button}>
                              {r?.b}
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {v.mIn ? (
                    <p id="mIn1554" tabIndex={-1} role="status" style={st.callout}>
                      {v.mIn}
                    </p>
                  ) : null}
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Not available here</h3>
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                      gap: "12px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.stack6min}>
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="ha1554" style={st.buttonHeld}>
                          ⊘ Start the real schedule
                        </button>
                      </div>
                      <p id="ha1554" style={st.tinyMuted}>
                        Unavailable. The product has no report timer.
                      </p>
                    </div>
                    <div style={st.stack6min}>
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="hb1554" style={st.buttonHeld}>
                          ⊘ Send by email
                        </button>
                      </div>
                      <p id="hb1554" style={st.tinyMuted}>
                        Unavailable. Email is not part of the pilot.
                      </p>
                    </div>
                    <div style={st.stack6min}>
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="hc1554" style={st.buttonHeld}>
                          ⊘ Deliver outside
                        </button>
                      </div>
                      <p id="hc1554" style={st.tinyMuted}>
                        Unavailable in the pilot. Someone without access may get a total from private data only if the data owner approves
                        that share: the person, the purpose and the end date.
                      </p>
                    </div>
                    <div style={st.stack6min}>
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="hd1554" style={st.buttonHeld}>
                          ⊘ Charge for usage
                        </button>
                      </div>
                      <p id="hd1554" style={st.tinyMuted}>
                        Unavailable. Usage is counted, never charged.
                      </p>
                    </div>
                  </div>
                </section>
              </div>
              <div style={st.box}>
                <button type="button" id="wfB" aria-expanded={v.wfX} onClick={v.wfF} style={st.cardToggle}>
                  Where these figures come from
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
                    style={st.noShrink}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
                {v.wfO ? (
                  <>
                    <p style={st.smallMuted}>Each value, its proposed field name and its source.</p>
                    <ul style={st.plainList}>
                      <li style={st.logEntry}>
                        <strong>Due time, time zone, business calendar, clock-change choices</strong>
                        <br />
                        localDate, dueAt, timeZone, localTime, calendarId, holidays, clock
                        <br />
                        <span style={st.muted}>
                          Calculated here with the rules of pull request #1871, open and not in the product. Bank holidays: England and
                          Wales, 2026 and 2027.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Data at most 48 hours old, 3 attempts, 3 copies for each period, approval rule</strong>
                        <br />
                        maximumSnapshotAgeHours, maximumAttempts, usageCap, approvalRequired
                        <br />
                        <span style={st.muted}>Demo values for fields proposed in pull request #1871.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Cutoff, recipient role, reason for each version, undecided delivery, limit of 3 delivery tries</strong>
                        <br />
                        None yet
                        <br />
                        <span style={st.muted}>Added for this design. No code has them, so they were not compared with it.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Made, approved, available, opened, failed or withheld</strong>
                        <br />
                        attempts, approved, deliveries, usage
                        <br />
                        <span style={st.muted}>
                          Demo data, worked out with the rules of pull request #1871. 1,500 random histories gave the same results in both.
                          The proposed code only knows whether the inbox took a copy, so tries with no answer, and what follows them, were
                          not compared.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>One period is never issued twice after a schedule change</strong>
                        <br />
                        None yet
                        <br />
                        <span style={st.muted}>
                          Open point in the proposed code: in pull request #1871 a new schedule version would allow a second copy of
                          November. This page adds a rule that refuses it.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Cash data</strong>
                        <br />
                        DS-031
                        <br />
                        <span style={st.muted}>
                          Demo ledger. No cash figures are shown, because the decision does not need them. This report is not the committee
                          memo RPT-0042.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>People, ids, dates and times</strong>
                        <br />
                        None
                        <br />
                        <span style={st.muted}>Fictional.</span>
                      </li>
                    </ul>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {v.noS ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>No schedule yet</h3>
              </div>
              <p id="nt1554" tabIndex={-1} role="status" style={st.answer}>
                Nothing is scheduled, so no report is due.
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                The report definition DEF-0007 r3 exists. Without a schedule there are no due times, copies or deliveries to show.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.addS} style={st.buttonPrimary}>
                  Add the demo schedule
                </button>
                <p style={st.smallMuted}>
                  Only A. Okafor can add it. This loads the original example, so earlier changes in this demo are cleared.
                </p>
              </div>
              {v.mNo ? (
                <p id="mNo1554" tabIndex={-1} role="status" style={st.callout}>
                  {v.mNo}
                </p>
              ) : null}
            </section>
          ) : null}
          {v.twV ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Reports sent to you</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="in1554" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.inT}
                </p>
                {v.inH ? (
                  <ul
                    style={{
                      listStyle: "none",
                      margin: "0",
                      padding: "0",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                      gap: "8px",
                    }}
                  >
                    {(v.inb ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          padding: "10px 12px",
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "8px 16px",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <span style={{ display: "flex", flexDirection: "column", minWidth: "0", fontSize: "14px" }}>
                          <strong>{r?.t}</strong>
                          <span style={{ fontSize: "13px", color: "var(--mu)" }}>{r?.s}</span>
                        </span>
                        {r?.can ? (
                          <button type="button" onClick={r?.go} style={st.button}>
                            {r?.b}
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {v.mIn ? (
                  <p id="mIn1554" tabIndex={-1} role="status" style={st.callout}>
                    {v.mIn}
                  </p>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Why you see only this</h3>
                </div>
                <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                  You see your own copies and nothing about other people. If you expected a report that is not here, ask A. Okafor.
                </p>
              </section>
            </>
          ) : null}
          {v.jpV ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Your access to this report has ended</h3>
              </div>
              <p id="x1554" tabIndex={-1} role="status" style={st.answer}>
                You cannot see this schedule or open its reports.
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                Project PRJ-014 stays open to you. If you still need this report, ask A. Okafor.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.oldGo} style={st.button}>
                  Try an old link to a copy
                </button>
              </div>
              {v.mJp ? (
                <p id="mJp1554" tabIndex={-1} role="status" style={st.callout}>
                  {v.mJp}
                </p>
              ) : null}
            </section>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <label style={st.fieldLabel}>
                Acting as
                <select value={v.who} onChange={v.setWho} id="who1554" style={st.input}>
                  <option value="AO">A. Okafor, treasurer and owner</option>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="TW">T. Weber, independent validator</option>
                  <option value="JP">J. Park, read-only</option>
                </select>
              </label>
              {v.canN ? (
                <label style={st.checkRow}>
                  <input type="checkbox" checked={!!v.none} onChange={v.setNone} style={st.checkbox} />
                  Show the page with no schedule
                </label>
              ) : null}
            </div>
            <p style={st.smallMuted}>
              A. Okafor sets cutoffs. A. Okafor or R. Lindqvist runs the schedule. M. Haddad approves copies that need it.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you did in this demo</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.op ? (
              <>
                {v.logNone ? (
                  <p style={st.smallMuted}>Nothing yet. Saved changes, actions, openings and refusals are listed here. Tests are not.</p>
                ) : null}
                <ul style={st.bulletList}>
                  {(v.log ?? []).map((l: Values, i0: number) => (
                    <li key={i0} className={css.num} style={st.anywhere}>
                      {l?.t}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {v.noOp ? <p style={st.smallMuted}>{v.lgT}</p> : null}
          </section>
        </div>
      ) : null}
      {v.noAcc ? (
        <div role="alert" id="noacc" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>{v.naH}</h3>
          </div>
          <p style={st.lead}>{v.naP}</p>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Example: December’s cutoff is saved</h3>
          </div>
          <p style={st.lead}>
            Example, seen as A. Okafor: they set it to Wed 30 Dec 2026, 17:00 GMT. That made schedule version rev 4, used from December. The
            report is due Thu 31 Dec 2026, 09:00 GMT. Nothing was run. Next, settle delivery DLV-0093 to T. Weber. The button loads this
            example and resets the demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              See the schedule with the cutoff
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
            <h3 style={st.h18}>No schedule yet</h3>
          </div>
          <p style={st.lead}>
            Example, seen as A. Okafor: the report definition DEF-0007 r3 exists, but nothing is scheduled. There are no due times, copies
            or deliveries to show. A. Okafor can add the demo schedule. The button loads this example and resets the demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page with no schedule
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
            <h3 style={st.h18}>Reading the schedule and its deliveries</h3>
          </div>
          <p style={st.lead}>
            No due time or delivery result is shown until both have been read. A missing answer from an inbox is shown as undecided, never
            as delivered.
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
            <h3 style={st.h18}>Your access to this report has ended</h3>
          </div>
          <p style={st.lead}>
            Example, seen as J. Park: they still read project PRJ-014, but their access to this report has ended. The page shows them no
            names, numbers, dates or history of it, and refuses old links. A. Okafor decides who gets it. The button loads this example and
            resets the demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimary}>
              See the page as J. Park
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
            <h3 style={st.h18}>The data was refreshed after the cutoff</h3>
          </div>
          <p style={st.lead}>
            Example, seen as A. Okafor: in this December test the cash data was refreshed on 31 Dec 2026 at 08:20 GMT, after the cutoff of
            30 Dec, 17:00 GMT. The copy is labelled and waits for M. Haddad, so nobody has it yet. The button loads this example and resets
            the demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the test that needs a review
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
            <h3 style={st.h18}>A source right was withdrawn halfway</h3>
          </div>
          <p style={st.lead}>
            Example, seen as A. Okafor: in this December test the right to the cash data ended while the report was being made. Attempt 1
            was withheld: no copy, no usage entry, and nobody received anything. Restore the right and try again. The button loads this
            example and resets the demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the withheld attempt
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1554() {
  return <IssueScreen issue={1554} screen={Screen} context={Context} view={View} />;
}
