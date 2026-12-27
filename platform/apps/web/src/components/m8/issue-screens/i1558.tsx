"use client";
// #1558 Evidence questions to approval blockers
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1558.mjs";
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
        <div style={st.tinyNote}>/collaboration (with /reviews)</div>
        <h2 style={st.title}>Questions on a result</h2>
        <p style={st.intro}>Ask about one number, get an answer from the right person, and sign separately.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Open questions" value={v.kI} note={v.kIs} />
          <Kpi label="Next due" value={v.kD} note={v.kDs} />
          <Kpi label="Approval" value={v.kB} note={v.kBs} />
          <Kpi label="Demo date" value={v.kT} note="fixed clock; proposed due_at field" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.gone ? (
            <div
              id="gn1558"
              tabIndex={-1}
              role="alert"
              style={{
                border: "1px solid var(--bad)",
                borderRadius: "10px",
                padding: "14px",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <strong style={{ fontSize: "15px" }}>This link is not available</strong>
              <span style={{ fontSize: "14px", lineHeight: "1.5" }}>
                There is nothing to show at this address for you. It may never have existed, or your access may have changed.
              </span>
              <div style={st.row}>
                <button type="button" onClick={v.toIn} style={st.button}>
                  Back to the inbox
                </button>
              </div>
            </div>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Inbox</h3>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1558" style={st.input}>
                  <option value="o">A. Okafor, controller</option>
                  <option value="w">T. Weber, reviewer</option>
                  <option value="v">N. Varga, reviewer</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                {v.accL}
                <select value={v.acc} onChange={v.setAcc} id="acc1558" style={st.input}>
                  <option value="ok">Current</option>
                  <option value="role">Reviewer role ended</option>
                  <option value="out">Removed from the project</option>
                </select>
              </label>
            </div>
            <p id="in1558" tabIndex={-1} role="status" style={{ margin: "0", fontSize: "14px", fontWeight: "600" }}>
              {v.inT}
            </p>
            {v.inO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Ordered by due date</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("16%")}>
                          Question
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          About
                        </th>
                        <th scope="col" style={st.columnHead("18%")}>
                          Owner
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Due
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Evidence
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.inb ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Ordered by due date</div>
                    <ul style={st.plainList}>
                      {(v.inb ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>About</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Owner</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Due</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Evidence</dt>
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
            <div style={st.row}>
              {v.canOpen ? (
                <button type="button" onClick={v.openQ} style={st.buttonPrimary}>
                  Open Q-118
                </button>
              ) : null}
              <button type="button" onClick={v.oldL} style={st.button}>
                {v.oldB}
              </button>
              <button type="button" onClick={v.fakeL} style={st.button}>
                Try a made-up link
              </button>
            </div>
          </section>
          {v.askO ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Ask about an assumption</h3>
              </div>
              <p style={st.smallMuted}>Fixed to review {v.fxT}. Asking changes no value.</p>
              <label style={st.fieldLabel}>
                What is it about?
                <select value={v.tg} onChange={v.setTg} id="tg1558" style={st.input}>
                  <option value="res">Minimum cash reserve, USD {v.fxR} (proposed review threshold)</option>
                  <option value="a02">A-02 First-month revenue, USD 180,000</option>
                  <option value="a03">A-03 Revenue growth, 2% a month</option>
                </select>
              </label>
              <label style={st.fieldStack}>
                Your question
                <textarea
                  id="qt1558"
                  rows={2}
                  maxLength={2000}
                  value={v.qt}
                  onChange={v.setQt}
                  aria-invalid={v.inv?.qtE}
                  aria-describedby="e-qt1558"
                  style={st.textarea}
                />
              </label>
              {v.qtE ? (
                <p role="alert" id="e-qt1558" style={st.fieldError}>
                  {v.qtE}
                </p>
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
                  Who should answer?
                  <select
                    value={v.asg}
                    onChange={v.setAsg}
                    id="as1558"
                    aria-invalid={v.inv?.asE}
                    aria-describedby="e-as1558"
                    style={st.input}
                  >
                    <option value="w">T. Weber, current reviewer</option>
                    <option value="v">N. Varga, current reviewer</option>
                    <option value="k">K. Mori, report observer</option>
                    <option value="j">J. Park, former reviewer</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Due date
                  <input
                    type="text"
                    id="du1558"
                    value={v.due}
                    onChange={v.setDue}
                    aria-invalid={v.inv?.duE}
                    aria-describedby="e-du1558"
                    style={st.input}
                  />
                </label>
              </div>
              {v.asE ? (
                <p role="alert" id="e-as1558" style={st.fieldError}>
                  {v.asE}
                </p>
              ) : null}
              {v.duE ? (
                <p role="alert" id="e-du1558" style={st.fieldError}>
                  {v.duE}
                </p>
              ) : null}
              <label style={st.checkRow}>
                <input type="checkbox" checked={!!v.mat} onChange={v.setMat} style={st.checkbox} />
                Approval must wait for the answer
              </label>
              <div style={st.row}>
                <button type="button" onClick={v.ask} style={st.buttonPrimary}>
                  Ask this question
                </button>
              </div>
              <p style={st.tinyMutedText}>The reserve is a level to watch, not a model input. None of the six inputs is a reserve.</p>
            </section>
          ) : null}
          {v.askD ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Ask about an assumption</h3>
              </div>
              <p style={st.text}>
                Packet {v.cuP} already has a decision, and a new question cannot change it. Questions open again when a new review packet is
                current.
              </p>
            </section>
          ) : null}
          {v.thr ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Q-118 {v.thS}</h3>
              </div>
              <p
                id="th1558"
                tabIndex={-1}
                style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", fontWeight: "600", overflowWrap: "anywhere" }}
              >
                {v.qShown}
              </p>
              <dl style={st.factList}>
                {(v.thD ?? []).map((d: Values, i0: number) => (
                  <div key={i0} style={st.factRow}>
                    <dt style={st.factLabel}>{d?.k}</dt>
                    <dd className={css.num} style={st.factValue}>
                      {d?.v}
                    </dd>
                  </div>
                ))}
              </dl>
              {v.msg ? (
                <p id="ms1558" tabIndex={-1} role="status" style={st.callout}>
                  {v.msg}
                </p>
              ) : null}
              {v.cf ? (
                <div
                  id="cf1558"
                  tabIndex={-1}
                  role="alert"
                  style={{
                    border: "1px solid var(--bad)",
                    borderRadius: "8px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                  }}
                >
                  <strong style={{ fontSize: "14px" }}>Someone changed this question first</strong>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.box}>
                      <h4 style={st.h14}>Saved now</h4>
                      <p style={st.text}>{v.cfA}</p>
                    </div>
                    <div style={st.box}>
                      <h4 style={st.h14}>Your older edit</h4>
                      <p style={st.text}>{v.cfB}</p>
                    </div>
                  </div>
                  <p style={st.smallMuted}>Neither text was overwritten.</p>
                  <div style={st.row}>
                    <button type="button" onClick={v.cfK} style={st.button}>
                      Keep the saved text
                    </button>
                    <button type="button" onClick={v.cfU} style={st.button}>
                      Use my text instead
                    </button>
                  </div>
                </div>
              ) : null}
              {v.chg ? (
                <div style={st.box}>
                  <h4 style={st.h14}>What changed after the question was asked</h4>
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Packet 1 beside packet 2</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("30%")} />
                          <th scope="col" style={st.columnHead("33%")}>
                            Packet 1
                          </th>
                          <th scope="col" style={st.columnHead("37%")}>
                            Packet 2
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <th scope="row" style={st.cellHead}>
                            Result
                          </th>
                          <td className={css.num} style={st.cellPlain}>
                            RUN-2292 on ASM-0007 v4
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            RUN-2305 on ASM-0007 v5 (demo)
                          </td>
                        </tr>
                        <tr>
                          <th scope="row" style={st.cellHead}>
                            Minimum cash reserve
                          </th>
                          <td className={css.num} style={st.cellPlain}>
                            USD 250,000
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            USD 300,000 (+50,000)
                          </td>
                        </tr>
                        <tr>
                          <th scope="row" style={st.cellHead}>
                            First month under the reserve
                          </th>
                          <td className={css.num} style={st.cellPlain}>
                            Jul 2028, short by 214,222
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            Jul 2028, short by 264,222
                          </td>
                        </tr>
                        <tr>
                          <th scope="row" style={st.cellHead}>
                            Cash and runway
                          </th>
                          <td className={css.num} style={st.cellPlain}>
                            19 months
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            Unchanged; the reserve is not an input
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>Packet 1 beside packet 2</div>
                      <ul style={st.plainList}>
                        <li style={st.item}>
                          <div style={st.strong}>Result</div>
                          <dl style={st.factListTight}>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Packet 1</dt>
                              <dd className={css.num} style={st.pairValue}>
                                RUN-2292 on ASM-0007 v4
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Packet 2</dt>
                              <dd className={css.num} style={st.pairValue}>
                                RUN-2305 on ASM-0007 v5 (demo)
                              </dd>
                            </div>
                          </dl>
                        </li>
                        <li style={st.item}>
                          <div style={st.strong}>Minimum cash reserve</div>
                          <dl style={st.factListTight}>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Packet 1</dt>
                              <dd className={css.num} style={st.pairValue}>
                                USD 250,000
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Packet 2</dt>
                              <dd className={css.num} style={st.pairValue}>
                                USD 300,000 (+50,000)
                              </dd>
                            </div>
                          </dl>
                        </li>
                        <li style={st.item}>
                          <div style={st.strong}>First month under the reserve</div>
                          <dl style={st.factListTight}>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Packet 1</dt>
                              <dd className={css.num} style={st.pairValue}>
                                Jul 2028, short by 214,222
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Packet 2</dt>
                              <dd className={css.num} style={st.pairValue}>
                                Jul 2028, short by 264,222
                              </dd>
                            </div>
                          </dl>
                        </li>
                        <li style={st.item}>
                          <div style={st.strong}>Cash and runway</div>
                          <dl style={st.factListTight}>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Packet 1</dt>
                              <dd className={css.num} style={st.pairValue}>
                                19 months
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Packet 2</dt>
                              <dd className={css.num} style={st.pairValue}>
                                Unchanged; the reserve is not an input
                              </dd>
                            </div>
                          </dl>
                        </li>
                      </ul>
                    </div>
                  ) : null}
                  {v.canCar ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.carry} style={st.buttonPrimary}>
                        Carry question to packet 2
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <h4 style={st.h14}>Conversation</h4>
              <ul style={st.plainList}>
                {(v.cms ?? []).map((c: Values, i0: number) => (
                  <li
                    key={i0}
                    style={{
                      borderLeft: "3px solid var(--control-border)",
                      paddingLeft: "10px",
                      fontSize: "14px",
                      lineHeight: "1.5",
                      overflowWrap: "anywhere",
                    }}
                  >
                    <strong>{c?.w}</strong> <span style={st.muted}>on {c?.v}</span>
                    <br />
                    {c?.t}
                  </li>
                ))}
              </ul>
              <label style={st.fieldStack}>
                Comment
                <textarea
                  id="cm1558"
                  rows={2}
                  maxLength={2000}
                  value={v.cm}
                  onChange={v.setCm}
                  aria-invalid={v.inv?.cmE}
                  aria-describedby="e-cm1558"
                  style={st.textarea}
                />
              </label>
              {v.cmE ? (
                <p role="alert" id="e-cm1558" style={st.fieldError}>
                  {v.cmE}
                </p>
              ) : null}
              <label style={st.fieldLabel}>
                Mention
                <select value={v.mn} onChange={v.setMn} id="mn1558" style={st.input}>
                  <option value="">Nobody</option>
                  <option value="w">T. Weber</option>
                  <option value="v">N. Varga</option>
                  <option value="j">J. Park, former reviewer</option>
                </select>
              </label>
              <div style={st.row}>
                <button type="button" onClick={v.addC} style={st.button}>
                  Add comment
                </button>
                {v.opQ ? (
                  <>
                    <button type="button" onClick={v.dup} style={st.button}>
                      Send the same question again
                    </button>
                    <button type="button" onClick={v.stl} style={st.button}>
                      Save an edit from an older copy
                    </button>
                  </>
                ) : null}
              </div>
              {v.rsQ ? (
                <div style={st.box}>
                  <h4 style={st.h14}>Recorded answer</h4>
                  <dl style={st.factList}>
                    {(v.rsD ?? []).map((d: Values, i0: number) => (
                      <div key={i0} style={st.factRow}>
                        <dt style={st.factLabel}>{d?.k}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {d?.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p style={st.smallMuted}>A resolved question cannot be reassigned or answered again.</p>
                </div>
              ) : null}
              {v.opQ ? (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.box}>
                    <h4 style={st.h14}>Reassign</h4>
                    <label style={st.fieldLabel}>
                      New reviewer
                      <select value={v.ra} onChange={v.setRa} id="ra1558" style={st.input}>
                        <option value="w">T. Weber</option>
                        <option value="v">N. Varga</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Reason
                      <input
                        type="text"
                        id="rr1558"
                        value={v.rr}
                        onChange={v.setRr}
                        aria-invalid={v.inv?.rrE}
                        aria-describedby="e-rr1558"
                        style={st.input}
                      />
                    </label>
                    {v.rrE ? (
                      <p role="alert" id="e-rr1558" style={st.fieldError}>
                        {v.rrE}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.reas} style={st.button}>
                        Reassign
                      </button>
                    </div>
                  </div>
                  <div style={st.box}>
                    <h4 style={st.h14}>Resolve</h4>
                    <p style={st.smallMuted}>Only the assigned reviewer can resolve it. You are {v.meT}.</p>
                    <label style={st.fieldLabel}>
                      Answer
                      <input
                        type="text"
                        id="an1558"
                        value={v.ans}
                        onChange={v.setAns}
                        aria-invalid={v.inv?.anE}
                        aria-describedby="e-an1558"
                        style={st.input}
                      />
                    </label>
                    <label style={st.fieldLabel}>
                      Evidence
                      <select
                        value={v.ev}
                        onChange={v.setEv}
                        id="ev1558"
                        aria-invalid={v.inv?.evE}
                        aria-describedby="e-ev1558"
                        style={st.input}
                      >
                        <option value="">Choose evidence</option>
                        <option value="pol">Treasury policy extract (demo)</option>
                        <option value="bank">Bank covenant letter (demo)</option>
                      </select>
                    </label>
                    {v.anE ? (
                      <p role="alert" id="e-an1558" style={st.fieldError}>
                        {v.anE}
                      </p>
                    ) : null}
                    {v.evE ? (
                      <p role="alert" id="e-ev1558" style={st.fieldError}>
                        {v.evE}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.res} style={st.button}>
                        Resolve question
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Review and approval</h3>
            </div>
            <p id="rv1558" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", fontWeight: "600" }}>
              {v.apT}
            </p>
            <dl style={st.factList}>
              {(v.apD ?? []).map((d: Values, i0: number) => (
                <div key={i0} style={st.factRow}>
                  <dt style={st.factLabel}>{d?.k}</dt>
                  <dd className={css.num} style={st.factValue}>
                    {d?.v}
                  </dd>
                </div>
              ))}
            </dl>
            <p style={st.smallMuted}>Resolving a question signs nothing. Approval is a separate decision with its own reason.</p>
            {v.sgO ? (
              <>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Decision
                    <select
                      value={v.dc}
                      onChange={v.setDc}
                      id="dc1558"
                      aria-invalid={v.inv?.dcE}
                      aria-describedby="e-dc1558"
                      style={st.input}
                    >
                      <option value="">Choose</option>
                      <option value="Approved">Approve</option>
                      <option value="Rejected">Reject</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Who decides?
                    <select
                      value={v.sg}
                      onChange={v.setSg}
                      id="sg1558"
                      aria-invalid={v.inv?.sgE}
                      aria-describedby="e-sg1558"
                      style={st.input}
                    >
                      <option value="v">N. Varga, reviewer</option>
                      <option value="w">T. Weber, reviewer</option>
                      <option value="o">A. Okafor, asked for the review</option>
                      <option value="l">R. Lindqvist, created the run</option>
                      <option value="h">M. Haddad, prepared the v4 inputs</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Reason for the decision
                    <input
                      type="text"
                      id="sn1558"
                      value={v.sn}
                      onChange={v.setSn}
                      aria-invalid={v.inv?.snE}
                      aria-describedby="e-sn1558"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.sgE ? (
                  <p role="alert" id="e-sg1558" style={st.fieldError}>
                    {v.sgE}
                  </p>
                ) : null}
                {v.dcE ? (
                  <p role="alert" id="e-dc1558" style={st.fieldError}>
                    {v.dcE}
                  </p>
                ) : null}
                {v.snE ? (
                  <p role="alert" id="e-sn1558" style={st.fieldError}>
                    {v.snE}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" onClick={v.sign} style={st.button}>
                    Record decision (simulated)
                  </button>
                </div>
              </>
            ) : null}
            {v.sgM ? (
              <p id="sm1558" tabIndex={-1} role="status" style={st.callout}>
                {v.sgM}
              </p>
            ) : null}
          </section>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What a notification would say</h3>
              </div>
              <dl style={st.factList}>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Title</dt>
                  <dd className={css.num} style={st.factValue}>
                    A question needs your answer
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Question</dt>
                  <dd className={css.num} style={st.factValue}>
                    {v.qnT}
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Due</dt>
                  <dd className={css.num} style={st.factValue}>
                    {v.duT}
                  </dd>
                </div>
              </dl>
              <p style={st.smallMuted}>No amount, project name or question text.</p>
              <div style={st.row}>
                <button type="button" aria-disabled="true" aria-describedby="sd1558" style={st.buttonHeld}>
                  ⊘ Send reminder
                </button>
              </div>
              <p id="sd1558" style={st.tinyMuted}>
                Unavailable. No delivery service exists.
              </p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>History</h3>
              </div>
              {v.hiO ? (
                <ol style={st.plainList}>
                  {(v.hi ?? []).map((h: Values, i0: number) => (
                    <li key={i0} style={{ fontSize: "14px", lineHeight: "1.5" }}>
                      {h?.t}
                    </li>
                  ))}
                </ol>
              ) : null}
              {v.hiN ? <p style={st.smallMuted}>Nothing recorded yet.</p> : null}
            </section>
          </div>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" onClick={v.rev} style={st.button}>
                {v.pkB}
              </button>
              <button type="button" onClick={v.leave} style={st.button}>
                {v.lvB}
              </button>
              <button type="button" onClick={v.day} style={st.button}>
                Move the date to 19 Dec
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
            <h3 style={st.h18}>Q-118 is with T. Weber</h3>
          </div>
          <p style={st.lead}>
            The question is attached to review packet 1 and is due 18 Dec 2026. Approval waits for the answer. No value changed and no
            message was sent. This is a fixture; a mockup cannot prove that a question was saved.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the question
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
            <h3 style={st.h18}>No open questions</h3>
          </div>
          <p style={st.lead}>Nothing is waiting for you in the projects you can open.</p>
        </div>
      ) : null}
      {v.is?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Checking visibility</h3>
          </div>
          <p style={st.lead}>Your access is checked before any title or count appears.</p>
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
            <h3 style={st.h18}>This link is not available</h3>
          </div>
          <p style={st.lead}>
            There is nothing to show at this address for you. It may never have existed, or your access may have changed.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              Back to the inbox
            </button>
          </div>
        </div>
      ) : null}
      {v.noT ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>This link is not available</h3>
          </div>
          <p style={st.lead}>
            There is nothing to show at this address for you. It may never have existed, or your access may have changed.
          </p>
          <div>
            <button type="button" onClick={v.shutGo} style={st.buttonPrimaryBase}>
              Back to the inbox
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
            <h3 style={st.h18}>The result was revised</h3>
          </div>
          <p style={st.lead}>
            Packet 2 changes the reserve from USD 250,000 to 300,000. The question and its comments still belong to packet 1 until someone
            carries them forward.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Back to the question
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
            <h3 style={st.h18}>Still one question</h3>
          </div>
          <p style={st.lead}>Your second try matched Q-118, so no copy was created.</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open Q-118
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1558() {
  return <IssueScreen issue={1558} screen={Screen} context={Context} view={View} />;
}
