"use client";
// #1542 Versioned model builder with reconciliation checks
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1542.mjs";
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
        <div style={st.tinyNote}>/models/builder (proposed template view)</div>
        <h2 style={st.title}>Three-statement plan</h2>
        <p style={st.intro}>See whether the cash adds up, fix what fails, then save a version for someone else to review.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Closing cash, Year 1" value={v.kC} note={v.kCs} />
          <Kpi label="Checks passing" value={v.kP} note={v.kPs} />
          <Kpi label="Latest saved version" value={v.kV} note={v.kVs} />
          <Kpi label="Your draft" value={v.kD} note={v.kDs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Does the cash add up?</h3>
              <span style={st.tinyLabel}>Simulated here</span>
            </div>
            <p id="hd1542" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.hT}
            </p>
            <p style={st.text}>{v.hP}</p>
            {v.defO ? (
              <div
                style={{
                  border: "1px solid var(--bad)",
                  borderRadius: "8px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <h4 style={st.h14}>Where the extra cash comes from</h4>
                <ul style={st.plainListTight}>
                  {(v.br ?? []).map((r: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: "12px",
                        fontSize: "14px",
                        borderLeft: `3px solid ${r?.c}`,
                        paddingLeft: "10px",
                      }}
                    >
                      <span>{r?.k}</span>
                      <span className={css.num} style={{ flexShrink: 0, textAlign: "right" }}>
                        {r?.v}
                      </span>
                    </li>
                  ))}
                </ul>
                <p style={st.smallMuted}>
                  Source: the depreciation schedule, Year 1. It is added back once in the cash-flow statement and once more in the draft’s
                  closing-cash formula.
                </p>
                {v.rw ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.fixD} style={st.buttonPrimary}>
                      Remove the second depreciation
                    </button>
                  </div>
                ) : null}
                {v.ro ? <p style={st.text}>{v.roT}</p> : null}
              </div>
            ) : null}
            {v.srO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Money raised and money used, USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("50%")}>
                          Line
                        </th>
                        <th scope="col" style={st.columnHead("25%", "right")}>
                          Raised
                        </th>
                        <th scope="col" style={st.columnHead("25%", "right")}>
                          Used
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.srt ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.c}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Money raised and money used, USD</div>
                    <ul style={st.plainList}>
                      {(v.srt ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Raised</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Used</dt>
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
              </>
            ) : null}
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>Checks from the last run</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("36%")}>
                      Check
                    </th>
                    <th scope="col" style={st.columnHead("18%")}>
                      Result
                    </th>
                    <th scope="col" style={st.columnHead("46%")}>
                      Detail
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.chks ?? []).map((r: Values, i0: number) => (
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
                <div style={st.strong14}>Checks from the last run</div>
                <ul style={st.plainList}>
                  {(v.chks ?? []).map((r: Values, i0: number) => (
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
                          <dt style={st.factLabel}>Detail</dt>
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
            {v.dirty ? <p style={st.text}>Inputs changed since these checks ran. Run them again to update.</p> : null}
            <p style={st.smallMuted}>
              <strong>How the parts link:</strong> inputs feed the schedules for working capital, debt and equipment. The schedules feed
              income, cash flow and the balance sheet. Income also feeds cash flow and retained earnings, and cash flow gives the balance
              sheet its cash. {v.lkT}
            </p>
            <div style={st.row}>
              <button type="button" aria-pressed={v.gP} onClick={v.gF} style={st.choice}>
                Diagram of the links: {v.gT}
              </button>
            </div>
            {v.gO ? (
              <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {(v.lks ?? []).map((r: Values, i0: number) => (
                  <li
                    key={i0}
                    style={{ border: `1px solid ${r?.c}`, borderRadius: "8px", padding: "10px 12px", fontSize: "13px", fontWeight: "600" }}
                  >
                    {r?.t}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Inputs</h3>
              <span style={st.tinyLabel}>Proposed, not in the product</span>
            </div>
            <p style={st.smallMuted}>
              Three-statement plan (demo), a fictional maker. Whole US dollars, 12-month years. The plan opens with one transaction: new
              debt and new equity repay old debt, buy equipment and pay the fees.
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Transaction fees, USD
                <input
                  type="text"
                  readOnly={v.ro}
                  inputMode="decimal"
                  id="fee1542"
                  value={v.f?.fee}
                  onChange={v.sf?.fee}
                  aria-invalid={v.inv?.e_fee}
                  aria-describedby="e-fee1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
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
                New equity, USD
                <input
                  type="text"
                  readOnly={v.ro}
                  inputMode="decimal"
                  id="eq1542"
                  value={v.f?.eq}
                  onChange={v.sf?.eq}
                  aria-invalid={v.inv?.e_eq}
                  aria-describedby="e-eq1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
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
                New equipment in Year 1, USD
                <input
                  type="text"
                  readOnly={v.ro}
                  inputMode="decimal"
                  id="cx1542"
                  value={v.f?.cx}
                  onChange={v.sf?.cx}
                  aria-invalid={v.inv?.e_cx}
                  aria-describedby="e-cx1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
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
                Minimum cash, USD
                <input
                  type="text"
                  readOnly={v.ro}
                  inputMode="decimal"
                  id="min1542"
                  value={v.f?.min}
                  onChange={v.sf?.min}
                  aria-invalid={v.inv?.e_min}
                  aria-describedby="e-min1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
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
                Interest rate, % a year
                <input
                  type="text"
                  readOnly={v.ro}
                  inputMode="decimal"
                  id="int1542"
                  value={v.f?.int}
                  onChange={v.sf?.int}
                  aria-invalid={v.inv?.e_int}
                  aria-describedby="e-int1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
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
                {v.taxL}
                <input
                  type="text"
                  readOnly={v.ro}
                  inputMode="decimal"
                  id="tax1542"
                  value={v.f?.tax}
                  onChange={v.sf?.tax}
                  aria-invalid={v.inv?.e_tax}
                  aria-describedby="e-tax1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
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
                Interest is charged on
                <select
                  disabled={!!v.ro}
                  value={v.f?.bs}
                  onChange={v.sf?.bs}
                  id="bs1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
                    borderRadius: "8px",
                    padding: "0 12px",
                    background: "var(--bg)",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "14px",
                  }}
                >
                  <option value="average">Average balance</option>
                  <option value="opening">Opening balance</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Cost of sales is in
                <select
                  disabled={!!v.ro}
                  value={v.f?.cur}
                  onChange={v.sf?.cur}
                  id="cur1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
                    borderRadius: "8px",
                    padding: "0 12px",
                    background: "var(--bg)",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "14px",
                  }}
                >
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </label>
            </div>
            {v.e_fee ? (
              <p role="alert" id="e-fee1542" style={st.fieldError}>
                {v.e_fee}
              </p>
            ) : null}
            {v.e_eq ? (
              <p role="alert" id="e-eq1542" style={st.fieldError}>
                {v.e_eq}
              </p>
            ) : null}
            {v.e_cx ? (
              <p role="alert" id="e-cx1542" style={st.fieldError}>
                {v.e_cx}
              </p>
            ) : null}
            {v.e_min ? (
              <p role="alert" id="e-min1542" style={st.fieldError}>
                {v.e_min}
              </p>
            ) : null}
            {v.e_int ? (
              <p role="alert" id="e-int1542" style={st.fieldError}>
                {v.e_int}
              </p>
            ) : null}
            {v.e_tax ? (
              <p role="alert" id="e-tax1542" style={st.fieldError}>
                {v.e_tax}
              </p>
            ) : null}
            <div style={st.row}>
              <button type="button" onClick={v.runF} style={st.buttonPrimary}>
                Run checks
              </button>
              {v.rw ? (
                <div style={st.row}>
                  <button type="button" onClick={v.undo} style={st.button}>
                    Put back version {v.frm} inputs
                  </button>
                  <button type="button" onClick={v.scr} style={st.button}>
                    Add a custom script
                  </button>
                </div>
              ) : null}
              <button type="button" aria-pressed={v.inP} onClick={v.inF} style={st.choice}>
                What each input means: {v.inT}
              </button>
            </div>
            {v.ro ? <p style={st.text}>{v.roT}</p> : null}
            {v.iM ? (
              <p id="im1542" tabIndex={-1} role="status" style={st.callout}>
                {v.iM}
              </p>
            ) : null}
            {v.inO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>What each input means</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("18%")}>
                          Input
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Unit and sign
                        </th>
                        <th scope="col" style={st.columnHead("13%")}>
                          When
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Allowed
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Source and field
                        </th>
                        <th scope="col" style={st.columnHead("17%")}>
                          How sure
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.meta ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>What each input means</div>
                    <ul style={st.plainList}>
                      {(v.meta ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Unit and sign</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>When</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Allowed</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Source and field</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>How sure</dt>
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
              </>
            ) : null}
          </section>
          {v.stO ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Statements, USD</h3>
                <span style={st.tinyLabel}>Simulated here</span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Income</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("46%")}>
                          Line
                        </th>
                        <th scope="col" style={st.columnHead("27%", "right")}>
                          Year 1
                        </th>
                        <th scope="col" style={st.columnHead("27%", "right")}>
                          Year 2
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.inc ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.c}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Income</div>
                    <ul style={st.plainList}>
                      {(v.inc ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Year 1</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Year 2</dt>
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
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Cash flow</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("46%")}>
                          Line
                        </th>
                        <th scope="col" style={st.columnHead("27%", "right")}>
                          Year 1
                        </th>
                        <th scope="col" style={st.columnHead("27%", "right")}>
                          Year 2
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cfl ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.c}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Cash flow</div>
                    <ul style={st.plainList}>
                      {(v.cfl ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Year 1</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Year 2</dt>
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
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Balance sheet</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("46%")}>
                          Line
                        </th>
                        <th scope="col" style={st.columnHead("27%", "right")}>
                          Year 1
                        </th>
                        <th scope="col" style={st.columnHead("27%", "right")}>
                          Year 2
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.bal ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.c}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Balance sheet</div>
                    <ul style={st.plainList}>
                      {(v.bal ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Year 1</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Year 2</dt>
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
                <div style={st.stack16min}>
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Schedules: opening, changes and closing</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("26%")}>
                            Line
                          </th>
                          <th scope="col" style={st.columnHead("37%", "right")}>
                            Year 1
                          </th>
                          <th scope="col" style={st.columnHead("37%", "right")}>
                            Year 2
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.sch ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th scope="row" style={st.cellHead}>
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cellRight}>
                              {r?.b}
                            </td>
                            <td className={css.num} style={st.cellRight}>
                              {r?.c}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>Schedules: opening, changes and closing</div>
                      <ul style={st.plainList}>
                        {(v.sch ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Year 1</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Year 2</dt>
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
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Money raised and money used</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("46%")}>
                            Line
                          </th>
                          <th scope="col" style={st.columnHead("27%", "right")}>
                            Raised
                          </th>
                          <th scope="col" style={st.columnHead("27%", "right")}>
                            Used
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.srt ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th scope="row" style={st.cellHead}>
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cellRight}>
                              {r?.b}
                            </td>
                            <td className={css.num} style={st.cellRight}>
                              {r?.c}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>Money raised and money used</div>
                      <ul style={st.plainList}>
                        {(v.srt ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Raised</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Used</dt>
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
              </div>
              <label style={st.fieldLabel}>
                Show how a Year 1 line is worked out
                <select value={v.ln} onChange={v.setLn} id="ln1542" style={st.input}>
                  <option value="cash">Closing cash</option>
                  <option value="dep">Depreciation</option>
                  <option value="int">Interest</option>
                  <option value="tax">Tax</option>
                  <option value="wc">Working capital</option>
                </select>
              </label>
              <p
                id="fx1542"
                tabIndex={-1}
                role="status"
                style={{
                  margin: "0",
                  fontSize: "14px",
                  lineHeight: "1.5",
                  color: "var(--tx)",
                  fontWeight: "400",
                  overflowWrap: "anywhere",
                }}
              >
                {v.fxT}
              </p>
              <p style={st.smallMuted}>
                Tax is paid in the year it is charged, and a loss earns no credit. New equipment starts to depreciate the following year.
                Receivables are 36 days of revenue; inventory and payables are 36 days of cost of sales, in a 360-day year.
              </p>
            </section>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Who is acting</h3>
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
                Acting as
                <select value={v.pr} onChange={v.setPr} id="pr1542" style={st.input}>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="AO">A. Okafor, owner</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="JP">J. Park, can only read</option>
                </select>
              </label>
              <p style={st.smallMuted}>
                {v.prT} Saving and reviewing are separate permissions. This choice applies to the inputs and to both cards below.
              </p>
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
                <h3 style={st.h15}>Save a version</h3>
                <span style={st.tinyLabel}>Proposed, not in the product</span>
              </div>
              <p style={st.text}>{v.sfT}</p>
              {v.dfO ? (
                <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                  {(v.dfs ?? []).map((r: Values, i0: number) => (
                    <li key={i0} className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                      <strong>{r?.a}:</strong> {r?.b} to {r?.c}
                    </li>
                  ))}
                </ul>
              ) : null}
              <label style={st.fieldLabel}>
                Why did you change it?
                <input
                  type="text"
                  readOnly={v.ro}
                  id="why1542"
                  value={v.why}
                  onChange={v.setWhy}
                  aria-invalid={v.inv?.wE}
                  aria-describedby="e-why1542"
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
                    borderRadius: "8px",
                    padding: "0 12px",
                    background: "var(--bg)",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "14px",
                  }}
                />
              </label>
              {v.wE ? (
                <p role="alert" id="e-why1542" style={st.fieldError}>
                  {v.wE}
                </p>
              ) : null}
              <label style={st.fieldLabel}>
                Notes (do not affect approval)
                <input
                  type="text"
                  readOnly={v.ro}
                  id="nt1542"
                  value={v.nt}
                  onChange={v.setNt}
                  style={{
                    minHeight: "44px",
                    boxSizing: "border-box",
                    width: "100%",
                    border: `1px ${v.roB} var(--control-border)`,
                    borderRadius: "8px",
                    padding: "0 12px",
                    background: "var(--bg)",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "14px",
                  }}
                />
              </label>
              <div style={st.row}>
                <button type="button" onClick={v.save} style={st.buttonPrimary}>
                  Save version
                </button>
              </div>
              {v.cf ? (
                <div
                  id="cf1542"
                  tabIndex={-1}
                  role="alert"
                  style={{
                    border: "1px solid var(--bad)",
                    borderRadius: "8px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    fontSize: "14px",
                    lineHeight: "1.5",
                    overflowWrap: "anywhere",
                  }}
                >
                  <strong>Someone changed this first</strong>
                  <span>{v.cfT}</span>
                  {v.cmO ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.tableClip}>
                          <caption style={st.caption}>Compare the two</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("31%")}>
                                Input
                              </th>
                              <th scope="col" style={st.columnHead("22%")}>
                                Version {v.frm}
                              </th>
                              <th scope="col" style={st.columnHead("22%")}>
                                Version {v.hv}
                              </th>
                              <th scope="col" style={st.columnHead("25%")}>
                                Yours
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.cmp ?? []).map((r: Values, i0: number) => (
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
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      {v.narrow ? (
                        <div style={st.stack8}>
                          <div style={st.strong14}>Compare the two</div>
                          <ul style={st.plainList}>
                            {(v.cmp ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Version {v.frm}</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Version {v.hv}</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.c}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Yours</dt>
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
                    </>
                  ) : null}
                  <span>{v.cbT}</span>
                  <div style={st.row}>
                    <button type="button" onClick={v.merge} style={st.buttonPrimary}>
                      Load version {v.hv} and keep my changes
                    </button>
                    <button type="button" onClick={v.take} style={st.button}>
                      Start again from version {v.hv}
                    </button>
                  </div>
                </div>
              ) : null}
              {v.sM ? (
                <p id="sv1542" tabIndex={-1} role="status" style={st.callout}>
                  {v.sM}
                </p>
              ) : null}
              <h4 style={st.h14}>Saved versions</h4>
              <ul style={st.plainList}>
                {(v.vers ?? []).map((r: Values, i0: number) => (
                  <li
                    key={i0}
                    style={{
                      border: "1px solid var(--ln)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                      fontSize: "13px",
                      lineHeight: "1.5",
                    }}
                  >
                    <strong style={{ fontSize: "14px" }}>
                      Version {r?.n} · {r?.st}
                    </strong>
                    <span>{r?.d}</span>
                    <span style={st.muted}>{r?.e}</span>
                    {r?.vo ? <p style={st.small}>{r?.vt}</p> : null}
                    <div style={st.row}>
                      {v.rw ? (
                        <button type="button" onClick={r?.go} style={st.button}>
                          Start a draft from version {r?.n}
                        </button>
                      ) : null}
                      <button type="button" aria-pressed={r?.vp} onClick={r?.vf} style={st.choice}>
                        Inputs of version {r?.n}: {r?.vh}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Independent review</h3>
                <span style={st.tinyLabel}>Proposed, not in the product</span>
              </div>
              <p style={st.text}>Approval means someone else checked the definition. It is not permission to run it or use its figures.</p>
              <p style={st.text}>{v.rvT}</p>
              <label style={st.fieldLabel}>
                Reason
                <input
                  type="text"
                  id="rr1542"
                  value={v.rr}
                  onChange={v.setRr}
                  aria-invalid={v.inv?.rE}
                  aria-describedby="e-rr1542"
                  style={st.input}
                />
              </label>
              {v.rE ? (
                <p role="alert" id="e-rr1542" style={st.fieldError}>
                  {v.rE}
                </p>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.appr} style={st.buttonPrimary}>
                  Approve version {v.hv}
                </button>
                <button type="button" onClick={v.rej} style={st.button}>
                  Reject version {v.hv}
                </button>
              </div>
              {v.rM ? (
                <p id="rv1542" tabIndex={-1} role="status" style={st.callout}>
                  {v.rM}
                </p>
              ) : null}
              <div style={st.row}>
                <button type="button" aria-disabled="true" aria-describedby="run1542" style={st.buttonHeld}>
                  ⊘ Run this version in a project
                </button>
              </div>
              <p id="run1542" style={st.tinyMuted}>
                Unavailable. Saved definitions are not connected to runs yet.
              </p>
              <div style={st.box}>
                <h4 style={st.h14}>Reuse an approval?</h4>
                <p style={st.smallMuted}>
                  A separate small example: revenue 1,000, costs 995 and a 5 minimum profit. It was approved, and is recalculated from its
                  saved package. Doing the same for the saved three-statement plan is still proposed.
                </p>
                <label style={st.fieldLabel}>
                  What changed
                  <select value={v.rp} onChange={v.setRp} id="rp1542" style={st.input}>
                    <option value="same">Nothing</option>
                    <option value="eur">All amounts are now in EUR</option>
                    <option value="eng">Calculation engine 1.0.1 instead of 1.0.0</option>
                    <option value="alt">The saved package was altered</option>
                  </select>
                </label>
                <p id="rp21542" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.rpT}
                </p>
                {v.rpO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.tableClip}>
                        <caption style={st.caption}>Saved result beside the new one</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("25%")}>
                              Figure
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Saved
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              New
                            </th>
                            <th scope="col" style={st.columnHead("35%")}>
                              Comparison
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.rpr ?? []).map((r: Values, i0: number) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Saved result beside the new one</div>
                        <ul style={st.plainList}>
                          {(v.rpr ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Saved</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>New</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Comparison</dt>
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
                  </>
                ) : null}
              </div>
            </section>
          </div>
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
                <h3 style={st.h15}>Venture valuation: what moves it?</h3>
                <span style={st.tinyLabel}>Simulated here</span>
              </div>
              <p style={st.smallMuted}>
                Fictional company. It raises USD 5,000,000 and exits with revenue of USD 25,000,000 and net debt of USD 1,500,000.
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Exit value, times revenue
                  <select value={v.vm} onChange={v.setVm} id="vm1542" style={st.input}>
                    <option value="4">4×</option>
                    <option value="6">6×</option>
                    <option value="8">8×</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Later funding rounds
                  <select value={v.vr} onChange={v.setVr} id="vr1542" style={st.input}>
                    <option value="0">None</option>
                    <option value="1">One: 20%</option>
                    <option value="2">Two: 20%, 15%</option>
                    <option value="3">Three: 20%, 15%, 10%</option>
                    <option value="x">One that takes 100%</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Return the investor needs
                  <select value={v.vt} onChange={v.setVt} id="vt1542" style={st.input}>
                    <option value="m5">5 times the money</option>
                    <option value="m8">8 times the money</option>
                    <option value="m10">10 times the money</option>
                    <option value="m12">12 times the money</option>
                    <option value="a30">30% a year</option>
                    <option value="a40">40% a year</option>
                    <option value="a50">50% a year</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Years until exit
                  <select value={v.vy} onChange={v.setVy} id="vy1542" style={st.input}>
                    <option value="4">4</option>
                    <option value="5">5</option>
                    <option value="6">6</option>
                  </select>
                </label>
              </div>
              <p id="v1542" tabIndex={-1} role="status" style={st.answer}>
                {v.vT}
              </p>
              <p style={st.text}>{v.vP}</p>
              {v.vO ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Same terms, other exit multiples</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("16%")}>
                            Exit multiple
                          </th>
                          <th scope="col" style={st.columnHead("28%")}>
                            Exit equity
                          </th>
                          <th scope="col" style={st.columnHead("28%")}>
                            Before (pre-money)
                          </th>
                          <th scope="col" style={st.columnHead("28%")}>
                            After (post-money)
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.vtab ?? []).map((r: Values, i0: number) => (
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
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>Same terms, other exit multiples</div>
                      <ul style={st.plainList}>
                        {(v.vtab ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Exit equity</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Before (pre-money)</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>After (post-money)</dt>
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
                </>
              ) : null}
              <p style={st.tinyMutedText}>
                Model GF-M32 passed a synthetic experiment. It is not approved, and this is not a market price, an appraisal or an offer. It
                does not cover part-years or probabilities.
              </p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Terminal value, research only</h3>
                <span style={st.tinyLabel}>Proposed, not in the product</span>
              </div>
              <p style={st.smallMuted}>
                Value today of cash that grows forever: next year’s cash ÷ (discount rate − growth rate). Next year’s cash is USD 10,000.
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Growth, % a year
                  <input
                    type="text"
                    inputMode="decimal"
                    id="dg1542"
                    value={v.dg}
                    onChange={v.setDg}
                    aria-invalid={v.inv?.dgE}
                    aria-describedby="e-dg1542"
                    style={st.input}
                  />
                </label>
                <label style={st.fieldLabel}>
                  Discount rate, % a year
                  <input
                    type="text"
                    inputMode="decimal"
                    id="dr1542"
                    value={v.dr}
                    onChange={v.setDr}
                    aria-invalid={v.inv?.drE}
                    aria-describedby="e-dr1542"
                    style={st.input}
                  />
                </label>
              </div>
              {v.dgE ? (
                <p role="alert" id="e-dg1542" style={st.fieldError}>
                  {v.dgE}
                </p>
              ) : null}
              {v.drE ? (
                <p role="alert" id="e-dr1542" style={st.fieldError}>
                  {v.drE}
                </p>
              ) : null}
              <p id="dv1542" tabIndex={-1} role="status" style={st.answer}>
                {v.dT}
              </p>
              <p style={st.tinyMutedText}>The product does not have this check yet. It is proposed.</p>
            </section>
          </div>
          <div style={st.box}>
            <div style={st.row}>
              <button type="button" aria-pressed={v.whP} onClick={v.whF} style={st.choice}>
                Where these figures come from: {v.whT}
              </button>
            </div>
            {v.whO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Main values, proposed field names and sources</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("24%")}>
                          Value
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Now
                        </th>
                        <th scope="col" style={st.columnHead("26%")}>
                          Proposed field name
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          Source
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.wht ?? []).map((r: Values, i0: number) => (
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
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Main values, proposed field names and sources</div>
                    <ul style={st.plainList}>
                      {(v.wht ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Now</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Proposed field name</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Source</dt>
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
              </>
            ) : null}
          </div>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" onClick={v.okf} style={st.button}>
                {v.okN} saves a change first
              </button>
              <button type="button" onClick={v.flt} style={st.button}>
                Put the formula fault back
              </button>
            </div>
            {v.oM ? (
              <p id="ok1542" tabIndex={-1} role="status" style={st.callout}>
                {v.oM}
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
            <h3 style={st.h18}>The draft is ready to save</h3>
          </div>
          <p style={st.lead}>
            With the second depreciation removed, Year 1 closes at USD {v.nxC} and every check passes. The new equipment differs from
            version 1, so saving makes a new version for someone else to review. A mockup cannot prove that anything was saved.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Show the passing draft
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
            <h3 style={st.h18}>No draft yet</h3>
          </div>
          <p style={st.lead}>Version 1 cannot be edited. A change starts a draft from it, and version 1 stays as it is.</p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              Start a draft from version 1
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
            <h3 style={st.h18}>Running the checks</h3>
          </div>
          <p style={st.lead}>
            Currency, money raised and used, interest, cash and the balance sheet, in that order. Results appear only when all have passed.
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
            <h3 style={st.h18}>You can read this model but not change it</h3>
          </div>
          <p style={st.lead}>
            A reader’s inputs are locked. Saving and reviewing are separate permissions for each project. The project owner grants them.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              See it as a reader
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
            <h3 style={st.h18}>Someone changed this first</h3>
          </div>
          <p style={st.lead}>A. Okafor saved version 2 while you were editing. Your entries are kept and nothing was overwritten.</p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Compare the two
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
            <h3 style={st.h18}>The interest calculation did not settle</h3>
          </div>
          <p style={st.lead}>
            At 300% interest, each loan needs a bigger one to pay for it. Results are withheld and no last guess is shown.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Go to the interest rate
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1542() {
  return <IssueScreen issue={1542} screen={Screen} context={Context} view={View} />;
}
