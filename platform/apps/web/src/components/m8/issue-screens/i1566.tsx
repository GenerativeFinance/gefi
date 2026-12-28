"use client";
// #1566 Permitted funding activities by kind of funding
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1566.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · PRJ-023</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/funding</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <p style={st.intro}>{v.h1P}</p>
      </div>
      {v.is?.primary && v.see ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.k1l} value={v.k1} note={v.k1s} />
          <Kpi label="Policy for grants" value={v.k2} note={v.k2s} />
          <Kpi label="Last allowed day" value={v.k3} note={v.k3s} />
          <Kpi label="Switched off" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.see ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What may I do with a research grant today?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                {v.cxO ? (
                  <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>{v.cx}</p>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <p id="out1566" tabIndex={-1} role="status" style={st.answerLarge}>
                      {v.hT}
                    </p>
                    <p style={st.text}>{v.hP}</p>
                    {v.hK ? <p style={st.text}>{v.hK}</p> : null}
                    <p style={st.text}>{v.nx}</p>
                    <div style={st.row}>
                      {v.okN ? (
                        <button type="button" onClick={v.openN} id="op1566" style={st.buttonPrimary}>
                          Review notice NTC-0912
                        </button>
                      ) : null}
                      {v.brk ? (
                        <button type="button" onClick={v.again} style={st.buttonPrimary}>
                          Read the policy records again
                        </button>
                      ) : null}
                      {v.noN ? (
                        <button type="button" onClick={v.openN} id="op1566" style={st.button}>
                          Review notice NTC-0912
                        </button>
                      ) : null}
                    </div>
                    {v.mN ? (
                      <p id="mN1566" tabIndex={-1} role="status" style={st.callout}>
                        {v.mN}
                      </p>
                    ) : null}
                  </div>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>On a research grant, {v.youR}</h4>
                    <ul
                      aria-label="Actions on a research grant"
                      style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column" }}
                    >
                      {(v.g5 ?? []).map((a: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            justifyContent: "space-between",
                            gap: "0 12px",
                            padding: "7px 0",
                            borderBottom: "1px solid var(--ln)",
                            fontSize: "13px",
                            lineHeight: "1.45",
                          }}
                        >
                          <span style={st.anywhere}>{a?.t}</span>
                          <span style={{ fontWeight: "600", color: a?.c }}>{a?.r}</span>
                        </li>
                      ))}
                    </ul>
                    <p style={st.tinyMutedText}>
                      The other 11 actions, such as paying or introducing an investor, are switched off for everyone.
                    </p>
                  </div>
                </div>
                <p style={st.smallMuted}>
                  POL-FUND r3 does not allow any further step outside this demo. It is a demo policy, not legal advice.
                </p>
                {v.nt ? (
                  <div style={st.box}>
                    <div style={st.rowBetween}>
                      <h4 id="nt1566" tabIndex={-1} style={{ margin: "0", fontSize: "15px", lineHeight: "1.4" }}>
                        Applied Climate Data Call (demo), NTC-0912 revision 3
                      </h4>
                      <button type="button" onClick={v.closeN} style={st.button}>
                        Close notice
                      </button>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                        gap: "8px",
                        alignItems: "start",
                      }}
                    >
                      <dl style={st.factList}>
                        {(v.nd1 ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <dl style={st.factList}>
                        {(v.nd2 ?? []).map((e: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{e?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {e?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    <p style={st.tinyMutedText}>
                      Fictional notice with demo data. You can read it here. You cannot apply, save, export or contact the funder.
                    </p>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Why is every other kind unavailable?</h3>
                  <span style={st.pill}>Answer simulated here, reasons proposed</span>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.knT}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("18%")}>
                          Kind of funding
                        </th>
                        <th scope="col" style={st.columnHead("12%")}>
                          Answer
                        </th>
                        <th scope="col" style={st.columnHead("33%")}>
                          Why
                        </th>
                        <th scope="col" style={st.columnHead("37%")}>
                          What would have to change
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.kinds ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.t}
                          </th>
                          <td className={css.num} style={st.cell}>
                            <strong style={{ color: r?.c }}>{r?.a}</strong>
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.w}
                          </td>
                          <td className={css.num} style={st.cell}>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "center" }}>
                              <span style={{ flex: "1 1 150px", minWidth: "0" }}>{r?.n}</span>
                              {r?.q ? (
                                <div style={st.noShrink}>
                                  <button type="button" onClick={r?.go} aria-label={r?.al} style={st.button}>
                                    Ask for a review
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>{v.knT}</div>
                    <ul style={st.plainList}>
                      {(v.kinds ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.t}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Answer</dt>
                              <dd className={css.num} style={st.factValue}>
                                <strong style={{ color: r?.c }}>{r?.a}</strong>
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Why</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.w}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What would have to change</dt>
                              <dd className={css.num} style={st.factValue}>
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "center" }}>
                                  <span style={{ flex: "1 1 150px", minWidth: "0" }}>{r?.n}</span>
                                  {r?.q ? (
                                    <div style={st.noShrink}>
                                      <button type="button" onClick={r?.go} aria-label={r?.al} style={st.button}>
                                        Ask for a review
                                      </button>
                                    </div>
                                  ) : null}
                                </div>
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p style={st.tinyMutedText}>
                  Today the rule stops every kind except a grant before it reads any policy record. The reasons above explain what the
                  records say. Showing them is proposed. For every kind except a grant, a yes from product counsel opens nothing alone: a
                  separate release is needed too.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which rule answers for a person, kind, action and date?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "end" }}>
                      <label
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          fontSize: "13px",
                          fontWeight: "600",
                          flex: "1 1 252px",
                          minWidth: "0",
                        }}
                      >
                        Person
                        <select value={v.cW} onChange={v.setCW} id="cw1566" style={st.input}>
                          <option value="RL">R. Lindqvist, analyst</option>
                          <option value="MH">M. Haddad, reviewer</option>
                          <option value="AO">A. Okafor, treasurer and owner</option>
                          <option value="AD">Administrator (test role)</option>
                          <option value="JP">J. Park, read-only</option>
                        </select>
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
                        Date
                        <input
                          type="date"
                          id="cd1566"
                          value={v.cD}
                          onChange={v.setCD}
                          aria-invalid={v.inv?.eC}
                          aria-describedby="e-cd1566"
                          style={st.input}
                        />
                      </label>
                    </div>
                    {v.eC ? (
                      <p role="alert" id="e-cd1566" style={st.fieldError}>
                        {v.eC}
                      </p>
                    ) : null}
                    <label style={st.fieldLabel}>
                      Kind of funding
                      <select value={v.cK} onChange={v.setCK} id="ck1566" style={st.input}>
                        <option value="grant">Research grant</option>
                        <option value="research_sponsorship">Corporate R&amp;D sponsorship</option>
                        <option value="task_bounty">Task bounty</option>
                        <option value="licensing">Licensing</option>
                        <option value="loan">Loan</option>
                        <option value="equity">Equity</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Action
                      <select value={v.cA} onChange={v.setCA} id="ca1566" style={st.input}>
                        <option value="review">Review a demo notice</option>
                        <option value="read">Open other funding records</option>
                        <option value="change">Change</option>
                        <option value="download">Download</option>
                        <option value="queue">Put in a queue</option>
                        <option value="investor_introduction">Introduce an investor</option>
                        <option value="lender_introduction">Introduce a lender</option>
                        <option value="personalized_advice">Personal advice</option>
                        <option value="securities_placement">Place securities</option>
                        <option value="transaction_fee">Charge a fee on a deal</option>
                        <option value="order_routing">Route an order</option>
                        <option value="escrow">Hold money in escrow</option>
                        <option value="payment">Pay</option>
                        <option value="payout">Pay out</option>
                        <option value="external_submission">Submit outside GeFi</option>
                        <option value="partner_referral">Refer to a partner</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Also change one thing
                      <select value={v.cX} onChange={v.setCX} id="cx1566" style={st.input}>
                        <option value="">Nothing else</option>
                        <option value="org">Another organisation</option>
                        <option value="inst">Institution: Northwind Field Research, Inc. (demo)</option>
                        <option value="sell">Another seller</option>
                        <option value="eu">Territory: European Union</option>
                        <option value="use">Another use</option>
                        <option value="fee">Pay: a fixed service fee</option>
                        <option value="deal">Pay: a fee on the deal</option>
                        <option value="pilot">The staging pilot</option>
                        <option value="norm">Normal use, outside a test</option>
                        <option value="real">Real financial records</option>
                        <option value="proj">A project name added to the request</option>
                      </select>
                    </label>
                    <h4 style={st.h14}>Also checked</h4>
                    <dl style={st.factList}>
                      {(v.ctx ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <div style={st.stack12min}>
                    <p id="ck_1566" tabIndex={-1} role="status" style={st.answer}>
                      {v.cT}
                    </p>
                    <p style={st.small}>{v.cP}</p>
                    <h4 style={st.h14}>Eight rules, in this order. The first “No” is the answer.</h4>
                    <ol
                      aria-label="Order of the rules"
                      style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column" }}
                    >
                      {(v.path ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            display: "grid",
                            gridTemplateColumns: "22px minmax(0, 1fr) auto",
                            gap: "0 8px",
                            padding: "7px 8px",
                            borderRadius: "6px",
                            outline: x?.o,
                            fontSize: "13px",
                            lineHeight: "1.45",
                            color: x?.f,
                          }}
                        >
                          <span className={css.num}>{x?.i}</span>
                          <span style={st.anywhere}>{x?.t}</span>
                          <span style={{ fontWeight: "600", color: x?.c }}>{x?.r}</span>
                        </li>
                      ))}
                    </ol>
                    <div style={st.row}>
                      <button type="button" onClick={v.recC} style={st.buttonPrimary}>
                        Record this check
                      </button>
                    </div>
                    {v.mC ? (
                      <p id="mC1566" tabIndex={-1} role="status" style={st.callout}>
                        {v.mC}
                      </p>
                    ) : null}
                    <p style={st.tinyMutedText}>
                      Looking changes nothing. A button and a direct request use the same rule here. This is checked on this page, not on a
                      server.
                    </p>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is waiting work checked again when it runs?</h3>
                  <span style={st.pill}>What-if, proposed</span>
                </div>
                <p id="jb1566" tabIndex={-1} role="status" style={st.answer}>
                  {v.jT}
                </p>
                <p style={st.smallMuted}>
                  JOB-0107: R. Lindqvist asked on 15 Dec 2026, 10:30 UTC to review NTC-0912 revision 3. The job keeps the question, never
                  the answer. Putting work in a queue is itself blocked today, so this only shows how a second check would work.
                </p>
                <div role="group" aria-label="Day the job runs" style={st.wrap8}>
                  {(v.jds ?? []).map((o: Values, i0: number) => (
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
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <label style={st.fieldLabel}>
                      Policy records on that day
                      <select value={v.jP} onChange={v.setJP} id="jp1566" style={st.input}>
                        <option value="current">As recorded: r3 and r2</option>
                        <option value="none">No policy records</option>
                        <option value="stopped">What-if: r4 refuses from 15 Dec, r3 still open</option>
                        <option value="replaced">What-if: r3 closed 15 Dec, r4 refuses from 16 Dec</option>
                        <option value="renewed">What-if: r4 allows from 1 Apr, after r3</option>
                        <option value="overlap">What-if: r4 allows from 15 Mar, before r3 ends</option>
                        <option value="sponsorshipYes">What-if: r4 says yes to sponsorship</option>
                        <option value="broken">Test: one entry cannot be read</option>
                      </select>
                    </label>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "end" }}>
                      <label
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          fontSize: "13px",
                          fontWeight: "600",
                          flex: "1 1 210px",
                          minWidth: "0",
                        }}
                      >
                        Role of R. Lindqvist on that day
                        <select value={v.jR} onChange={v.setJR} id="jr1566" style={st.input}>
                          <option value="analyst">Analyst</option>
                          <option value="reviewer">Reviewer</option>
                          <option value="owner">Owner</option>
                          <option value="administrator">Administrator</option>
                          <option value="viewer">Read-only</option>
                        </select>
                      </label>
                      <button type="button" onClick={v.recJ} style={st.button}>
                        Record this what-if run
                      </button>
                    </div>
                    {v.mJ ? (
                      <p id="mJ1566" tabIndex={-1} role="status" style={st.callout}>
                        {v.mJ}
                      </p>
                    ) : null}
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                      gap: "10px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.box}>
                      <h4 style={st.h14}>When it was placed</h4>
                      <span
                        className={css.num}
                        style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                      >
                        {v.j0}
                      </span>
                      <p style={st.smallMuted}>{v.j0p}</p>
                    </div>
                    <div style={st.box}>
                      <h4 style={st.h14}>When it runs</h4>
                      <span
                        className={css.num}
                        style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: v.j1c, overflowWrap: "anywhere" }}
                      >
                        {v.j1}
                      </span>
                      <p style={st.smallMuted}>{v.j1p}</p>
                    </div>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Activity record</h3>
                  <span style={st.pill}>Demo data, proposed</span>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.arT}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("18%")}>
                          Check
                        </th>
                        <th scope="col" style={st.columnHead("15%")}>
                          Asked by and for
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          Question
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Answer
                        </th>
                        <th scope="col" style={st.columnHead("17%")}>
                          Decision used
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.rec ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.n}
                          </th>
                          <td className={css.num} style={st.cell}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.q}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.a}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.d}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>{v.arT}</div>
                    <ul style={st.plainList}>
                      {(v.rec ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.n}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Asked by and for</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Question</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.q}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Answer</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.a}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Decision used</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {v.recM ? (
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.recP} onClick={v.recF} style={st.choice}>
                      {v.recT}
                    </button>
                  </div>
                ) : null}
                <p style={st.tinyMutedText}>
                  The first three are examples from earlier today. Every check you run adds a line, also a refused one. No field can hold
                  text from counsel. Today’s rule leaves the policy revision empty when a decision is missing, ended or in conflict. “Seen”
                  names only decisions that cover exactly the values asked; it is proposed.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Ask product counsel to review a kind of funding</h3>
                  <span style={st.pill}>Simulated here, not sent</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <p style={st.small}>
                      The request holds exactly five values from lists, no free text. <strong>Not included:</strong> project name, legal
                      entity, amounts, runs and documents. Who saved it, and when, stays in GeFi.
                    </p>
                    <label style={st.fieldLabel}>
                      Kind of funding
                      <select
                        value={v.fK}
                        onChange={v.setFK}
                        id="fk1566"
                        aria-invalid={v.inv?.eK}
                        aria-describedby="e-fk1566"
                        style={st.input}
                      >
                        <option value="">Choose a kind</option>
                        <option value="grant">Research grant</option>
                        <option value="research_sponsorship">Corporate R&amp;D sponsorship</option>
                        <option value="task_bounty">Task bounty</option>
                        <option value="licensing">Licensing</option>
                        <option value="loan">Loan</option>
                        <option value="equity">Equity</option>
                      </select>
                    </label>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Territory
                        <select
                          value={v.fT}
                          onChange={v.setFT}
                          id="ft1566"
                          aria-invalid={v.inv?.eT}
                          aria-describedby="e-ft1566"
                          style={st.input}
                        >
                          <option value="">Choose a territory</option>
                          <option value="US">United States</option>
                          <option value="EU">European Union</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        Role
                        <select
                          value={v.fR}
                          onChange={v.setFR}
                          id="fr1566"
                          aria-invalid={v.inv?.eR}
                          aria-describedby="e-fr1566"
                          style={st.input}
                        >
                          <option value="">Choose a role</option>
                          <option value="analyst">Analyst</option>
                          <option value="reviewer">Reviewer</option>
                          <option value="owner">Owner</option>
                          <option value="administrator">Administrator</option>
                          <option value="viewer">Read-only</option>
                        </select>
                      </label>
                    </div>
                    {v.eK ? (
                      <p role="alert" id="e-fk1566" style={st.fieldError}>
                        {v.eK}
                      </p>
                    ) : null}
                    {v.eT ? (
                      <p role="alert" id="e-ft1566" style={st.fieldError}>
                        {v.eT}
                      </p>
                    ) : null}
                    {v.eR ? (
                      <p role="alert" id="e-fr1566" style={st.fieldError}>
                        {v.eR}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.save} style={st.buttonPrimary}>
                        Save request in this demo
                      </button>
                      <button type="button" aria-disabled="true" aria-describedby="hs" style={st.buttonHeld}>
                        ⊘ Send to product counsel
                      </button>
                    </div>
                    <p id="hs" style={st.tinyMuted}>
                      Sending is unavailable. No counsel is named yet and nothing leaves GeFi.
                    </p>
                    {v.mR ? (
                      <p id="mR1566" tabIndex={-1} role="status" style={st.callout}>
                        {v.mR}
                      </p>
                    ) : null}
                  </div>
                  <div style={st.stack12min}>
                    <div style={st.box}>
                      <h4 style={st.h14}>Exactly what it would contain</h4>
                      <dl style={st.factList}>
                        {(v.five ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    <h4 style={st.h14}>{v.rqH}</h4>
                    <ul style={st.plainList}>
                      {(v.rqs ?? []).map((v_0: Values, i0: number) => (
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
                              <p style={st.smallMuted}>{v_0?.p}</p>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Who can use the 11 switched-off actions?</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p id="mx1566" tabIndex={-1} role="status" style={st.textStrong}>
                    {v.mxT}
                  </p>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Every combination, {v.dayW}</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("32%")}>
                            Role
                          </th>
                          <th scope="col" style={st.columnHead("26%")}>
                            Allowed
                          </th>
                          <th scope="col" style={st.columnHead("42%")}>
                            Switched off, refused
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.mrows ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Every combination, {v.dayW}</div>
                      <ul style={st.plainList}>
                        {(v.mrows ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Allowed</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Switched off, refused</dt>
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
                  <p style={st.tinyMutedText}>{v.mxP}</p>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="h1" style={st.buttonHeld}>
                      ⊘ Introduce, advise, place securities or route orders
                    </button>
                    <button type="button" aria-disabled="true" aria-describedby="h1" style={st.buttonHeld}>
                      ⊘ Pay, hold in escrow, charge a deal fee or submit
                    </button>
                  </div>
                  <p id="h1" style={st.tinyMuted}>
                    Unavailable for every role. No policy decision can open them. GeFi moves no money and submits nothing.
                  </p>
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What would a partner route need?</h3>
                    <span style={st.pill}>Proposed, closed</span>
                  </div>
                  <p id="pr1566" tabIndex={-1} role="status" style={st.textStrong}>
                    {v.pT}
                  </p>
                  <ol
                    aria-label="Needed before a release decision"
                    style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column" }}
                  >
                    {(v.pn ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          gap: "0 12px",
                          padding: "7px 0",
                          borderBottom: "1px solid var(--ln)",
                          fontSize: "13px",
                          lineHeight: "1.45",
                        }}
                      >
                        <span style={st.anywhere}>
                          {x?.i}. {x?.t}
                        </span>
                        <span style={{ fontWeight: "600", color: "var(--mu)" }}>Not documented</span>
                      </li>
                    ))}
                  </ol>
                  <p style={st.small}>
                    <strong>Then a separate release decision.</strong> Who makes it is still open. Product counsel reviews, but nobody is
                    named to release.
                  </p>
                  <p style={st.smallMuted}>{v.pP}</p>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hp" style={st.buttonHeld}>
                      ⊘ Refer to a partner
                    </button>
                  </div>
                  <p id="hp" style={st.tinyMuted}>
                    Unavailable. No referral and no transfer of data.
                  </p>
                </section>
              </div>
            </>
          ) : null}
          {v.shut ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Funding activities</h3>
              </div>
              <p id="x1566" tabIndex={-1} role="status" style={st.answer}>
                There is nothing to show for J. Park, read-only.
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                The read-only role is not covered here. Asking the owner does not open it: a new decision for this role would be needed
                first. To continue, choose another person under Demo conditions on the Primary decision tab.
              </p>
            </section>
          ) : null}
          {v.prm ? (
            <div style={st.columns}>
              <section aria-label="Demo conditions" style={st.dashedPanel}>
                <h4 style={st.h14}>Demo conditions</h4>
                <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "end" }}>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      fontWeight: "600",
                      flex: "1 1 252px",
                      minWidth: "0",
                    }}
                  >
                    Acting as
                    <select value={v.who} onChange={v.setWho} id="who1566" style={st.input}>
                      <option value="RL">R. Lindqvist, analyst</option>
                      <option value="MH">M. Haddad, reviewer</option>
                      <option value="AO">A. Okafor, treasurer and owner</option>
                      <option value="AD">Administrator (test role)</option>
                      <option value="JP">J. Park, read-only</option>
                    </select>
                  </label>
                  {v.see ? (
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
                      Date of this page
                      <select value={v.day} onChange={v.setDay} id="dy1566" style={st.input}>
                        <option value="2026-12-15">15 Dec 2026, now</option>
                        <option value="2026-12-16">16 Dec 2026</option>
                        <option value="2027-03-14">14 Mar 2027</option>
                        <option value="2027-03-15">15 Mar 2027</option>
                        <option value="2027-03-31">31 Mar 2027</option>
                        <option value="2027-04-01">1 Apr 2027</option>
                      </select>
                    </label>
                  ) : null}
                </div>
                {v.see ? (
                  <label style={st.fieldLabel}>
                    Policy records
                    <select value={v.pol} onChange={v.setPol} id="po1566" style={st.input}>
                      <option value="current">As recorded: r3 and r2</option>
                      <option value="none">No policy records</option>
                      <option value="stopped">What-if: r4 refuses from 15 Dec, r3 still open</option>
                      <option value="replaced">What-if: r3 closed 15 Dec, r4 refuses from 16 Dec</option>
                      <option value="renewed">What-if: r4 allows from 1 Apr, after r3</option>
                      <option value="overlap">What-if: r4 allows from 15 Mar, before r3 ends</option>
                      <option value="sponsorshipYes">What-if: r4 says yes to sponsorship</option>
                      <option value="broken">Test: one entry cannot be read</option>
                    </select>
                  </label>
                ) : null}
              </section>
              <div style={st.stack16min}>
                {v.see ? (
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
                            <strong>Allowed or blocked, and the rule that answered</strong>
                            <br />
                            outcome, reason
                            <br />
                            <span style={st.muted}>
                              Same rule as the funding scope reference on main (#1736, merged 22 Dec 2026). Checked on 24 Dec 2026 at
                              revision eb048075c. It is a reference only: no page, address or stored record uses it.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Policy r3 and r2, dates, review references</strong>
                            <br />
                            policy[].revision, effectiveFrom, reviewRef
                            <br />
                            <span style={st.muted}>
                              Fictional records for this demo. The product stores no funding policy. r4 and REV-FUND-0015 exist only as a
                              what-if.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Reasons in the table of six kinds</strong>
                            <br />
                            None
                            <br />
                            <span style={st.muted}>
                              Proposed. The rule on main gives one answer, “outside what may be tested”, for every kind except a grant.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Organisation, institution, seller, territory, role, use, pay, date</strong>
                            <br />
                            request.*
                            <br />
                            <span style={st.muted}>
                              The caller states these today. A real service must supply them itself. The owner decided on 24 Dec 2026 to have no contracting entity until the first paid design partner (#1254). Counsel has not reviewed this.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>“Seen” in the activity record</strong>
                            <br />
                            revisionsSeen
                            <br />
                            <span style={st.muted}>
                              Proposed. It names a decision only when all nine values match, in an isolated test with demo data. No activity
                              event for this rule exists.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>480 checks and 330 refusals</strong>
                            <br />
                            None
                            <br />
                            <span style={st.muted}>
                              Calculated on this page. No funding address exists on the server, so a server test of this rule is not
                              possible yet.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Waiting job, scope review request, partner route</strong>
                            <br />
                            None
                            <br />
                            <span style={st.muted}>
                              Proposed. No open pull request adds them. #1896 (6bab03412) and #1986 (99eea88a7), checked on 24 Dec 2026, are
                              open and do not use this rule.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Days</strong>
                            <br />
                            evaluatedOn
                            <br />
                            <span style={st.muted}>
                              Whole UTC dates. 31 Mar 2027, 21:00 New York time is already 1 Apr in UTC. A decision cannot be limited to one
                              project.
                            </span>
                          </li>
                        </ul>
                      </>
                    ) : null}
                  </div>
                ) : null}
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.see ? (
                    <>
                      {v.logNone ? (
                        <p style={st.smallMuted}>Nothing yet. Checks, requests, refusals and demo changes are listed here.</p>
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
                  {v.shut ? <p style={st.smallMuted}>Not shown to J. Park.</p> : null}
                </section>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>SRQ-0004 waits for product counsel</h3>
          </div>
          <p style={st.lead}>
            R. Lindqvist saved it on 14 Dec 2026. It asks for a review of corporate R&amp;D sponsorship in the United States, for the
            analyst role. It is not sent to anybody. Sponsorship stays blocked: even a yes would need a new policy revision and a separate
            release.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open SRQ-0004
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
            <h3 style={st.h18}>No policy decision is recorded</h3>
          </div>
          <p style={st.lead}>
            Without a decision, nothing is allowed. All six kinds of funding are unavailable for every role. An analyst, reviewer or owner
            can save a request for a review.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page without policy records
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
            <h3 style={st.h18}>Checking the policy</h3>
          </div>
          <p style={st.lead}>
            No answer is shown yet, and nothing is allowed meanwhile. This state is for the demo; the check itself is instant.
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
            <h3 style={st.h18}>There is nothing to show for J. Park, read-only</h3>
          </div>
          <p style={st.lead}>
            This page is not open to the read-only role. Asking the owner does not open it: a new decision for this role would be needed
            first. This access rule is proposed.
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimaryBase}>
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
            <h3 style={st.h18}>The grant decision has ended</h3>
          </div>
          <p style={st.lead}>
            The last day of POL-FUND r3 was 31 Mar 2027. From 1 Apr 2027 reviewing a demo grant notice is blocked too, for every role. An
            analyst, reviewer or owner can save a request for a new decision that day.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the page on 1 Apr 2027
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
            <h3 style={st.h18}>The policy records cannot be read</h3>
          </div>
          <p style={st.lead}>
            One entry has a field that is not allowed. One bad entry stops them all, so nothing is allowed. The content of that field is not
            shown. Read the records again after the entry is repaired.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the page with the bad entry
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1566() {
  return <IssueScreen issue={1566} screen={Screen} context={Context} view={View} />;
}
