"use client";
// #1544 Scenario Studio stress and reverse-stress modes
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1544.mjs";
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
        <div style={st.tinyNote}>/scenarios</div>
        <h2 style={st.title}>Scenario Studio</h2>
        <p style={st.intro}>See when cash first falls below the reserve, why, and how much slower growth could be before it does.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Cash first below the reserve" value={v.kB} note={v.kBs} />
          <Kpi label="Closing cash, Dec 2028" value={v.kC} note={v.kCs} />
          <Kpi label="Slowest growth that holds" value={v.kG} note={v.kGs} />
          <Kpi label="Weighted closing cash" value={v.kW} note={v.kWs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>When does cash fall below the reserve?</h3>
              <span
                style={{
                  fontSize: "12px",
                  lineHeight: "1.4",
                  fontWeight: "600",
                  color: "var(--mu)",
                  border: "1px solid var(--control-border)",
                  borderRadius: "6px",
                  padding: "2px 8px",
                }}
              >
                {v.tg}
              </span>
            </div>
            <div role="group" aria-label="Mode" style={st.wrap8}>
              {(v.modes ?? []).map((o: Values, i0: number) => (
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
            <p id="hd1544" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.hT}
            </p>
            <p style={st.text}>{v.hP}</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Reserve to keep, USD (demo)
                <input
                  type="text"
                  inputMode="decimal"
                  id="rv1544"
                  value={v.rv}
                  onChange={v.setRv}
                  aria-invalid={v.inv?.rvE}
                  aria-describedby="e-rv1544"
                  style={st.input}
                />
              </label>
              <label style={st.fieldLabel}>
                Assumptions
                <select value={v.av} onChange={v.setAv} id="av1544" style={st.input}>
                  <option value="4">ASM-0007 v4</option>
                  <option value="5">v5 (demo): margin 70%, not 72%</option>
                </select>
              </label>
              {v.mD ? (
                <label style={st.fieldLabel}>
                  Revenue growth, % a month
                  <select value={v.gr} onChange={v.setGr} id="gr1544" style={st.input}>
                    <option value="2">{v.g2}</option>
                    <option value="3">3 (custom, proposed)</option>
                  </select>
                </label>
              ) : null}
              {v.mD ? (
                <label style={st.fieldLabel}>
                  Paid 45 days late (proposed)
                  <select value={v.dl} onChange={v.setDl} id="dl1544" style={st.input}>
                    <option value="0">Nothing</option>
                    <option value="m">June 2028 gross margin</option>
                    <option value="a">All June 2028 revenue</option>
                  </select>
                </label>
              ) : null}
              {v.mR ? (
                <label style={st.fieldLabel}>
                  Try growth in steps of
                  <select value={v.st} onChange={v.setSt} id="st1544" style={st.input}>
                    <option value="10">0.1 points</option>
                    <option value="1">0.01 points</option>
                  </select>
                </label>
              ) : null}
              {v.mR ? (
                <label style={st.fieldLabel}>
                  Look as far as
                  <select value={v.hz} onChange={v.setHz} id="hz1544" style={st.input}>
                    <option value="24">December 2028</option>
                    <option value="20">August 2028</option>
                    <option value="18">June 2028</option>
                    <option value="12">December 2027</option>
                  </select>
                </label>
              ) : null}
            </div>
            {v.rvE ? (
              <p role="alert" id="e-rv1544" style={st.fieldError}>
                {v.rvE}
              </p>
            ) : null}
            {v.mC ? (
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
                  <>
                    <div
                      role="img"
                      aria-label={v.chartAlt}
                      style={{ display: "grid", gridTemplateColumns: "64px minmax(0, 1fr)", gap: "6px 0" }}
                    >
                      <div style={{ position: "relative", height: "210px" }}>
                        <span
                          style={{
                            position: "absolute",
                            right: "8px",
                            top: "calc(25% - 8px)",
                            fontSize: "12px",
                            lineHeight: "16px",
                            color: "var(--mu)",
                          }}
                        >
                          4 million
                        </span>
                        <span
                          style={{
                            position: "absolute",
                            right: "8px",
                            top: "calc(50% - 8px)",
                            fontSize: "12px",
                            lineHeight: "16px",
                            color: "var(--mu)",
                          }}
                        >
                          2 million
                        </span>
                        <span
                          style={{
                            position: "absolute",
                            right: "8px",
                            top: "calc(75% - 8px)",
                            fontSize: "12px",
                            lineHeight: "16px",
                            color: "var(--mu)",
                          }}
                        >
                          0
                        </span>
                      </div>
                      <div
                        style={{
                          position: "relative",
                          height: "210px",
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
                          <line x1="0" x2="100" y1="25" y2="25" stroke="var(--ln)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                          <line x1="0" x2="100" y1="50" y2="50" stroke="var(--ln)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                          <line
                            x1="0"
                            x2="100"
                            y1="75"
                            y2="75"
                            stroke="var(--control-border)"
                            strokeWidth="1"
                            vectorEffect="non-scaling-stroke"
                          />
                          <line
                            x1="0"
                            x2="100"
                            y1={v.zy}
                            y2={v.zy}
                            stroke="var(--mu)"
                            strokeWidth="1.5"
                            strokeDasharray="2 3"
                            vectorEffect="non-scaling-stroke"
                          />
                          <polyline
                            points={v.pA}
                            stroke="var(--prit)"
                            strokeWidth="2.5"
                            strokeDasharray="0"
                            vectorEffect="non-scaling-stroke"
                          />
                          <polyline
                            points={v.pB}
                            stroke="var(--wa)"
                            strokeWidth="2.5"
                            strokeDasharray="6 5"
                            vectorEffect="non-scaling-stroke"
                          />
                        </svg>
                        <span
                          id="rl1544"
                          className={css.num}
                          style={{
                            position: "absolute",
                            left: v.zl,
                            right: v.zr,
                            top: v.zt,
                            fontSize: "12px",
                            lineHeight: "16px",
                            color: "var(--tx)",
                          }}
                        >
                          {v.zn}
                        </span>
                      </div>
                      <span />
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                        <span>Jan 2027</span>
                        <span>Month-end cash, USD</span>
                        <span>Dec 2028</span>
                      </div>
                    </div>
                    {v.zO ? (
                      <p
                        id="ro1544"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          color: "var(--tx)",
                          fontWeight: "400",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.zO}
                      </p>
                    ) : null}
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                      <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                        <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                          <line x1="0" x2="34" y1="3" y2="3" stroke="var(--prit)" strokeWidth="3" strokeDasharray="0" />
                        </svg>
                        <span className={css.num}>Baseline, 6% a month</span>
                      </li>
                      {v.mD ? (
                        <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                          <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                            <line x1="0" x2="34" y1="3" y2="3" stroke="var(--wa)" strokeWidth="3" strokeDasharray="6 5" />
                          </svg>
                          <span className={css.num}>{v.dN}</span>
                        </li>
                      ) : null}
                    </ul>
                  </>
                ) : null}
                {v.vT ? (
                  <>
                    <div role="group" aria-label="Months shown" style={st.wrap8}>
                      {(v.spans ?? []).map((o: Values, i0: number) => (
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
                    {v.mD ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.tableClip}>
                            <caption style={st.caption}>{v.rC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("15%")}>
                                  Month
                                </th>
                                <th scope="col" style={st.columnHead("16%", "right")}>
                                  Cash in
                                </th>
                                <th scope="col" style={st.columnHead("16%", "right")}>
                                  Costs paid
                                </th>
                                <th scope="col" style={st.columnHead("18%", "right")}>
                                  Cash at month end
                                </th>
                                <th scope="col" style={st.columnHead("16%")}>
                                  Below the reserve?
                                </th>
                                <th scope="col" style={st.columnHead("19%", "right")}>
                                  Baseline cash at month end
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.rows ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.m}
                                  </th>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.i}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.o}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.c}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.b}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.a}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>{v.rC}</div>
                            <ul style={st.plainList}>
                              {(v.rows ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.m}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Cash in</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.i}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Costs paid</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.o}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Cash at month end</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Below the reserve?</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Baseline cash at month end</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.a}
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
                    {v.mB ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.tableClip}>
                            <caption style={st.caption}>{v.rC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Month
                                </th>
                                <th scope="col" style={st.columnHead("20%", "right")}>
                                  Cash in
                                </th>
                                <th scope="col" style={st.columnHead("20%", "right")}>
                                  Costs paid
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  Cash at month end
                                </th>
                                <th scope="col" style={st.columnHead("20%")}>
                                  Below the reserve?
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.rows ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.m}
                                  </th>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.i}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.o}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.c}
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
                            <div style={st.strong14}>{v.rC}</div>
                            <ul style={st.plainList}>
                              {(v.rows ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.m}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Cash in</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.i}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Costs paid</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.o}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Cash at month end</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Below the reserve?</dt>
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
                  </>
                ) : null}
              </>
            ) : null}
            {v.mE ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>{v.edC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("18%")}>
                          Growth, % a month
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Result
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          First month below the reserve
                        </th>
                        <th scope="col" style={st.columnHead("22%")}>
                          Lowest month-end cash
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Lowest in
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.edge ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.g}
                          </th>
                          <td className={css.num} style={st.cell}>
                            {r?.r}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.f}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.l}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.m}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>{v.edC}</div>
                    <ul style={st.plainList}>
                      {(v.edge ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.g}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Result</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.r}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>First month below the reserve</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.f}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Lowest month-end cash</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.l}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Lowest in</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.m}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p style={st.text}>{v.eP}</p>
              </>
            ) : null}
            <p style={st.smallMuted}>
              Costs paid are the same however late customers pay. Exactly at the reserve counts as holding; below it does not.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Compare the three plans</h3>
              <span
                style={{
                  fontSize: "12px",
                  lineHeight: "1.4",
                  fontWeight: "600",
                  color: "var(--mu)",
                  border: "1px solid var(--control-border)",
                  borderRadius: "6px",
                  padding: "2px 8px",
                }}
              >
                {v.tgP}
              </span>
            </div>
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>Closing cash, Dec 2028, assumptions v{v.av}, no late payment</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("18%")}>
                      Plan
                    </th>
                    <th scope="col" style={st.columnHead("20%", "right")}>
                      Closing cash, USD
                    </th>
                    <th scope="col" style={st.columnHead("17%")}>
                      Full months of cash
                    </th>
                    <th scope="col" style={st.columnHead("19%")}>
                      First month below zero
                    </th>
                    <th scope="col" style={st.columnHead("26%")}>
                      Where it comes from
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.plans ?? []).map((r: Values, i0: number) => (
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
                <div style={st.strong14}>Closing cash, Dec 2028, assumptions v{v.av}, no late payment</div>
                <ul style={st.plainList}>
                  {(v.plans ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.a}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Closing cash, USD</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.b}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Full months of cash</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.c}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>First month below zero</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.d}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Where it comes from</dt>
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
              <h4 style={st.h14}>One average figure</h4>
              <span
                style={{
                  fontSize: "12px",
                  lineHeight: "1.4",
                  fontWeight: "600",
                  color: "var(--mu)",
                  border: "1px solid var(--control-border)",
                  borderRadius: "6px",
                  padding: "2px 8px",
                }}
              >
                Proposed, not in the product
              </span>
            </div>
            <p style={st.smallMuted}>
              Give each plan a weight. Weights are your judgement. They must be zero or more and total exactly 1.00, and GeFi never adjusts
              them for you.
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 130px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Baseline, 6%
                <input
                  type="text"
                  inputMode="decimal"
                  id="wa1544"
                  value={v.w?.a}
                  onChange={v.sw?.a}
                  aria-invalid={v.inv?.wEa}
                  aria-describedby="wt1544"
                  style={st.input}
                />
              </label>
              <label style={st.fieldLabel}>
                Custom, 3%
                <input
                  type="text"
                  inputMode="decimal"
                  id="wb1544"
                  value={v.w?.b}
                  onChange={v.sw?.b}
                  aria-invalid={v.inv?.wEb}
                  aria-describedby="wt1544"
                  style={st.input}
                />
              </label>
              <label style={st.fieldLabel}>
                Downside, 2%
                <input
                  type="text"
                  inputMode="decimal"
                  id="wc1544"
                  value={v.w?.c}
                  onChange={v.sw?.c}
                  aria-invalid={v.inv?.wEc}
                  aria-describedby="wt1544"
                  style={st.input}
                />
              </label>
            </div>
            <p id="wt1544" tabIndex={-1} role="status" style={st.textStrong}>
              {v.wT}
            </p>
            <div style={st.row}>
              <button type="button" onClick={v.cmp} style={st.buttonPrimary}>
                Compare with these weights
              </button>
            </div>
            {v.wM ? (
              <p id="wm1544" tabIndex={-1} role="status" style={st.callout}>
                {v.wM}
              </p>
            ) : null}
            <h4 style={st.h14}>Comparisons, newest first</h4>
            <ul style={st.plainList}>
              {(v.cmps ?? []).map((r: Values, i0: number) => (
                <li
                  key={i0}
                  style={{
                    border: "1px solid var(--ln)",
                    borderRadius: "8px",
                    padding: "12px",
                    fontSize: "13px",
                    lineHeight: "1.5",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  <strong style={{ fontSize: "14px" }}>{r?.t}</strong>
                  <span className={css.num}>{r?.d}</span>
                </li>
              ))}
            </ul>
            <p style={st.smallMuted}>Changing weights never changes the three plans or an earlier comparison.</p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Many possible outcomes: a simulation</h3>
              <span
                style={{
                  fontSize: "12px",
                  lineHeight: "1.4",
                  fontWeight: "600",
                  color: "var(--mu)",
                  border: "1px solid var(--control-border)",
                  borderRadius: "6px",
                  padding: "2px 8px",
                }}
              >
                Simulated, from work still under review
              </span>
            </div>
            <p style={st.smallMuted}>
              A separate small example. Each path is one possible cash record for the same six months. Every path opens with USD 1,000.00,
              pays the same USD {v.bT} of bills and is checked against a reserve of USD 500.00.
            </p>
            <div role="group" aria-label="Paths finished" style={st.wrap8}>
              {(v.runs ?? []).map((o: Values, i0: number) => (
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
            <p id="sm1544" tabIndex={-1} role="status" style={st.answer}>
              {v.sT}
            </p>
            <p style={st.text}>{v.sP}</p>
            {v.full ? (
              <>
                <div aria-hidden="true" style={{ display: "flex", alignItems: "flex-end", gap: "4px", height: "120px" }}>
                  {(v.bars ?? []).map((b: Values, i0: number) => (
                    <span key={i0} style={{ flex: "1 1 0", height: b?.h, background: "var(--prit)", borderRadius: "3px 3px 0 0" }} />
                  ))}
                </div>
                <div aria-hidden="true" style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--mu)" }}>
                  <span>USD 200</span>
                  <span>Closing cash</span>
                  <span>2,200</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Sampled closing cash</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("62%")}>
                            Position
                          </th>
                          <th scope="col" style={st.columnHead("38%", "right")}>
                            USD
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.dist ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th scope="row" style={st.cellHead}>
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cellRight}>
                              {r?.b}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>Sampled closing cash</div>
                      <ul style={st.plainList}>
                        {(v.dist ?? []).map((r: Values, i0: number) => (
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
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>How many paths closed in each band</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("62%")}>
                            USD
                          </th>
                          <th scope="col" style={st.columnHead("38%", "right")}>
                            Paths
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.bands ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th scope="row" style={st.cellHead}>
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cellRight}>
                              {r?.b}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>How many paths closed in each band</div>
                      <ul style={st.plainList}>
                        {(v.bands ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Paths</dt>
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
                </div>
              </>
            ) : null}
            {v.part ? (
              <>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.exP} onClick={v.exF} style={st.choice}>
                    Paths that did not finish: {v.exT}
                  </button>
                </div>
                {v.exO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.tableClip}>
                        <caption style={st.caption}>388 paths left out</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("40%")}>
                              Path numbers
                            </th>
                            <th scope="col" style={st.columnHead("60%")}>
                              Reason
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.exs ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>388 paths left out</div>
                        <ul style={st.plainList}>
                          {(v.exs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Reason</dt>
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
              </>
            ) : null}
            <h4 style={st.h14}>How the paths were drawn</h4>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <dl style={st.factList}>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Set version</dt>
                  <dd className={css.num} style={st.factValue}>
                    scenario-set-1.0.0
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Code revision</dt>
                  <dd className={css.num} style={st.factValue}>
                    60ad064aa, still under review
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Months, currency</dt>
                  <dd className={css.num} style={st.factValue}>
                    Jan to Jun 2027, USD
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Seed, paths</dt>
                  <dd className={css.num} style={st.factValue}>
                    1544, 1,000 paths
                  </dd>
                </div>
              </dl>
              <dl style={st.factList}>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Revenue change</dt>
                  <dd className={css.num} style={st.factValue}>
                    average 0%, standard deviation 10 points
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Paid a month late</dt>
                  <dd className={css.num} style={st.factValue}>
                    average 30% of revenue, standard deviation 5 points
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Correlation</dt>
                  <dd className={css.num} style={st.factValue}>
                    −0.60: more is paid late when revenue is low
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Between months</dt>
                  <dd className={css.num} style={st.factValue}>
                    drawn independently
                  </dd>
                </div>
              </dl>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Largest difference allowed, cents
                <input
                  type="text"
                  inputMode="decimal"
                  id="tol1544"
                  value={v.tol}
                  onChange={v.setTol}
                  aria-invalid={v.inv?.tE}
                  aria-describedby="e-tol1544"
                  style={st.input}
                />
              </label>
              <button type="button" onClick={v.rep} style={st.button}>
                Repeat with the same seed
              </button>
              <button type="button" onClick={v.rep4} style={st.button}>
                Repeat after one record was changed by 4 cents
              </button>
            </div>
            {v.tE ? (
              <p role="alert" id="e-tol1544" style={st.fieldError}>
                {v.tE}
              </p>
            ) : null}
            {v.sM ? (
              <p id="sr1544" tabIndex={-1} role="status" style={st.callout}>
                {v.sM}
              </p>
            ) : null}
          </section>
          <div style={st.columns}>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Stated scenarios, same bills</h3>
                <span
                  style={{
                    fontSize: "12px",
                    lineHeight: "1.4",
                    fontWeight: "600",
                    color: "var(--mu)",
                    border: "1px solid var(--control-border)",
                    borderRadius: "6px",
                    padding: "2px 8px",
                  }}
                >
                  Proposed, from work still under review
                </span>
              </div>
              <p style={st.smallMuted}>
                Two chosen by management and one from the past. They pay the same bills as the simulated paths above. The last option shows
                a history that is refused.
              </p>
              <label style={st.fieldLabel}>
                Scenario
                <select value={v.sk} onChange={v.setSk} id="sk1544" style={st.input}>
                  <option value="0">Plan: chosen by management</option>
                  <option value="1">Sales fall 20%, half paid 2 months late: chosen by management</option>
                  <option value="2">A past stress (synthetic history)</option>
                  <option value="3">A past stress with a month missing</option>
                </select>
              </label>
              <p
                id="sk21544"
                tabIndex={-1}
                role="status"
                style={{
                  margin: "0",
                  fontSize: "15px",
                  lineHeight: "1.5",
                  color: "var(--tx)",
                  fontWeight: "600",
                  overflowWrap: "anywhere",
                }}
              >
                {v.kT}
              </p>
              {v.kOk ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Small example, USD</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("25%")}>
                            Month
                          </th>
                          <th scope="col" style={st.columnHead("25%", "right")}>
                            Cash in
                          </th>
                          <th scope="col" style={st.columnHead("25%", "right")}>
                            Bills
                          </th>
                          <th scope="col" style={st.columnHead("25%", "right")}>
                            Cash at month end
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.kr ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Small example, USD</div>
                      <ul style={st.plainList}>
                        {(v.kr ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Cash in</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Bills</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Cash at month end</dt>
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
              <p style={st.smallMuted}>{v.kP2}</p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Can three factors move together?</h3>
                <span
                  style={{
                    fontSize: "12px",
                    lineHeight: "1.4",
                    fontWeight: "600",
                    color: "var(--mu)",
                    border: "1px solid var(--control-border)",
                    borderRadius: "6px",
                    padding: "2px 8px",
                  }}
                >
                  Proposed, not in the product
                </span>
              </div>
              <p style={st.smallMuted}>
                A separate example, not used by the simulation above, which has only revenue and late payment. Each pair runs from −1 to 1
                and is checked before any path is drawn.
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Revenue and late payment
                  <input
                    type="text"
                    inputMode="decimal"
                    id="ca1544"
                    value={v.c?.a}
                    onChange={v.sc?.a}
                    aria-invalid={v.inv?.cEa}
                    aria-describedby="e-ca1544"
                    style={st.input}
                  />
                </label>
                <label style={st.fieldLabel}>
                  Revenue and costs
                  <input
                    type="text"
                    inputMode="decimal"
                    id="cb1544"
                    value={v.c?.b}
                    onChange={v.sc?.b}
                    aria-invalid={v.inv?.cEb}
                    aria-describedby="e-cb1544"
                    style={st.input}
                  />
                </label>
                <label style={st.fieldLabel}>
                  Late payment and costs
                  <input
                    type="text"
                    inputMode="decimal"
                    id="cc1544"
                    value={v.c?.c}
                    onChange={v.sc?.c}
                    aria-invalid={v.inv?.cEc}
                    aria-describedby="e-cc1544"
                    style={st.input}
                  />
                </label>
              </div>
              {v.cEa ? (
                <p role="alert" id="e-ca1544" style={st.fieldError}>
                  {v.cEa}
                </p>
              ) : null}
              {v.cEb ? (
                <p role="alert" id="e-cb1544" style={st.fieldError}>
                  {v.cEb}
                </p>
              ) : null}
              {v.cEc ? (
                <p role="alert" id="e-cc1544" style={st.fieldError}>
                  {v.cEc}
                </p>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.cBad} style={st.button}>
                  Try values that conflict
                </button>
                <button type="button" onClick={v.cOk} style={st.button}>
                  Put back
                </button>
              </div>
              <p id="co1544" tabIndex={-1} role="status" style={st.textStrong}>
                {v.cT}
              </p>
            </section>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap: "10px" }}>
            <button
              type="button"
              id="wf1544"
              aria-expanded={v.wfX}
              onClick={v.wfF}
              style={{
                minHeight: "44px",
                padding: "0 14px",
                borderRadius: "8px",
                border: "1px solid var(--control-border)",
                background: "transparent",
                color: "var(--tx)",
                font: "inherit",
                fontSize: "14px",
                fontWeight: "600",
                cursor: "pointer",
                textAlign: "left",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
              }}
            >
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
                style={{ flex: "none", transform: `rotate(${v.wfR})` }}
              >
                <path d="M4 7l5 5 5-5" />
              </svg>
            </button>
            {v.wfO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Main figures and their sources</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("30%")}>
                          Figure
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          Proposed field name
                        </th>
                        <th scope="col" style={st.columnHead("40%")}>
                          Source
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.src ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Main figures and their sources</div>
                    <ul style={st.plainList}>
                      {(v.src ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Proposed field name</dt>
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
              </>
            ) : null}
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Tell the lender</h3>
            </div>
            <div style={st.row}>
              <button type="button" aria-disabled="true" aria-describedby="n1544" style={st.buttonHeld}>
                ⊘ Notify lender
              </button>
            </div>
            <p id="n1544" style={st.tinyMuted}>
              Unavailable. GeFi sends nothing to lenders, and no covenant is recorded for this project.
            </p>
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <label style={st.fieldLabel}>
              Viewing as
              <select value={v.who} onChange={v.setWho} id="who1544" style={st.input}>
                <option value="AO">A. Okafor, treasurer</option>
                <option value="RL">R. Lindqvist, analyst</option>
                <option value="JP">J. Park, can only read</option>
              </select>
            </label>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you did in this demo</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.logNone ? (
              <p style={st.smallMuted}>
                Nothing yet. Comparisons, repeats, refused attempts at either, and the two factor buttons are listed here.
              </p>
            ) : null}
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
            <h3 style={st.h18}>A second comparison was made</h3>
          </div>
          <p style={st.lead}>
            Weights of 0.50, 0.30 and 0.20 total 1.00, so the average is shown: USD 30,499, below the USD 250,000 reserve. The three plans
            and the first comparison are unchanged. A mockup cannot prove that it was saved.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the comparison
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
            <h3 style={st.h18}>No scenarios for this project</h3>
          </div>
          <p style={st.lead}>
            Start with a baseline from MDL-0007 v1.3. Its review is still open. The downside and reverse stress start from that baseline.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              See an example baseline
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
            <h3 style={st.h18}>612 of 1,000 paths finished so far</h3>
          </div>
          <p style={st.lead}>No range is shown until every path has finished. Paths that stop are listed with a reason.</p>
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
            <h3 style={st.h18}>You cannot make a comparison or repeat a run</h3>
          </div>
          <p style={st.lead}>
            You can read the plans and try other settings, but nothing you try is kept. The project owner can change that.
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
            <h3 style={st.h18}>The assumptions changed</h3>
          </div>
          <p style={st.lead}>
            The saved plans use ASM-0007 v4. Version 5 (demo) lowers the gross margin from 72% to 70%. The v4 plans are kept.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Show the plans on v5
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
            <h3 style={st.h18}>The weights do not add up</h3>
          </div>
          <p style={st.lead}>
            They total 1.10, so no weighted figure is shown. GeFi does not rescale them, because that would change your judgement.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Edit the weights
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1544() {
  return <IssueScreen issue={1544} screen={Screen} context={Context} view={View} />;
}
