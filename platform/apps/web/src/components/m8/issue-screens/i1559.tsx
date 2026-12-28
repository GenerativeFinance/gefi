"use client";
// #1559 Forecast revision comparison with linked review
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1559.mjs";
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
        <h2 style={st.title}>Change to a forecast receipt date</h2>
        <p style={st.intro}>
          Cash review CR-0021 (demo): 13 weeks from 14 December 2026, in USD. See what new information changed and what judgement changed,
          beside the signed forecast.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Signed forecast, cash needed" value={v.kS} note={v.kSs} />
          <Kpi label="New information changed" value={v.kI} note={v.kIs} />
          <Kpi label={<>{v.jN} changed</>} value={v.kJ} note={v.kJs} />
          <Kpi label="Decision" value={v.kD} note={v.kDs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>May this change replace the signed forecast?</h3>
              <span style={st.pill}>Calculated here</span>
            </div>
            <p id="an1559" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.aT}
            </p>
            <ul style={st.plainList}>
              <li
                style={{
                  borderLeft: "3px solid var(--prit)",
                  paddingLeft: "10px",
                  fontSize: "14px",
                  lineHeight: "1.5",
                  overflowWrap: "anywhere",
                }}
              >
                <strong>New information.</strong> {v.iT}
              </li>
              <li
                style={{
                  borderLeft: "3px solid var(--wa)",
                  paddingLeft: "10px",
                  fontSize: "14px",
                  lineHeight: "1.5",
                  overflowWrap: "anywhere",
                }}
              >
                <strong>{v.jN}.</strong> {v.jT}
              </li>
            </ul>
            <div role="group" aria-label="Change to compare" style={st.wrap8}>
              {(v.subs ?? []).map((o: Values, i0: number) => (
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
            {v.wide ? (
              <table className={css.table} style={st.table}>
                <caption style={st.caption}>{v.fcC}</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("22%")}>
                      Forecast
                    </th>
                    <th scope="col" style={st.columnHead("11%")}>
                      Receipt date
                    </th>
                    <th scope="col" style={st.columnHead("14%")}>
                      What we knew by
                    </th>
                    <th scope="col" style={st.columnHead("14%", "right")}>
                      Cash needed, USD
                    </th>
                    <th scope="col" style={st.columnHead("13%", "right")}>
                      Lowest cash, USD
                    </th>
                    <th scope="col" style={st.columnHead("13%", "right")}>
                      Weeks below minimum
                    </th>
                    <th scope="col" style={st.columnHead("13%", "right")}>
                      Days closing below
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.fc ?? []).map((r: Values, i0: number) => (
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
                      <td className={css.num} style={st.cellRight}>
                        {r?.d}
                      </td>
                      <td className={css.num} style={st.cellRight}>
                        {r?.e}
                      </td>
                      <td className={css.num} style={st.cellRight}>
                        {r?.f}
                      </td>
                      <td className={css.num} style={st.cellRight}>
                        {r?.g}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {v.narrow ? (
              <div style={st.stack8}>
                <div style={st.strong14}>{v.fcC}</div>
                <ul style={st.plainList}>
                  {(v.fc ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.a}</div>
                      <dl style={st.factList}>
                        <div style={st.row12}>
                          <dt style={st.factLabelWide}>Receipt date</dt>
                          <dd className={css.num} style={st.factValueFlex}>
                            {r?.b}
                          </dd>
                        </div>
                        <div style={st.row12}>
                          <dt style={st.factLabelWide}>What we knew by</dt>
                          <dd className={css.num} style={st.factValueFlex}>
                            {r?.c}
                          </dd>
                        </div>
                        <div style={st.row12}>
                          <dt style={st.factLabelWide}>Cash needed, USD</dt>
                          <dd className={css.num} style={st.factValueFlex}>
                            {r?.d}
                          </dd>
                        </div>
                        <div style={st.row12}>
                          <dt style={st.factLabelWide}>Lowest cash, USD</dt>
                          <dd className={css.num} style={st.factValueFlex}>
                            {r?.e}
                          </dd>
                        </div>
                        <div style={st.row12}>
                          <dt style={st.factLabelWide}>Weeks below minimum</dt>
                          <dd className={css.num} style={st.factValueFlex}>
                            {r?.f}
                          </dd>
                        </div>
                        <div style={st.row12}>
                          <dt style={st.factLabelWide}>Days closing below</dt>
                          <dd className={css.num} style={st.factValueFlex}>
                            {r?.g}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {v.cgO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>What changed, and why</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("26%")}>
                          Cause
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          Cash needed, USD
                        </th>
                        <th scope="col" style={st.columnHead("16%", "right")}>
                          Weeks below minimum
                        </th>
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          Days closing below
                        </th>
                        <th scope="col" style={st.columnHead("26%")}>
                          Weeks affected
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cg ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>What changed, and why</div>
                    <ul style={st.plainList}>
                      {(v.cg ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Cash needed, USD</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Weeks below minimum</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Days closing below</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Weeks affected</dt>
                              <dd className={css.num} style={st.factValueFlex}>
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
            <p style={st.text}>{v.crT}</p>
            {v.rgT ? (
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>{v.rgT}</p>
            ) : null}
            <p style={st.smallMuted}>
              Minimum cash is USD 10,000 and excludes restricted cash. A week is below if its lowest point is, even for part of a day. Cash
              needed is one amount for the whole dip, not for each week.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Thirteen weeks of spendable cash</h3>
              <span style={st.pill}>Calculated here</span>
            </div>
            <div style={st.row}>
              <div role="group" aria-label="Measure" style={st.wrap8}>
                {(v.meas ?? []).map((o: Values, i0: number) => (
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
              <button type="button" aria-pressed={v.tvP} onClick={v.tvF} style={st.choice}>
                Show as a table: {v.tvT}
              </button>
            </div>
            {v.vC ? (
              <>
                <div
                  role="img"
                  aria-label={v.chartAlt}
                  style={{ display: "grid", gridTemplateColumns: "62px minmax(0, 1fr)", gap: "6px 0" }}
                >
                  <div className={css.num} style={{ position: "relative", height: "170px" }}>
                    {(v.ticks ?? []).map((t: Values, i0: number) => (
                      <span
                        key={i0}
                        style={{
                          position: "absolute",
                          right: "8px",
                          top: `calc(${t?.y} - 8px)`,
                          fontSize: "12px",
                          lineHeight: "16px",
                          color: "var(--mu)",
                        }}
                      >
                        {t?.t}
                      </span>
                    ))}
                  </div>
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
                        stroke="var(--bad)"
                        strokeWidth="1.5"
                        strokeDasharray="3 3"
                        vectorEffect="non-scaling-stroke"
                      />
                      <polyline
                        points={v.pS}
                        stroke="var(--control-border)"
                        strokeWidth="7"
                        strokeDasharray="0"
                        vectorEffect="non-scaling-stroke"
                      />
                      <polyline points={v.pR} stroke="var(--prit)" strokeWidth="3" strokeDasharray="0" vectorEffect="non-scaling-stroke" />
                      <polyline
                        points={v.pV}
                        stroke="var(--wa)"
                        strokeWidth="2.5"
                        strokeDasharray="7 5"
                        vectorEffect="non-scaling-stroke"
                      />
                      <polyline
                        points={v.pD}
                        stroke="var(--ok)"
                        strokeWidth="2.5"
                        strokeDasharray="2 4"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                    {v.wide ? (
                      <span
                        style={{ position: "absolute", left: "8px", top: v.zt, fontSize: "12px", lineHeight: "16px", color: "var(--bad)" }}
                      >
                        Minimum cash 10,000
                      </span>
                    ) : null}
                  </div>
                  <span />
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                    <span>14 Dec</span>
                    <span>Week of 25 Jan, USD</span>
                    <span>8 Mar</span>
                  </div>
                </div>
                <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                  <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                    <svg aria-hidden="true" width="34" height="8" style={st.noShrink}>
                      <line x1="0" x2="34" y1="4" y2="4" stroke="var(--control-border)" strokeWidth="7" strokeDasharray="0" />
                    </svg>
                    <span className={css.num}>Signed forecast</span>
                  </li>
                  {v.hR ? (
                    <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                      <svg aria-hidden="true" width="34" height="8" style={st.noShrink}>
                        <line x1="0" x2="34" y1="4" y2="4" stroke="var(--prit)" strokeWidth="3" strokeDasharray="0" />
                      </svg>
                      <span className={css.num}>{v.rN}</span>
                    </li>
                  ) : null}
                  {v.hV ? (
                    <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                      <svg aria-hidden="true" width="34" height="8" style={st.noShrink}>
                        <line x1="0" x2="34" y1="4" y2="4" stroke="var(--wa)" strokeWidth="2.5" strokeDasharray="7 5" />
                      </svg>
                      <span className={css.num}>{v.vN}</span>
                    </li>
                  ) : null}
                  {v.hD ? (
                    <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                      <svg aria-hidden="true" width="34" height="8" style={st.noShrink}>
                        <line x1="0" x2="34" y1="4" y2="4" stroke="var(--ok)" strokeWidth="2.5" strokeDasharray="2 4" />
                      </svg>
                      <span className={css.num}>{v.vN}, with the recorded draw</span>
                    </li>
                  ) : null}
                  {v.narrow ? (
                    <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                      <svg aria-hidden="true" width="34" height="8" style={st.noShrink}>
                        <line x1="0" x2="34" y1="4" y2="4" stroke="var(--bad)" strokeWidth="1.5" strokeDasharray="3 3" />
                      </svg>
                      <span className={css.num}>Minimum cash 10,000</span>
                    </li>
                  ) : null}
                </ul>
              </>
            ) : null}
            {v.tvO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.mN}, USD, by week</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("20%")}>
                          Week starting
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Signed forecast
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          {v.rN}
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          {v.vN}
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          With the recorded draw
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.wk ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>{v.mN}, USD, by week</div>
                    <ul style={st.plainList}>
                      {(v.wk ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Signed forecast</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>{v.rN}</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>{v.vN}</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>With the recorded draw</dt>
                              <dd className={css.num} style={st.factValueFlex}>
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
            <p style={st.text}>{v.wT}</p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Make the change, then have someone else decide</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                gap: "12px",
                alignItems: "start",
              }}
            >
              <label style={st.fieldLabel}>
                Acting as
                <select value={v.who} onChange={v.setWho} id="who1559" style={st.input}>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="AO">A. Okafor, treasurer and owner</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="JP">J. Park, can only read</option>
                </select>
              </label>
              <p style={st.smallMuted}>
                Proposed. Today GeFi keeps a value, a unit and a source for a changed input. It keeps no kind of change, no cutoff and no
                reason from the author. Who may approve is not decided yet.
              </p>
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
                <div style={st.row}>
                  <h4 style={st.h14}>1. The change</h4>
                  <span style={st.pill}>Proposed page: /scenarios</span>
                </div>
                {v.stl ? (
                  <p
                    id="st1559"
                    tabIndex={-1}
                    role="status"
                    style={{
                      margin: "0",
                      fontSize: "14px",
                      lineHeight: "1.5",
                      color: "var(--wa)",
                      fontWeight: "600",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {v.stT}
                  </p>
                ) : null}
                {v.isF ? <p style={st.smallMuted}>{v.baT} Type dates as YYYY-MM-DD and times as HH:MM, UTC.</p> : null}
                {v.isA ? (
                  <p style={st.smallMuted}>
                    Record it after it has happened. This does not draw money. Type times as YYYY-MM-DD HH:MM, UTC.
                  </p>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                    gap: "12px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack6min}>
                    <label style={st.fieldLabel}>
                      What kind of change is this?
                      <select
                        value={v.d?.k}
                        onChange={v.sf?.k}
                        id="kd1559"
                        aria-invalid={v.inv?.eK}
                        aria-describedby="e-kd1559"
                        style={st.input}
                      >
                        <option value="">Choose</option>
                        <option value="n">New information</option>
                        <option value="c">Data correction</option>
                        <option value="s">Scenario</option>
                        <option value="a">Action already taken</option>
                      </select>
                    </label>
                    {v.eK ? (
                      <p role="alert" id="e-kd1559" style={st.fieldError}>
                        {v.eK}
                      </p>
                    ) : null}
                    {v.kC ? (
                      <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                        No receipt date in this demo was recorded wrongly, so no correction can be submitted here. REV-0001 in the history
                        shows a corrected entry. A changed date is new information.
                      </p>
                    ) : null}
                  </div>
                  {v.isF ? (
                    <div style={st.stack6min}>
                      <label style={st.fieldLabel}>
                        Expected receipt date
                        <input
                          type="text"
                          id="dt1559"
                          value={v.d?.date}
                          onChange={v.sf?.date}
                          aria-invalid={v.inv?.eDate}
                          aria-describedby="e-dt1559"
                          style={st.input}
                        />
                      </label>
                      {v.eDate ? (
                        <p role="alert" id="e-dt1559" style={st.fieldError}>
                          {v.eDate}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {v.isA ? (
                    <div style={st.stack6min}>
                      <label style={st.fieldLabel}>
                        Amount drawn, USD
                        <input
                          type="text"
                          inputMode="decimal"
                          id="am1559"
                          value={v.d?.amt}
                          onChange={v.sf?.amt}
                          aria-invalid={v.inv?.eAmt}
                          aria-describedby="e-am1559"
                          style={st.input}
                        />
                      </label>
                      {v.eAmt ? (
                        <p role="alert" id="e-am1559" style={st.fieldError}>
                          {v.eAmt}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {v.isF ? (
                  <>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                        gap: "12px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.stack6min}>
                        <label style={st.fieldLabel}>
                          Evidence
                          <select
                            value={v.d?.ev}
                            onChange={v.sf?.ev}
                            id="ev1559"
                            aria-invalid={v.inv?.eEv}
                            aria-describedby="e-ev1559"
                            style={st.input}
                          >
                            <option value="">Choose</option>
                            <option value="EV-104">EV-104: will pay 15 Jan</option>
                            <option value="EV-118">EV-118: will pay 22 Jan</option>
                            <option value="EV-121">EV-121: will pay 27 Jan</option>
                          </select>
                        </label>
                        {v.eEv ? (
                          <p role="alert" id="e-ev1559" style={st.fieldError}>
                            {v.eEv}
                          </p>
                        ) : null}
                      </div>
                      <div style={st.stack6min}>
                        <label style={st.fieldLabel}>
                          What we knew by
                          <input
                            type="text"
                            id="cu1559"
                            value={v.d?.cut}
                            onChange={v.sf?.cut}
                            aria-invalid={v.inv?.eCut}
                            aria-describedby="e-cu1559"
                            style={st.input}
                          />
                        </label>
                        {v.eCut ? (
                          <p role="alert" id="e-cu1559" style={st.fieldError}>
                            {v.eCut}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div role="group" aria-label="Quick choice of cutoff" style={st.wrap8}>
                      {(v.cuts ?? []).map((o: Values, i0: number) => (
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
                    <p style={st.smallMuted}>{v.evT}</p>
                    {v.evW ? (
                      <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                        {v.evW}
                      </p>
                    ) : null}
                  </>
                ) : null}
                {v.isA ? (
                  <>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                        gap: "12px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.stack6min}>
                        <label style={st.fieldLabel}>
                          Decided
                          <input
                            type="text"
                            id="de1559"
                            value={v.d?.dec}
                            onChange={v.sf?.dec}
                            aria-invalid={v.inv?.eDec}
                            aria-describedby="e-de1559"
                            style={st.input}
                          />
                        </label>
                        {v.eDec ? (
                          <p role="alert" id="e-de1559" style={st.fieldError}>
                            {v.eDec}
                          </p>
                        ) : null}
                      </div>
                      <div style={st.stack6min}>
                        <label style={st.fieldLabel}>
                          Settled
                          <input
                            type="text"
                            id="se1559"
                            value={v.d?.stl}
                            onChange={v.sf?.stl}
                            aria-invalid={v.inv?.eStl}
                            aria-describedby="e-se1559"
                            style={st.input}
                          />
                        </label>
                        {v.eStl ? (
                          <p role="alert" id="e-se1559" style={st.fieldError}>
                            {v.eStl}
                          </p>
                        ) : null}
                      </div>
                      <div style={st.stack6min}>
                        <label style={st.fieldLabel}>
                          Decided by
                          <select
                            value={v.d?.db}
                            onChange={v.sf?.db}
                            id="db1559"
                            aria-invalid={v.inv?.eDb}
                            aria-describedby="e-db1559"
                            style={st.input}
                          >
                            <option value="">Choose</option>
                            <option value="AO">A. Okafor</option>
                            <option value="MH">M. Haddad</option>
                            <option value="RL">R. Lindqvist</option>
                          </select>
                        </label>
                        {v.eDb ? (
                          <p role="alert" id="e-db1559" style={st.fieldError}>
                            {v.eDb}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <label style={st.fieldLabel}>
                      Reference held outside GeFi
                      <input
                        type="text"
                        id="rf1559"
                        value={v.d?.ref}
                        onChange={v.sf?.ref}
                        aria-invalid={v.inv?.eRef}
                        aria-describedby="e-rf1559"
                        style={st.input}
                      />
                    </label>
                    {v.eRef ? (
                      <p role="alert" id="e-rf1559" style={st.fieldError}>
                        {v.eRef}
                      </p>
                    ) : null}
                  </>
                ) : null}
                <label style={st.fieldStack}>
                  Reason
                  <textarea
                    id="wy1559"
                    rows={2}
                    maxLength={2048}
                    value={v.d?.why}
                    onChange={v.sf?.why}
                    aria-invalid={v.inv?.eWhy}
                    aria-describedby="e-wy1559"
                    style={st.textarea}
                  />
                </label>
                {v.eWhy ? (
                  <p role="alert" id="e-wy1559" style={st.fieldError}>
                    {v.eWhy}
                  </p>
                ) : null}
                <p
                  id="pv1559"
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
                  {v.pvT}
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.sbF} style={st.buttonPrimary}>
                    {v.sbT}
                  </button>
                  <button type="button" onClick={v.toR} style={st.button}>
                    Go to the review
                  </button>
                </div>
                {v.fm ? (
                  <p id="fm1559" tabIndex={-1} role="status" style={st.callout}>
                    {v.fm}
                  </p>
                ) : null}
                {v.cfO ? (
                  <div
                    id="cf1559"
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
                    <strong>{v.cf?.h}</strong>
                    <p style={st.text}>{v.cf?.p}</p>
                    <dl style={st.factList}>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>{v.cf?.l}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {v.cf?.a}
                        </dd>
                      </div>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>Now submitted</dt>
                        <dd className={css.num} style={st.factValue}>
                          {v.cf?.b}
                        </dd>
                      </div>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>Yours</dt>
                        <dd className={css.num} style={st.factValue}>
                          {v.cf?.c}
                        </dd>
                      </div>
                    </dl>
                    <div style={st.row}>
                      <button type="button" onClick={v.cfK} style={st.button}>
                        {v.cf?.k}
                      </button>
                      {v.cf?.r ? (
                        <button type="button" onClick={v.cfR} style={st.buttonPrimary}>
                          {v.cf?.r}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
              <div style={st.box}>
                <div style={st.row}>
                  <h4 style={st.h14}>2. The independent review</h4>
                  <span style={st.pill}>Proposed page: /reviews</span>
                </div>
                <p id="rv1559" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.rvT}
                </p>
                {v.rvO ? (
                  <>
                    <dl style={st.factList}>
                      {(v.rvD ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <label style={st.fieldStack}>
                      Reason for the decision
                      <textarea
                        id="rr1559"
                        rows={2}
                        maxLength={2048}
                        value={v.rr}
                        onChange={v.setRr}
                        aria-invalid={v.inv?.eRr}
                        aria-describedby="e-rr1559"
                        style={st.textarea}
                      />
                    </label>
                    {v.eRr ? (
                      <p role="alert" id="e-rr1559" style={st.fieldError}>
                        {v.eRr}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.apF} style={st.buttonPrimary}>
                        Approve
                      </button>
                      <button type="button" onClick={v.rjF} style={st.button}>
                        Reject
                      </button>
                    </div>
                  </>
                ) : null}
                {v.rm ? (
                  <p id="rm1559" tabIndex={-1} role="status" style={st.callout}>
                    {v.rm}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" onClick={v.toC} style={st.button}>
                    Back to the change
                  </button>
                </div>
                <p style={st.smallMuted}>
                  The author never decides on their own change. An approved change becomes the signed forecast, with its own sign-off. The
                  earlier one is kept as it was.
                </p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Each result keeps its own sign-off</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("34%")}>
                          Result
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          Fingerprint
                        </th>
                        <th scope="col" style={st.columnHead("42%")}>
                          Sign-off
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.sg ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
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
                    <div style={st.strong14}>Each result keeps its own sign-off</div>
                    <ul style={st.plainList}>
                      {(v.sg ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Fingerprint</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Sign-off</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.d}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div style={st.row}>
                  <button type="button" aria-pressed={v.fdP} onClick={v.fdF} style={st.choice}>
                    Show full fingerprints: {v.fdT}
                  </button>
                </div>
                <p style={st.smallMuted}>A fingerprint shows which inputs were signed. It does not show that a forecast is right.</p>
              </div>
            </div>
          </section>
          <div style={st.columns}>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>History of this review</h3>
                <span style={st.pill}>Recorded in this demo</span>
              </div>
              <div role="group" aria-label="Kind of entry" style={st.wrap8}>
                {(v.hfs ?? []).map((o: Values, i0: number) => (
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
              <p style={st.smallMuted}>{v.hiT}</p>
              <ul style={st.plainList}>
                {(v.hist ?? []).map((v_0: Values, i0: number) => (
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
              <div style={st.row}>
                <button type="button" aria-disabled="true" aria-describedby="dr1559" style={st.buttonHeld}>
                  ⊘ Draw the facility, or send this outside GeFi
                </button>
              </div>
              <p id="dr1559" style={st.tinyMuted}>
                Not available: GeFi moves no money and sends nothing.
              </p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What the recorded draw does</h3>
                <span style={st.pill}>Demo record, proposed kind</span>
              </div>
              <p
                id="dw1559"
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
                {v.dwT}
              </p>
              {v.dwO ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Cash needed before and after the draw, USD</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("34%")}>
                            Forecast
                          </th>
                          <th scope="col" style={st.columnHead("21%", "right")}>
                            Before
                          </th>
                          <th scope="col" style={st.columnHead("21%", "right")}>
                            After
                          </th>
                          <th scope="col" style={st.columnHead("24%", "right")}>
                            Lowest cash after
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.dw ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Cash needed before and after the draw, USD</div>
                      <ul style={st.plainList}>
                        {(v.dw ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.row12}>
                                <dt style={st.factLabelWide}>Before</dt>
                                <dd className={css.num} style={st.factValueFlex}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.row12}>
                                <dt style={st.factLabelWide}>After</dt>
                                <dd className={css.num} style={st.factValueFlex}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.row12}>
                                <dt style={st.factLabelWide}>Lowest cash after</dt>
                                <dd className={css.num} style={st.factValueFlex}>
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
              <p style={st.text}>{v.dwP}</p>
              {v.dwA ? (
                <p style={st.smallMuted}>
                  This is recorded as an action, never as a false alert. GeFi cannot tell what would have happened without it. Its fee,
                  interest and repayment are not included.
                </p>
              ) : null}
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Did past edits help?</h3>
              <span style={st.pill}>Calculated here</span>
            </div>
            <p id="sc1559" tabIndex={-1} role="status" style={st.answer}>
              {v.scT}
            </p>
            <p style={st.text}>{v.scP}</p>
            <div style={st.row}>
              <div role="group" aria-label="Actual cash to score against" style={st.wrap8}>
                {(v.vers ?? []).map((o: Values, i0: number) => (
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
              <button type="button" aria-pressed={v.reP} onClick={v.reF} style={st.choice}>
                Rerun the original for F08 at the edit’s cutoff: {v.reT}
              </button>
            </div>
            <div style={st.columns}>
              {v.scO ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>{v.scC}</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("30%")}>
                            Measure
                          </th>
                          <th scope="col" style={st.columnHead("35%")}>
                            Original rerun
                          </th>
                          <th scope="col" style={st.columnHead("35%")}>
                            Edited forecast
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.ms ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>{v.scC}</div>
                      <ul style={st.plainList}>
                        {(v.ms ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.row12}>
                                <dt style={st.factLabelWide}>Original rerun</dt>
                                <dd className={css.num} style={st.factValueFlex}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.row12}>
                                <dt style={st.factLabelWide}>Edited forecast</dt>
                                <dd className={css.num} style={st.factValueFlex}>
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
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>Left out, and why</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("26%")}>
                        Case
                      </th>
                      <th scope="col" style={st.columnHead("74%")}>
                        Reason
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.lo ?? []).map((r: Values, i0: number) => (
                      <tr key={i0}>
                        <th scope="row" style={st.cellHead}>
                          {r?.a}
                        </th>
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
                  <div style={st.strong14}>Left out, and why</div>
                  <ul style={st.plainList}>
                    {(v.lo ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.row12}>
                            <dt style={st.factLabelWide}>Reason</dt>
                            <dd className={css.num} style={st.factValueFlex}>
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
            {v.scO ? <p style={st.text}>{v.rtT}</p> : null}
            <p style={st.text}>{v.f8T}</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Try a problem in the case data (demo)
                <select value={v.sc} onChange={v.setSc} id="pb1559" style={st.input}>
                  <option value="ok">None</option>
                  <option value="dup">F02 is in the list twice</option>
                  <option value="two">F02 has two different actuals</option>
                  <option value="miss">F04 has no edited forecast</option>
                  <option value="unit">F07 is in EUR, not USD</option>
                  <option value="one">Only one company, Cedar</option>
                  <option value="none">No case can be scored yet</option>
                </select>
              </label>
              <div style={st.row}>
                {v.scO ? (
                  <button type="button" aria-pressed={v.coP} onClick={v.coF} style={st.choice}>
                    Show by company: {v.coT}
                  </button>
                ) : null}
                <button type="button" aria-pressed={v.csP} onClick={v.csF} style={st.choice}>
                  Show all cases: {v.csT}
                </button>
              </div>
            </div>
            {v.coO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Edited miss minus rerun miss, by company</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("40%")}>
                          Company
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Cases
                        </th>
                        <th scope="col" style={st.columnHead("40%", "right")}>
                          Average difference, USD
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.bc ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Edited miss minus rerun miss, by company</div>
                    <ul style={st.plainList}>
                      {(v.bc ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Cases</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Average difference, USD</dt>
                              <dd className={css.num} style={st.factValueFlex}>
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
            {v.csO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Past cases: lowest spendable cash in four weeks</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("9%")}>
                          Case
                        </th>
                        <th scope="col" style={st.columnHead("12%")}>
                          Company
                        </th>
                        <th scope="col" style={st.columnHead("12%", "right")}>
                          Signed
                        </th>
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          Rerun
                        </th>
                        <th scope="col" style={st.columnHead("12%", "right")}>
                          Edited
                        </th>
                        <th scope="col" style={st.columnHead("13%", "right")}>
                          Actual
                        </th>
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          Review, min
                        </th>
                        <th scope="col" style={st.columnHead("14%")}>
                          In the result
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cs ?? []).map((r: Values, i0: number) => (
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
                          <td className={css.num} style={st.cellRight}>
                            {r?.f}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.g}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.h}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Past cases: lowest spendable cash in four weeks</div>
                    <ul style={st.plainList}>
                      {(v.cs ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Company</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Signed</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Rerun</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Edited</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Actual</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.f}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>Review, min</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.g}
                              </dd>
                            </div>
                            <div style={st.row12}>
                              <dt style={st.factLabelWide}>In the result</dt>
                              <dd className={css.num} style={st.factValueFlex}>
                                {r?.h}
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
            <p style={st.smallMuted}>
              Eleven invented past cases at five invented companies, all looking four weeks ahead. Both forecasts use one cutoff and one
              version of the actual. Not tested on real companies. A missed gap is a real gap with no alert. A false alert is an alert with
              no real gap. Exactly USD 10,000 is neither.
            </p>
          </section>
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
                    <strong>First signed forecast: receipt 15 Jan 2027, minimum cash USD 10,000</strong>
                    <br />
                    forecast.receiptDate, forecast.minimumCash
                    <br />
                    <span style={st.muted}>
                      Demo data. The payroll case and its USD 45,000 need come from a repository test, moved to new dates
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Cash needed, weeks and days below</strong>
                    <br />
                    preview.cashNeeded, preview.affectedWeeks
                    <br />
                    <span style={st.muted}>
                      Calculated here from three events: payroll, one receipt, one bill. The need rule exists in the product repository as
                      offline code, with no screen
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Original rerun at the edit’s cutoff</strong>
                    <br />
                    revision.cutoff, comparison.rerun
                    <br />
                    <span style={st.muted}>
                      Calculated here. A known-by-the-cutoff rule exists as offline code; the automatic rerun is proposed
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Kind, original and revised value, unit, evidence, reason</strong>
                    <br />
                    revision.type, .from, .to, .unit, .evidence, .reason
                    <br />
                    <span style={st.muted}>Proposed. Today only value, unit and one free-text source are stored</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Approval and sign-off</strong>
                    <br />
                    revision.approval, signoff.fingerprint
                    <br />
                    <span style={st.muted}>
                      Simulated here. Today an exact cash result can be reviewed by someone other than its maker; approval of a forecast
                      change is proposed
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Kept draft and comparison after a refused submission</strong>
                    <br />
                    revision.basedOn, draft
                    <br />
                    <span style={st.muted}>
                      Proposed. Today an out-of-date change is refused when it is applied, and a new one must be made
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Draw ACT-0003, USD 45,000</strong>
                    <br />
                    action.decidedAt, action.settledAt, action.answers
                    <br />
                    <span style={st.muted}>Demo record. No record type for this exists</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Past cases F01 to F11</strong>
                    <br />
                    evaluation.case
                    <br />
                    <span style={st.muted}>Invented. The range draws whole companies again and again and keeps the middle 95%</span>
                  </li>
                </ul>
              </>
            ) : null}
          </div>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                gap: "12px",
                alignItems: "start",
              }}
            >
              <div style={st.row}>
                <button type="button" onClick={v.okF} style={st.button}>
                  A. Okafor submits 22 Jan now
                </button>
              </div>
              <p style={st.smallMuted}>
                Use the button before submitting R. Lindqvist’s draft to see two people change the same date. The demo clock is 15 December
                2026, 11:00 UTC. One company, one currency, three cash events and no holiday calendar.
              </p>
            </div>
            {v.om ? (
              <p id="om1559" tabIndex={-1} role="status" style={st.callout}>
                {v.om}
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
            <h3 style={st.h18}>REV-0004 waits for an independent decision</h3>
          </div>
          <p style={st.lead}>
            R. Lindqvist’s change to 29 January 2027 is submitted in this demo. M. Haddad or A. Okafor decides. The signed forecast of 14
            December stays current until then.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the review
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
            <h3 style={st.h18}>No changes since the signed forecast</h3>
          </div>
          <p style={st.lead}>
            The signed forecast of 14 December is current. It already includes one payroll correction. New entries appear in the history
            with their kind, cutoff and approval.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              Start a change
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
            <h3 style={st.h18}>Rerunning the original at the 15 December 08:30 cutoff</h3>
          </div>
          <p style={st.lead}>
            The original method is run again with the same information the edit had. No difference is shown until it finishes. The signed
            forecast does not change.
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
            <h3 style={st.h18}>You cannot decide on your own change</h3>
          </div>
          <p style={st.lead}>
            R. Lindqvist wrote REV-0004, so cannot approve or reject it. M. Haddad or A. Okafor can decide, and nothing changes until then.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              See the refused decision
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
            <h3 style={st.h18}>Your draft is out of date</h3>
          </div>
          <p style={st.lead}>
            A. Okafor submitted REV-0004 for 22 January after R. Lindqvist started from REV-0001. The draft for 29 January has not been
            submitted.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the draft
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
            <h3 style={st.h18}>The submission was refused, and the draft was kept</h3>
          </div>
          <p style={st.lead}>
            REV-0004 came first. R. Lindqvist’s date, evidence, cutoff and reason are all kept. Keep REV-0004, or resubmit the draft on top
            of it.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Compare both changes
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1559() {
  return <IssueScreen issue={1559} screen={Screen} context={Context} view={View} />;
}
