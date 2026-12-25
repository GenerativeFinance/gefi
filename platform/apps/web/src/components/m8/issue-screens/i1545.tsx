"use client";
// #1545 Paper portfolio reconciliation and rebalance proposal
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1545.mjs";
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
        <div style={st.tinyNote}>/portfolio (PF-01)</div>
        <h2 style={st.title}>PF-01 paper portfolio</h2>
        <p style={st.intro}>{v.itT}</p>
      </div>
      {v.is?.primary ? (
        <>
          <p
            style={{
              margin: "0",
              border: "1px solid var(--wa)",
              borderRadius: "8px",
              padding: "10px 14px",
              fontSize: "14px",
              lineHeight: "1.5",
            }}
          >
            <strong>Paper portfolio.</strong> Nothing here trades, holds or moves money. All prices are demo data.
          </p>
          <div style={st.kpiGrid}>
            <Kpi label="Paper value" value={v.kV} note={v.kVs} />
            <Kpi label="Largest single stock" value={v.kM} note={v.kMs} />
            <Kpi label="November against benchmark" value={v.kA} note={v.kAs} />
            <Kpi label="Live orders" value="0" note="paper only; no broker connected" />
          </div>
        </>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Does this proposal fix the MSFT position?</h3>
              <span
                style={{
                  display: "inline-flex",
                  fontSize: "11px",
                  fontWeight: "700",
                  letterSpacing: ".04em",
                  padding: "2px 8px",
                  borderRadius: "99px",
                  background: "var(--pbrands)",
                  color: "var(--plinkh)",
                  whiteSpace: "nowrap",
                }}
              >
                Proposed orders, not traded
              </span>
            </div>
            <p id="lm1545" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.lT}
            </p>
            <p style={st.text}>{v.lP}</p>
            {v.ok ? (
              <>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    MSFT shares to sell
                    <input
                      type="text"
                      inputMode="decimal"
                      id="ms1545"
                      value={v.ms}
                      onChange={v.setMs}
                      aria-invalid={v.inv?.msE}
                      aria-describedby="e-ms1545"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Cash to keep, USD
                    <input
                      type="text"
                      inputMode="decimal"
                      id="ck1545"
                      value={v.ck}
                      onChange={v.setCk}
                      aria-invalid={v.inv?.ckE}
                      aria-describedby="e-ck1545"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.msE ? (
                  <p role="alert" id="e-ms1545" style={st.fieldError}>
                    {v.msE}
                  </p>
                ) : null}
                {v.ckE ? (
                  <p role="alert" id="e-ck1545" style={st.fieldError}>
                    {v.ckE}
                  </p>
                ) : null}
                <label style={st.checkRow}>
                  <input type="checkbox" checked={!!v.gg} onChange={v.ggF} style={st.checkbox} />
                  Also buy 1 GOOGL share
                </label>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Now and after the proposal</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("20%")}>
                          Holding
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Order
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Weight now
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Weight after
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Target
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cp ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cell}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.c}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.d}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.e}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Now and after the proposal</div>
                    <ul style={st.plainList}>
                      {(v.cp ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Order</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Weight now</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Weight after</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Target</dt>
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
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Checks on the proposal</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("28%")}>
                          Check
                        </th>
                        <th scope="col" style={st.columnHead("28%")}>
                          Limit (demo)
                        </th>
                        <th scope="col" style={st.columnHead("28%")}>
                          Proposal
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Result
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cks ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Checks on the proposal</div>
                    <ul style={st.plainList}>
                      {(v.cks ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Limit (demo)</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Proposal</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Result</dt>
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
                <p style={st.tinyMutedText}>
                  The limits are demo values. No institution has set limits for PF-01. Funds are exempt from the single-stock limit.
                </p>
              </>
            ) : null}
          </section>
          {v.ok ? (
            <div style={st.columns}>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Independent decision</h3>
                  <span
                    style={{
                      display: "inline-flex",
                      fontSize: "11px",
                      fontWeight: "700",
                      letterSpacing: ".04em",
                      padding: "2px 8px",
                      borderRadius: "99px",
                      background: "var(--pbrands)",
                      color: "var(--plinkh)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Proposed, not in the product
                  </span>
                </div>
                <p style={st.text}>{v.aT}</p>
                <label style={st.fieldLabel}>
                  Who decides
                  <select value={v.who} onChange={v.setWho} id="who1545" style={st.input}>
                    <option value="RL">R. Lindqvist, analyst and author</option>
                    <option value="MH">M. Haddad, reviewer</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Reason
                  <input
                    type="text"
                    id="rs1545"
                    value={v.rs}
                    onChange={v.setRs}
                    aria-invalid={v.inv?.rsE}
                    aria-describedby="e-rs1545"
                    style={st.input}
                  />
                </label>
                {v.rsE ? (
                  <p role="alert" id="e-rs1545" style={st.fieldError}>
                    {v.rsE}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" onClick={v.ap} style={st.buttonPrimary}>
                    Approve (demo)
                  </button>
                  <button type="button" onClick={v.rj} style={st.button}>
                    Reject (demo)
                  </button>
                </div>
                {v.aM ? (
                  <p id="ap1545" tabIndex={-1} role="status" style={st.callout}>
                    {v.aM}
                  </p>
                ) : null}
                <h4 style={st.h14}>Decision history</h4>
                {v.hN ? <p style={st.smallMuted}>No decision yet.</p> : null}
                <ul style={st.plainListTight}>
                  {(v.hs ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                      {r?.t}
                    </li>
                  ))}
                </ul>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Replay the orders on paper</h3>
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
                    Simulated here
                  </span>
                </div>
                <label style={st.fieldLabel}>
                  What happens
                  <select value={v.rk} onChange={v.setRk} id="rk1545" style={st.input}>
                    <option value="full">Every order fills</option>
                    <option value="part">Only 2 MSFT shares trade, the rest is cancelled</option>
                    <option value="early">Buy before the sales have settled</option>
                  </select>
                </label>
                <div style={st.row}>
                  <button type="button" onClick={v.rp} style={st.buttonPrimary}>
                    Replay on paper
                  </button>
                </div>
                {v.rM ? (
                  <p id="rp1545" tabIndex={-1} role="status" style={st.callout}>
                    {v.rM}
                  </p>
                ) : null}
                {v.rO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.tableClip}>
                        <caption style={st.caption}>Paper result</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("34%")}>
                              Order
                            </th>
                            <th scope="col" style={st.columnHead("22%", "right")}>
                              Asked
                            </th>
                            <th scope="col" style={st.columnHead("22%", "right")}>
                              Filled
                            </th>
                            <th scope="col" style={st.columnHead("22%", "right")}>
                              Cancelled
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.rf ?? []).map((r: Values, i0: number) => (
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
                              <td className={css.num} style={st.cellRight}>
                                {r?.d}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Paper result</div>
                        <ul style={st.plainList}>
                          {(v.rf ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Asked</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Filled</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Cancelled</dt>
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
                    <dl style={st.factList}>
                      {(v.rd ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </>
                ) : null}
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="s1545" style={st.buttonHeld}>
                    ⊘ Send orders
                  </button>
                </div>
                <p id="s1545" style={st.tinyMuted}>
                  Unavailable. No broker or account is connected. Paper results never become orders.
                </p>
              </section>
            </div>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>How did November compare with the benchmark?</h3>
              <span
                style={{
                  display: "inline-flex",
                  fontSize: "11px",
                  fontWeight: "700",
                  letterSpacing: ".04em",
                  padding: "2px 8px",
                  borderRadius: "99px",
                  background: "var(--pbrands)",
                  color: "var(--plinkh)",
                  whiteSpace: "nowrap",
                }}
              >
                Split by group proposed
              </span>
            </div>
            <p id="at1545" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.tT}
            </p>
            <p style={st.text}>{v.tP}</p>
            {v.atO ? (
              <>
                <div role="group" aria-label="Explain by" style={st.wrap8}>
                  {(v.lv ?? []).map((o: Values, i0: number) => (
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
                  <button type="button" aria-pressed={v.bP} onClick={v.bF} style={st.choice}>
                    Exact values in basis points: {v.bT}
                  </button>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>{v.lvC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("34%")}>
                          Step
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          {v.unit}
                        </th>
                        <th scope="col" style={st.columnHead("46%")}>
                          What it means
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.br ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cellRight}>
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
                    <div style={st.strong14}>{v.lvC}</div>
                    <ul style={st.plainList}>
                      {(v.br ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>{v.unit}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What it means</dt>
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
                {v.gO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.tableClip}>
                        <caption style={st.caption}>How the two groups compare</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("28%")}>
                              Group
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              PF-01 weight
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Benchmark weight
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              PF-01 return
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Benchmark return
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.grp ?? []).map((r: Values, i0: number) => (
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
                              <td className={css.num} style={st.cellRight}>
                                {r?.d}
                              </td>
                              <td className={css.num} style={st.cellRight}>
                                {r?.e}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>How the two groups compare</div>
                        <ul style={st.plainList}>
                          {(v.grp ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>PF-01 weight</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Benchmark weight</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>PF-01 return</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Benchmark return</dt>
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
                <p style={st.tinyMutedText}>{v.mtT}</p>
              </>
            ) : null}
            {v.pfO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Two ways to state the return, 1 Jul to 30 Nov 2026</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("34%")}>
                          Measure
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          Return
                        </th>
                        <th scope="col" style={st.columnHead("48%")}>
                          What it answers
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.rt ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cellRight}>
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
                    <div style={st.strong14}>Two ways to state the return, 1 Jul to 30 Nov 2026</div>
                    <ul style={st.plainList}>
                      {(v.rt ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Return</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What it answers</dt>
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
            <div style={st.row}>
              <button type="button" aria-pressed={v.bmP} onClick={v.bmF} style={st.choice}>
                Benchmark value for 31 October: {v.bmT}
              </button>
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
                <h3 style={st.h15}>Does the cash match the records?</h3>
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
                  Recorded demo data
                </span>
              </div>
              <label style={st.fieldLabel}>
                Show records up to
                <select value={v.dt} onChange={v.setDt} id="dt1545" style={st.input}>
                  <option value="2026-07-01">1 Jul 2026</option>
                  <option value="2026-09-01">1 Sep 2026</option>
                  <option value="2026-11-30">30 Nov 2026</option>
                </select>
              </label>
              <label style={st.checkRow}>
                <input type="checkbox" checked={!!v.lo} onChange={v.loF} style={st.checkbox} />
                Leave out the October income record
              </label>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Paper records</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("46%")}>
                        Record
                      </th>
                      <th scope="col" style={st.columnHead("26%", "right")}>
                        Amount, USD
                      </th>
                      <th scope="col" style={st.columnHead("28%", "right")}>
                        Cash after, USD
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.lg ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>Paper records</div>
                  <ul style={st.plainList}>
                    {(v.lg ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Amount, USD</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Cash after, USD</dt>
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
              <p id="lg1545" tabIndex={-1} role="status" style={st.textStrong}>
                {v.gT}
              </p>
              <p style={st.tinyMutedText}>
                Each demo record has one date, used as both the trade and the settlement date. Everything is in US dollars, so no currency
                conversion is tested. No fee was charged in these records.
              </p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Holdings and prices, 30 Nov 2026</h3>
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
                  Recorded demo data
                </span>
              </div>
              <label style={st.fieldLabel}>
                NVDA price
                <select value={v.nv} onChange={v.setNv} id="nv1545" style={st.input}>
                  <option value="ok">Priced: 141.20</option>
                  <option value="no">Missing</option>
                  <option value="old">Out of date: 141.20 from 20 Nov</option>
                </select>
              </label>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Holdings and prices, USD</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("20%")}>
                        Holding
                      </th>
                      <th scope="col" style={st.columnHead("34%")}>
                        Shares × price, USD
                      </th>
                      <th scope="col" style={st.columnHead("26%", "right")}>
                        Value, USD
                      </th>
                      <th scope="col" style={st.columnHead("20%", "right")}>
                        Weight
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.hd ?? []).map((r: Values, i0: number) => (
                      <tr key={i0}>
                        <th scope="row" style={st.cellHead}>
                          {r?.a}
                        </th>
                        <td className={css.num} style={st.cell}>
                          {r?.b}
                        </td>
                        <td className={css.num} style={st.cellRight}>
                          {r?.c}
                        </td>
                        <td className={css.num} style={st.cellRight}>
                          {r?.d}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {v.narrow ? (
                <div style={st.stack8}>
                  <div style={st.strong14}>Holdings and prices, USD</div>
                  <ul style={st.plainList}>
                    {(v.hd ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Shares × price, USD</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Value, USD</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Weight</dt>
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
              <p
                id="hd1545"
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
                {v.hT}
              </p>
              <h4 style={st.h14}>Shares in the records up to {v.dL}</h4>
              <dl style={st.factList}>
                {(v.sh ?? []).map((d: Values, i0: number) => (
                  <div key={i0} style={st.factRow}>
                    <dt style={st.factLabel}>{d?.k}</dt>
                    <dd className={css.num} style={st.factValue}>
                      {d?.v}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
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
                <h3 style={st.h15}>A share split and a dividend</h3>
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
                  Simulated here
                </span>
              </div>
              <p style={st.smallMuted}>A separate small example, in USD. Neither event should change the total.</p>
              <div role="group" aria-label="Step" style={st.wrap8}>
                {(v.stp ?? []).map((o: Values, i0: number) => (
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
              <p id="st1545" tabIndex={-1} role="status" style={st.answer}>
                {v.sT}
              </p>
              <dl style={st.factList}>
                {(v.sd ?? []).map((d: Values, i0: number) => (
                  <div key={i0} style={st.factRow}>
                    <dt style={st.factLabel}>{d?.k}</dt>
                    <dd className={css.num} style={st.factValue}>
                      {d?.v}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Risk</h3>
                <span
                  style={{
                    display: "inline-flex",
                    fontSize: "11px",
                    fontWeight: "700",
                    letterSpacing: ".04em",
                    padding: "2px 8px",
                    borderRadius: "99px",
                    background: "var(--pbrands)",
                    color: "var(--plinkh)",
                    whiteSpace: "nowrap",
                  }}
                >
                  Some measures proposed
                </span>
              </div>
              <label style={st.fieldLabel}>
                Measure
                <select value={v.rq} onChange={v.setRq} id="rq1545" style={st.input}>
                  <option value="con">Largest single stock</option>
                  <option value="dd">Largest fall between month ends</option>
                  <option value="es">Average loss in the worst fifth of months</option>
                  <option value="esd">Average loss on the worst 2.5% of days</option>
                  <option value="st">If shares fall 20% and bonds fall 5%</option>
                </select>
              </label>
              <p id="rq21545" tabIndex={-1} role="status" style={st.answerLarge}>
                {v.qT}
              </p>
              <dl style={st.factList}>
                {(v.qd ?? []).map((d: Values, i0: number) => (
                  <div key={i0} style={st.factRow}>
                    <dt style={st.factLabel}>{d?.k}</dt>
                    <dd className={css.num} style={st.factValue}>
                      {d?.v}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Figures and sources</h3>
            </div>
            <div style={st.row}>
              <button type="button" onClick={v.srF} aria-expanded={v.srX} style={st.button}>
                Where these figures come from
              </button>
            </div>
            {v.sr ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Main figures</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("34%")}>
                          Figure
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          Proposed field
                        </th>
                        <th scope="col" style={st.columnHead("36%")}>
                          Source
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.srs ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Main figures</div>
                    <ul style={st.plainList}>
                      {(v.srs ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Proposed field</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Source</dt>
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
                <p style={st.tinyMutedText}>
                  The field names are proposals. No stored record, price service or benchmark service feeds this page.
                </p>
              </>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you did in this demo</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.logNone ? <p style={st.smallMuted}>Nothing yet. Changes, decisions and replays are listed here.</p> : null}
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
            <h3 style={st.h18}>{v.nxH}</h3>
          </div>
          <p style={st.lead}>{v.nxP}</p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              {v.nxB}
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
            <h3 style={st.h18}>PF-01 has no holdings yet</h3>
          </div>
          <p style={st.lead}>
            Holdings are built from dated paper records: money in, purchases, sales, income and fees. The button loads a fresh example and
            clears this demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              See the first records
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
            <h3 style={st.h18}>Rebuilding PF-01 from its records</h3>
          </div>
          <p style={st.lead}>Trades, income, fees and share changes up to 30 November 2026. No return appears until the cash matches.</p>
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
            <h3 style={st.h18}>You cannot see this portfolio</h3>
          </div>
          <p style={st.lead}>Your role does not include PF-01. No balances are shown or guessed, and no paper orders can be made.</p>
        </div>
      ) : null}
      {v.is?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>A benchmark value is missing</h3>
          </div>
          <p style={st.lead}>
            BM-01 has no value for 31 October 2026, so November cannot be compared or explained. PF-01’s own return is still shown. The
            button loads a fresh example and clears this demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See what is withheld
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
            <h3 style={st.h18}>The cash does not match the records</h3>
          </div>
          <p style={st.lead}>
            The records end USD 13.50 below the portfolio’s cash. Returns, approval and replay are blocked until the missing record is
            found. No balancing record is added. The button loads a fresh example and clears this demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Find the difference
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1545() {
  return <IssueScreen issue={1545} screen={Screen} context={Context} view={View} />;
}
