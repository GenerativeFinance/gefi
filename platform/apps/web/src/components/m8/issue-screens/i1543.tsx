"use client";
// #1543 Model inventory and overdue validation case
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1543.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>
        {v.orgN}
        {v.hdP ? <> · PRJ-014</> : null}
      </span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/governance</div>
        <h2 style={st.title}>Models in use</h2>
        <p style={st.intro}>See which model uses still hold and what needs a decision.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Uses in the inventory" value={v.kN} note={v.kNs} />
          <Kpi label="Reviews overdue" value={v.kO} note={v.kOs} />
          <Kpi label="Suspended" value={v.kS} note={v.kSs} />
          <Kpi label="Results waiting to go out" value={v.kR} note={v.kRs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What needs a decision</h3>
            </div>
            <p id="top1543" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.tT}
            </p>
            <p style={st.text}>{v.tP}</p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Model uses</h3>
              <span style={st.tinyNote}>{v.usTag}</span>
            </div>
            <p style={st.smallMuted}>A use is one model version for one purpose.</p>
            <ul style={st.plainList}>
              {(v.uses ?? []).map((u: Values, i0: number) => (
                <li key={i0} style={st.disclosure}>
                  <button type="button" id={u?.id} aria-expanded={u?.exp} onClick={u?.tog} style={st.disclosureButton}>
                    <span style={st.disclosureText}>
                      <span style={st.stackMin}>
                        <span style={st.strong14}>{u?.t}</span>
                        <span style={st.tinyMutedAny}>{u?.s}</span>
                      </span>
                      <span style={{ fontSize: "13px", fontWeight: "600", color: u?.col }}>{u?.r}</span>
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
                      style={{ flex: "none", transform: `rotate(${u?.rot})` }}
                    >
                      <path d="M4 7l5 5 5-5" />
                    </svg>
                  </button>
                  {u?.open ? (
                    <div style={st.disclosureBody}>
                      <dl style={st.factList}>
                        {(u?.d ?? []).map((d: Values, i2: number) => (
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
            {v.clM ? (
              <p id="cl1543" tabIndex={-1} role="status" style={st.callout}>
                {v.clM}
              </p>
            ) : null}
            {v.nw ? (
              <div style={st.row}>
                <button type="button" onClick={v.clF} style={st.button}>
                  Claim that the cash model predicts cash
                </button>
              </div>
            ) : null}
          </section>
          {v.rv ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>{v.rvH}</h3>
                <span style={st.tinyNote}>Simulated here</span>
              </div>
              <p style={st.smallMuted}>
                Compare the evidence the use was approved on with what a new check would show. Choosing a check only previews it.
              </p>
              <label style={st.fieldLabel}>
                New check
                <select value={v.ob} onChange={v.setOb} id="ob1543" style={st.input}>
                  <option value="due">Outcomes not known yet</option>
                  <option value="ok">Everything within limits</option>
                  <option value="small">Too few cases</option>
                  <option value="edge">Uncertain: the range crosses a limit</option>
                  <option value="stale">Data is 92 days old</option>
                  <option value="worse">Clearly worse than the limit</option>
                </select>
              </label>
              <p id="ob21543" tabIndex={-1} role="status" style={st.answer}>
                {v.obT}
              </p>
              <p style={st.text}>{v.obP}</p>
              <p style={st.smallMuted}>{v.obE}</p>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Limits set on 3 Aug 2026, before either check began (demo)</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("34%")}>
                        Measure
                      </th>
                      <th scope="col" style={st.columnHead("17%")}>
                        Limit
                      </th>
                      <th scope="col" style={st.columnHead("15%")}>
                        When approved
                      </th>
                      <th scope="col" style={st.columnHead("17%")}>
                        New check
                      </th>
                      <th scope="col" style={st.columnHead("17%")}>
                        Result
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.thr ?? []).map((r: Values, i0: number) => (
                      <tr key={i0}>
                        <th scope="row" style={st.cellHead}>
                          {r?.a}
                          <span style={{ display: "block", fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>{r?.m}</span>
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
                  <div style={st.strong14}>Limits set on 3 Aug 2026, before either check began (demo)</div>
                  <ul style={st.plainList}>
                    {(v.thr ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>
                          {r?.a}
                          <span style={{ display: "block", fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>{r?.m}</span>
                        </div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Limit</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>When approved</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>New check</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.d}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Result</dt>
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
              <div style={st.row}>
                <button type="button" onClick={v.rec} style={st.buttonPrimary}>
                  Record this check
                </button>
              </div>
              {v.rcM ? (
                <p id="rc1543" tabIndex={-1} role="status" style={st.callout}>
                  {v.rcM}
                </p>
              ) : null}
              <p style={st.tinyMutedText}>
                Baseline: each customer pays as late as it did on average in 2025. The limits are demo values. No real limits have been
                approved.
              </p>
              <ul style={st.plainList}>
                {(v.lkL ?? []).map((w: Values, i0: number) => (
                  <li key={i0} style={st.disclosure}>
                    <button type="button" id={w?.id} aria-expanded={w?.exp} onClick={w?.tog} style={st.disclosureButton}>
                      <span style={st.disclosureText}>
                        <span style={st.stackMin}>
                          <span style={st.strong14}>Limits for the other kinds of model</span>
                        </span>
                        <span style={{ fontSize: "13px", fontWeight: "600", color: w?.col }}>{w?.r}</span>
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
                        style={{ flex: "none", transform: `rotate(${w?.rot})` }}
                      >
                        <path d="M4 7l5 5 5-5" />
                      </svg>
                    </button>
                    {w?.open ? (
                      <div style={st.disclosureBody}>
                        <label style={st.fieldLabel}>
                          Kind of model
                          <select value={v.lk} onChange={v.setLk} id="lk1543" style={st.input}>
                            <option value="rec">Fixed calculation</option>
                            <option value="strat">Strategy backtest</option>
                            <option value="gen">Written explanations</option>
                          </select>
                        </label>
                        <p style={st.smallMuted}>{v.lkP}</p>
                        {v.wide ? (
                          <table className={css.table} style={st.tableClip}>
                            <caption style={st.caption}>{v.lkC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("30%")}>
                                  Measure
                                </th>
                                <th scope="col" style={st.columnHead("28%")}>
                                  Limit
                                </th>
                                <th scope="col" style={st.columnHead("42%")}>
                                  Why
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.lkR ?? []).map((r: Values, i2: number) => (
                                <tr key={i2}>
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
                            <div style={st.strong14}>{v.lkC}</div>
                            <ul style={st.plainList}>
                              {(v.lkR ?? []).map((r: Values, i2: number) => (
                                <li key={i2} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Limit</dt>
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
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {v.rv ? (
            <div style={st.columns}>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Pause a use</h3>
                  <span style={st.tinyNote}>Simulated here</span>
                </div>
                <label style={st.fieldLabel}>
                  Use to pause
                  <select
                    value={v.pu}
                    onChange={v.setPu}
                    id="pu1543"
                    aria-invalid={v.inv?.puE}
                    aria-describedby="e-pu1543"
                    style={st.input}
                  >
                    <option value="U2">Payment delay v2.1, cash plan</option>
                    <option value="U5">Cash sweep test v0.9, research</option>
                    <option value="U1">Runway v1.3, cash plan</option>
                  </select>
                </label>
                {v.puE ? (
                  <p role="alert" id="e-pu1543" style={st.fieldError}>
                    {v.puE}
                  </p>
                ) : null}
                <label style={st.fieldLabel}>
                  Reason
                  <input
                    type="text"
                    id="pw1543"
                    value={v.pw}
                    onChange={v.setPw}
                    aria-invalid={v.inv?.pE}
                    aria-describedby="e-pw1543"
                    style={st.input}
                  />
                </label>
                {v.pE ? (
                  <p role="alert" id="e-pw1543" style={st.fieldError}>
                    {v.pE}
                  </p>
                ) : null}
                {v.cfN ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.ask} style={st.buttonPrimary}>
                      Pause this use
                    </button>
                  </div>
                ) : null}
                {v.cfO ? (
                  <div
                    id="cf1543"
                    tabIndex={-1}
                    role="alertdialog"
                    aria-label="Confirm the pause"
                    onKeyDown={v.cfK}
                    style={{
                      border: "2px solid var(--wa)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      fontSize: "14px",
                      lineHeight: "1.5",
                    }}
                  >
                    <span style={st.anywhere}>Reason: “{v.pwT}”</span>
                    <strong>This will pause:</strong>
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(v.rch ?? []).map((r: Values, i0: number) => (
                        <li key={i0}>{r?.t}</li>
                      ))}
                    </ul>
                    <strong>And cancel for good:</strong>
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(v.rcr ?? []).map((r: Values, i0: number) => (
                        <li key={i0}>{r?.t}</li>
                      ))}
                    </ul>
                    <span>
                      Past results, runs and objections stay. Pausing every use of the same version is an open decision for the owner.
                    </span>
                    <div style={st.row}>
                      <button type="button" onClick={v.pause} style={st.buttonPrimary}>
                        Confirm the pause (demo)
                      </button>
                      <button type="button" onClick={v.cancel} style={st.button}>
                        Keep it active
                      </button>
                    </div>
                  </div>
                ) : null}
                {v.pM ? (
                  <p id="ps1543" tabIndex={-1} role="status" style={st.callout}>
                    {v.pM}
                  </p>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Bring a use back</h3>
                  <span style={st.tinyNote}>Simulated here</span>
                </div>
                {v.noC ? <p style={st.text}>Nothing is suspended.</p> : null}
                {v.hasC ? (
                  <>
                    <p style={st.small}>Suspended use</p>
                    <div role="group" aria-label="Suspended use" style={st.wrap8}>
                      {(v.cuL ?? []).map((o: Values, i0: number) => (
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
                      {(v.cd ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <div style={st.box}>
                      <h4 style={st.h14}>Assign the fix</h4>
                      <p style={st.tinyMutedText}>Proposed, not in the product. It is separate from recording the fix.</p>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Person
                          <select value={v.asP} onChange={v.setAsP} id="asp1543" style={st.input}>
                            <option value="R. Lindqvist">R. Lindqvist</option>
                            <option value="D. Moreau">D. Moreau</option>
                            <option value="A. Ribeiro">A. Ribeiro</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Due
                          <select value={v.asD} onChange={v.setAsD} id="asd1543" style={st.input}>
                            <option value="7">In 1 week</option>
                            <option value="14">In 2 weeks</option>
                            <option value="31">In 31 days</option>
                          </select>
                        </label>
                      </div>
                      <div style={st.row}>
                        <button type="button" onClick={v.asg} style={st.button}>
                          Assign it (demo)
                        </button>
                      </div>
                    </div>
                    <label style={st.fieldLabel}>
                      What was fixed
                      <input
                        type="text"
                        id="rm1543"
                        value={v.rm}
                        onChange={v.setRm}
                        aria-invalid={v.inv?.mE}
                        aria-describedby="e-rm1543"
                        style={st.input}
                      />
                    </label>
                    {v.mE ? (
                      <p role="alert" id="e-rm1543" style={st.fieldError}>
                        {v.mE}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.fix} style={st.button}>
                        Record the fix
                      </button>
                      <button type="button" onClick={v.nob} style={st.button}>
                        Record a new check, within limits
                      </button>
                    </div>
                    <p style={st.small}>Who approves its return</p>
                    <div role="group" aria-label="Who approves its return" style={st.wrap8}>
                      {(v.rwL ?? []).map((o: Values, i0: number) => (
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
                      <button type="button" onClick={v.rein} style={st.buttonPrimary}>
                        Bring it back
                      </button>
                    </div>
                  </>
                ) : null}
                {v.cM ? (
                  <p id="cs1543" tabIndex={-1} role="status" style={st.callout}>
                    {v.cM}
                  </p>
                ) : null}
                <h4 style={st.h14}>Case history</h4>
                {v.hsN ? <p style={st.smallMuted}>No case yet.</p> : null}
                <ul style={st.plainListTight}>
                  {(v.hs ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                      {r?.t}
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          ) : null}
          {v.rv ? (
            <div style={st.columns}>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Try five faults</h3>
                  <span style={st.tinyNote}>Simulated here</span>
                </div>
                <p style={st.smallMuted}>Each one runs against a use in this demo.</p>
                <div style={st.row}>
                  <button type="button" onClick={v.i1} style={st.button}>
                    Outcomes arrive late
                  </button>
                  <button type="button" onClick={v.i2} style={st.button}>
                    Customers change
                  </button>
                  <button type="button" onClick={v.i3} style={st.button}>
                    Past data is revised
                  </button>
                  <button type="button" onClick={v.i4} style={st.button}>
                    Loss limit is passed
                  </button>
                  <button type="button" onClick={v.i5} style={st.button}>
                    Evidence runs out
                  </button>
                </div>
                {v.i1O ? (
                  <>
                    <p style={st.smallMuted}>The outcomes of check CHK-0041 are still missing.</p>
                    <div style={st.row}>
                      <button type="button" onClick={v.i1b} style={st.button}>
                        Let 73 more hours pass
                      </button>
                    </div>
                  </>
                ) : null}
                {v.iM ? (
                  <p id="iv1543" tabIndex={-1} role="status" style={st.callout}>
                    {v.iM}
                  </p>
                ) : null}
                <h4 style={st.h14}>What people see now</h4>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Result shown for each use</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("32%")}>
                          Use
                        </th>
                        <th scope="col" style={st.columnHead("25%")}>
                          Shows
                        </th>
                        <th scope="col" style={st.columnHead("43%")}>
                          Where it comes from
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.claims ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Result shown for each use</div>
                    <ul style={st.plainList}>
                      {(v.claims ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Shows</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Where it comes from</dt>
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
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Results waiting to go out</h3>
                  <span style={st.tinyNote}>{v.rlTag}</span>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Results and their status</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("24%")}>
                          Result
                        </th>
                        <th scope="col" style={st.columnHead("44%")}>
                          For
                        </th>
                        <th scope="col" style={st.columnHead("32%")}>
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.rels ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Results and their status</div>
                    <ul style={st.plainList}>
                      {(v.rels ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>For</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Status</dt>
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
                {v.again ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.resch} style={st.button}>
                      Schedule a new result for returned uses
                    </button>
                  </div>
                ) : null}
                {v.rlM ? (
                  <p id="rl1543" tabIndex={-1} role="status" style={st.callout}>
                    {v.rlM}
                  </p>
                ) : null}
                <div style={st.box}>
                  <h4 style={st.h14}>Objection on record</h4>
                  <p style={st.text}>
                    R. Lindqvist, 2 Oct 2026: “The 2025 holiday weeks are missing from the baseline.” It stays here whatever is decided.
                  </p>
                </div>
              </section>
            </div>
          ) : null}
          {v.other ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Results waiting to go out</h3>
                <span style={st.tinyNote}>{v.rlTag}</span>
              </div>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Results and their status</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("24%")}>
                        Result
                      </th>
                      <th scope="col" style={st.columnHead("44%")}>
                        For
                      </th>
                      <th scope="col" style={st.columnHead("32%")}>
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.rels ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>Results and their status</div>
                  <ul style={st.plainList}>
                    {(v.rels ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>For</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Status</dt>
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
            </section>
          ) : null}
          {v.nw ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Ask to use a model for something else</h3>
                <span style={st.tinyNote}>Simulated here</span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Model
                  <select value={v.op3} onChange={v.setOp3} id="op31543" style={st.input}>
                    <option value="PD">Payment delay model v2.1</option>
                    <option value="RW">Runway calculation, MDL-0007 v1.3</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Purpose
                  <select value={v.op2} onChange={v.setOp2} id="op1543" style={st.input}>
                    <option value="plan">Late payments in the cash plan</option>
                    <option value="limit">Set customer credit limits</option>
                  </select>
                </label>
              </div>
              <div style={st.row}>
                <button type="button" onClick={v.scope} style={st.button}>
                  Check this purpose
                </button>
              </div>
              {v.oM ? (
                <p id="oc1543" tabIndex={-1} role="status" style={st.callout}>
                  {v.oM}
                </p>
              ) : null}
              <p style={st.smallMuted}>Requests outside the approved purpose: {v.flags}</p>
            </section>
          ) : null}
          {v.nw ? (
            <ul style={st.plainList}>
              {(v.srcL ?? []).map((w: Values, i0: number) => (
                <li key={i0} style={st.disclosure}>
                  <button type="button" id={w?.id} aria-expanded={w?.exp} onClick={w?.tog} style={st.disclosureButton}>
                    <span style={st.disclosureText}>
                      <span style={st.stackMin}>
                        <span style={st.strong14}>Where these figures come from</span>
                      </span>
                      <span style={{ fontSize: "13px", fontWeight: "600", color: w?.col }}>{w?.r}</span>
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
                      style={{ flex: "none", transform: `rotate(${w?.rot})` }}
                    >
                      <path d="M4 7l5 5 5-5" />
                    </svg>
                  </button>
                  {w?.open ? (
                    <div style={st.disclosureBody}>
                      <p style={st.smallMuted}>The field names are proposed. This register is not in the product.</p>
                      <dl style={st.factList}>
                        {(w?.d ?? []).map((d: Values, i2: number) => (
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
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              {v.nw ? (
                <label style={st.fieldLabel}>
                  Viewing as
                  <select value={v.who} onChange={v.setWho} id="who1543" style={st.input}>
                    <option value="MH">M. Haddad, validator</option>
                    <option value="JP">J. Park, can only read</option>
                  </select>
                </label>
              ) : null}
              <label style={st.fieldLabel}>
                Organisation
                <select value={v.og} onChange={v.setOg} id="og1543" style={st.input}>
                  <option value="N">Northwind Analytics</option>
                  <option value="B">Lender B</option>
                </select>
              </label>
            </div>
            {v.rv ? (
              <label style={st.checkRow}>
                <input type="checkbox" checked={!!v.fs} onChange={v.fsF} style={st.checkbox} />
                The next pause fails to save
              </label>
            ) : null}
            <p style={st.tinyMutedText}>
              Both organisations use the same build for different purposes. A pause in one does not reach the other, and neither is told
              about the other.
            </p>
            {v.other ? (
              <>
                <div style={st.row}>
                  <button type="button" onClick={v.lb1} style={st.button}>
                    Open an ID from the other organisation
                  </button>
                  <button type="button" onClick={v.lb2} style={st.button}>
                    Open an ID that does not exist
                  </button>
                </div>
                {v.lM ? (
                  <p id="lm1543" tabIndex={-1} role="status" style={st.callout}>
                    {v.lM}
                  </p>
                ) : null}
              </>
            ) : null}
            <p style={st.tinyMutedText}>The demo clock reads {v.now}.</p>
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
            <h3 style={st.h18}>The use is paused (demo)</h3>
          </div>
          <p style={st.lead}>{v.nxP}</p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              See what is needed to return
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
            <h3 style={st.h18}>No model uses recorded</h3>
          </div>
          <p style={st.lead}>Add a use before a project relies on a model beyond a supervised trial. {v.emP}</p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              See an example use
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
            <h3 style={st.h18}>Loading the inventory</h3>
          </div>
          <p style={st.lead}>Status is checked before any result appears, so a suspended use is never shown as active.</p>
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
            <h3 style={st.h18}>You cannot see this evidence</h3>
          </div>
          <p style={st.lead}>
            Your access lets you see each use, its status and when its evidence expires. People, limits and reasons need access to the
            evidence. Proposed: a project administrator could grant it. {v.emP}
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              See what I can view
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
            <h3 style={st.h18}>The newest check used old data</h3>
          </div>
          <p style={st.lead}>{v.stP}</p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Look at that check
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
            <h3 style={st.h18}>The pause was not saved</h3>
          </div>
          <p style={st.lead}>{v.rcP}</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Try the pause again
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1543() {
  return <IssueScreen issue={1543} screen={Screen} context={Context} view={View} />;
}
