"use client";
// #1562 Paper-only replay panel with funded quantities
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1562.mjs";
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
        <div style={st.tinyNote}>/portfolio</div>
        <h2 style={st.title}>Paper replay result</h2>
        <p style={st.intro}>
          What a test of one buy earned over the planned months, how much of the order cash could pay for, and which months have no result.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.kA} value={v.kAv} note={v.kAs} />
          <Kpi label={<>Combined result, {v.pn} windows</>} value={v.kBv} note={v.kBs} />
          <Kpi label="Shares funded" value={v.kCv} note={v.kCs} />
          <Kpi label={v.kD} value={v.kDv} note={v.kDs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <p
            style={{
              margin: "0",
              border: "1px solid var(--wa)",
              borderRadius: "8px",
              padding: "10px 14px",
              fontSize: "14px",
              lineHeight: "1.5",
              overflowWrap: "anywhere",
            }}
          >
            <strong>On paper only.</strong> Separate test account, {v.cashT} (demo). PF-01 is not changed. Live order routing is held.
          </p>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What did this replay earn after costs?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <p id="out1562" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.hT}
            </p>
            <p style={st.text}>{v.hP}</p>
            {v.hasY ? (
              <ul style={st.plainList}>
                {(v.why ?? []).map((r: Values, i0: number) => (
                  <li
                    key={i0}
                    style={{
                      borderLeft: "3px solid var(--wa)",
                      paddingLeft: "10px",
                      fontSize: "14px",
                      lineHeight: "1.5",
                      overflowWrap: "anywhere",
                    }}
                  >
                    <strong>{r?.t}</strong> {r?.d}
                  </li>
                ))}
              </ul>
            ) : null}
            <div style={st.row}>
              <div style={{ flex: "1 1 260px", minWidth: "0" }}>
                <p style={st.text}>{v.nxT}</p>
              </div>
              {v.needV ? (
                <button type="button" aria-disabled="true" aria-describedby="sw1562" style={st.buttonHeld}>
                  ⊘ Supply window values
                </button>
              ) : null}
              {v.hasW3 ? (
                <button type="button" onClick={v.openW} style={st.buttonPrimary}>
                  Open {v.fW}
                </button>
              ) : null}
            </div>
            {v.needV ? (
              <p id="sw1562" style={st.tinyMuted}>
                Supply window values is unavailable: no screen takes them yet. The analyst, R. Lindqvist, would record them outside this
                demo, under the same locked plan.
              </p>
            ) : null}
            {v.shT ? (
              <>
                <div style={st.columns}>
                  <div role="img" aria-label={v.chartAlt} style={st.stack6}>
                    <div style={st.strong14}>Result of each window, after costs</div>
                    <div
                      style={{
                        display: "flex",
                        gap: "8px",
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                        background: "var(--bg)",
                        padding: "10px",
                      }}
                    >
                      {(v.bars ?? []).map((b: Values, i0: number) => (
                        <div
                          key={i0}
                          style={{
                            flex: "1 1 0",
                            minWidth: "0",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                            textAlign: "center",
                            fontSize: "12px",
                            lineHeight: "1.35",
                          }}
                        >
                          <span style={{ fontWeight: "600" }}>{b?.id}</span>
                          <div style={{ position: "relative", height: "100px", border: `1px ${b?.st}`, borderRadius: "6px" }}>
                            <span style={{ position: "absolute", left: "0", right: "0", top: "50%", borderTop: "1px solid var(--mu)" }} />
                            <span style={{ position: "absolute", left: "25%", right: "25%", top: b?.y, height: b?.h, background: b?.c }} />
                          </div>
                          <span className={css.num} style={st.anywhere}>
                            {b?.t}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Three ways to measure the same two windows</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("34%")}>
                            Measure
                          </th>
                          <th scope="col" style={st.columnHead("20%", "right")}>
                            W-1
                          </th>
                          <th scope="col" style={st.columnHead("20%", "right")}>
                            W-2
                          </th>
                          <th scope="col" style={st.columnHead("26%", "right")}>
                            W-1 and W-2
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.lines ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Three ways to measure the same two windows</div>
                      <ul style={st.plainList}>
                        {(v.lines ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>W-1</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>W-2</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>W-1 and W-2</dt>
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
                </div>
                <p style={st.smallMuted}>{v.feT}</p>
              </>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>How much of the order was funded?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <p id="fu1562" tabIndex={-1} role="status" style={st.answer}>
              {v.fT}
            </p>
            <p style={st.text}>{v.fP}</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Opening cash, USD
                <input
                  type="text"
                  inputMode="decimal"
                  id="ca1562"
                  value={v.o?.ca}
                  onBlur={v.ocm}
                  onKeyDown={v.oke}
                  onChange={v.so?.ca}
                  aria-invalid={v.inv?.eCa}
                  aria-describedby="e-ca1562"
                  style={st.input}
                />
              </label>
              <label style={st.fieldLabel}>
                Price, USD a share
                <input
                  type="text"
                  inputMode="decimal"
                  id="px1562"
                  value={v.o?.px}
                  onBlur={v.ocm}
                  onKeyDown={v.oke}
                  onChange={v.so?.px}
                  aria-invalid={v.inv?.ePx}
                  aria-describedby="e-px1562"
                  style={st.input}
                />
              </label>
              <label style={st.fieldLabel}>
                Fee, basis points
                <input
                  type="text"
                  inputMode="decimal"
                  id="fe1562"
                  value={v.o?.fe}
                  onBlur={v.ocm}
                  onKeyDown={v.oke}
                  onChange={v.so?.fe}
                  aria-invalid={v.inv?.eFe}
                  aria-describedby="e-fe1562"
                  style={st.input}
                />
              </label>
              <label style={st.fieldLabel}>
                Shares requested
                <input
                  type="text"
                  inputMode="decimal"
                  id="wa1562"
                  value={v.o?.wa}
                  onBlur={v.ocm}
                  onKeyDown={v.oke}
                  onChange={v.so?.wa}
                  aria-invalid={v.inv?.eWa}
                  aria-describedby="e-wa1562"
                  style={st.input}
                />
              </label>
              <label style={st.fieldLabel}>
                Smallest lot, shares
                <input
                  type="text"
                  inputMode="decimal"
                  id="lo1562"
                  value={v.o?.lo}
                  onBlur={v.ocm}
                  onKeyDown={v.oke}
                  onChange={v.so?.lo}
                  aria-invalid={v.inv?.eLo}
                  aria-describedby="e-lo1562"
                  style={st.input}
                />
              </label>
              <label style={st.fieldLabel}>
                Shares on offer
                <input
                  type="text"
                  inputMode="decimal"
                  id="sh1562"
                  value={v.o?.sh}
                  onBlur={v.ocm}
                  onKeyDown={v.oke}
                  onChange={v.so?.sh}
                  aria-invalid={v.inv?.eSh}
                  aria-describedby="e-sh1562"
                  style={st.input}
                />
              </label>
            </div>
            {v.eCa ? (
              <p role="alert" id="e-ca1562" style={st.fieldError}>
                {v.eCa}
              </p>
            ) : null}
            {v.ePx ? (
              <p role="alert" id="e-px1562" style={st.fieldError}>
                {v.ePx}
              </p>
            ) : null}
            {v.eFe ? (
              <p role="alert" id="e-fe1562" style={st.fieldError}>
                {v.eFe}
              </p>
            ) : null}
            {v.eWa ? (
              <p role="alert" id="e-wa1562" style={st.fieldError}>
                {v.eWa}
              </p>
            ) : null}
            {v.eLo ? (
              <p role="alert" id="e-lo1562" style={st.fieldError}>
                {v.eLo}
              </p>
            ) : null}
            {v.eSh ? (
              <p role="alert" id="e-sh1562" style={st.fieldError}>
                {v.eSh}
              </p>
            ) : null}
            {v.oM ? (
              <p id="om1562" tabIndex={-1} role="status" style={st.callout}>
                {v.oM}
              </p>
            ) : null}
            {v.ordOk ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Requested and funded</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("16%")} />
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          Shares
                        </th>
                        <th scope="col" style={st.columnHead("19%", "right")}>
                          Share value, USD
                        </th>
                        <th scope="col" style={st.columnHead("15%", "right")}>
                          Fee, USD
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          Total, USD
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          Cash after, USD
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.ord ?? []).map((r: Values, i0: number) => (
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
                          <td className={css.num} style={st.cellRight}>
                            {r?.f}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Requested and funded</div>
                    <ul style={st.plainList}>
                      {(v.ord ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Shares</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Share value, USD</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Fee, USD</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Total, USD</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Cash after, USD</dt>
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
            <p style={st.smallMuted}>
              Rule: buy the largest whole-lot quantity that cash and the shares on offer allow. No credit is used. 10 basis points is 0.10%.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Which windows count?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <div role="group" aria-label="Locked plan" style={st.wrap8}>
              {(v.plans ?? []).map((o: Values, i0: number) => (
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
            <p id="wi1562" tabIndex={-1} role="status" style={st.answer}>
              {v.wT}
            </p>
            {v.cntOk ? (
              <dl style={{ margin: "0", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "8px" }}>
                {(v.cnt ?? []).map((r: Values, i0: number) => (
                  <div key={i0} style={{ border: "1px solid var(--ln)", borderRadius: "8px", padding: "8px 12px" }}>
                    <dt style={st.tinyNote}>{r?.k}</dt>
                    <dd className={css.num} style={{ margin: "0", fontSize: "16px", fontWeight: "700" }}>
                      {r?.v}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <p style={st.text}>{v.duT}</p>
            <p style={st.smallMuted}>
              The windows use the order above: the same opening cash, shares and fee. Change the order and they are worked out again.
            </p>
            <ul
              style={{
                listStyle: "none",
                margin: "0",
                padding: "0",
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                alignItems: "start",
                gap: "8px",
              }}
            >
              {(v.wins ?? []).map((w: Values, i0: number) => (
                <li key={i0} style={st.disclosure}>
                  <button type="button" id={w?.id} aria-expanded={w?.exp} onClick={w?.tog} style={st.disclosureButton}>
                    <span style={st.disclosureText}>
                      <span style={st.stackMin}>
                        <span style={st.strong14}>{w?.t}</span>
                        <span style={st.tinyMutedAny}>{w?.s}</span>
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
                      <div style={st.stack6min}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="ev1562" style={st.buttonHeld}>
                            ⊘ Open /evaluation
                          </button>
                        </div>
                        <p id="ev1562" style={st.tinyMuted}>
                          The page exists in the product but is not opened from this mockup. It has no page for study STU-0120 yet.
                        </p>
                      </div>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            <div style={st.columns}>
              <ul style={st.plainList}>
                <li style={st.disclosure}>
                  <button type="button" id={v.pl?.id} aria-expanded={v.pl?.exp} onClick={v.pl?.tog} style={st.disclosureButton}>
                    <span style={st.disclosureText}>
                      <span style={st.stackMin}>
                        <span style={st.strong14}>The locked plan and its fingerprint</span>
                        <span style={st.tinyMutedAny}>Any change to the plan is refused</span>
                      </span>
                      <span style={{ fontSize: "13px", fontWeight: "600", color: v.pl?.col }}>{v.pl?.r}</span>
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
                      style={{ flex: "none", transform: `rotate(${v.pl?.rot})` }}
                    >
                      <path d="M4 7l5 5 5-5" />
                    </svg>
                  </button>
                  {v.pl?.open ? (
                    <div style={st.disclosureBody}>
                      <dl style={st.factList}>
                        {(v.pl?.d ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <p style={st.smallMuted}>
                        The combined figure links the windows of one study. It is not proof of one continuous account: whether a position
                        receipt is genuine, and whether a window opens where the last one closed, are not checked.
                      </p>
                    </div>
                  ) : null}
                </li>
              </ul>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Records received (test sets)
                  <select value={v.rec} onChange={v.setRec} id="re1562" style={st.input}>
                    <option value="base">As received, W-1 twice</option>
                    <option value="nodup">W-1 and W-2, once each</option>
                    <option value="none">No records</option>
                    <option value="conf">W-1 again, with another closing price</option>
                    <option value="confR">W-1 again, with another receipt</option>
                    <option value="nopos">W-2 without its position receipt</option>
                    <option value="pos1">A position receipt on W-1</option>
                    <option value="cent">W-2 price 0.01, late charge 10.08</option>
                    <option value="zero">W-2 price 0.00, late charge 0.10</option>
                    <option value="neg">W-2 price 0.00, late charge 1,400.10</option>
                    <option value="late">As the 0.10 charge, and W-3 gains later</option>
                  </select>
                </label>
                {v.four ? (
                  <button type="button" onClick={v.edGo} style={st.button}>
                    Try to drop W-3 and W-4
                  </button>
                ) : null}
                {v.notB ? (
                  <button type="button" onClick={v.reB} style={st.button}>
                    Go back to the first records
                  </button>
                ) : null}
              </div>
            </div>
            {v.wM ? (
              <p id="wm1562" tabIndex={-1} role="status" style={st.callout}>
                {v.wM}
              </p>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Would this trial quote pass for W-3?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <p id="fx1562" tabIndex={-1} role="status" style={st.answer}>
              {v.qT}
            </p>
            <p style={st.text}>{v.qP}</p>
            <p
              id="ho1562"
              tabIndex={-1}
              role="status"
              style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--tx)", fontWeight: "400", overflowWrap: "anywhere" }}
            >
              {v.hoT}
            </p>
            <p style={st.smallMuted}>
              Why W-3 needs a quote: in this demo W-3 also tests a currency trade, USD to EUR to GBP and back to USD. Without a quote in
              time that trade cannot be tested, so W-3 has no result. Linking the test to W-3 is proposed.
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
                Time of the GBP/USD quote
                <select value={v.ts} onChange={v.setTs} id="ts1562" style={st.input}>
                  <option value="999">999 ms, as received</option>
                  <option value="1000">1,000 ms</option>
                  <option value="1075">1,075 ms</option>
                  <option value="1076">1,076 ms</option>
                  <option value="1101">1,101 ms</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Amount to trade
                <select value={v.sz} onChange={v.setSz} id="sz1562" style={st.input}>
                  <option value="1000">USD 1,000</option>
                  <option value="1599">USD 1,599</option>
                  <option value="1600">USD 1,600</option>
                  <option value="1601">USD 1,601</option>
                  <option value="2000">USD 2,000</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Amount funded
                <select value={v.fd} onChange={v.setFd} id="fd1562" style={st.input}>
                  <option value="2000">USD 2,000</option>
                  <option value="999">USD 999</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Smallest gain accepted
                <select value={v.fl} onChange={v.setFl} id="fl1562" style={st.input}>
                  <option value="0">More than 0 basis points</option>
                  <option value="163.2">More than 163.2</option>
                  <option value="200">More than 200</option>
                </select>
              </label>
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
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Quote age when used, limit 500 ms</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("26%")}>
                          Quote
                        </th>
                        <th scope="col" style={st.columnHead("24%", "right")}>
                          Stamped
                        </th>
                        <th scope="col" style={st.columnHead("22%", "right")}>
                          Age
                        </th>
                        <th scope="col" style={st.columnHead("28%")}>
                          Check
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.ages ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Quote age when used, limit 500 ms</div>
                    <ul style={st.plainList}>
                      {(v.ages ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Stamped</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Age</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Check</dt>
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
                <p style={st.smallMuted}>
                  The decision was at 1,100 ms and took 400 ms to act on, so each quote is used at 1,500 ms. All quotes must also be within
                  75 ms of each other. Only then is size checked.
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.atGo} style={st.buttonPrimary}>
                    Attach this quote to W-3 (simulated)
                  </button>
                </div>
                {v.qM ? (
                  <p id="qm1562" tabIndex={-1} role="status" style={st.callout}>
                    {v.qM}
                  </p>
                ) : null}
              </div>
              <div style={st.box}>
                <h4 style={st.h14}>If the last trade does not fill</h4>
                <p style={st.smallMuted}>Separate example, all quotes in time, starting with USD 1,000.00.</p>
                <label style={st.fieldLabel}>
                  GBP sold back to USD
                  <select value={v.xf} onChange={v.setXf} id="xf1562" style={st.input}>
                    <option value="0">None</option>
                    <option value="0.5">Half</option>
                    <option value="1">All</option>
                  </select>
                </label>
                <p id="le1562" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.xT}
                </p>
                <dl style={st.factList}>
                  {(v.xd ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What do all the costs add up to?</h3>
              <span style={st.pill}>Simulated here, code awaiting review</span>
            </div>
            <p style={st.smallMuted}>
              A separate example account with USD 100,000.00: buy 100 units of a March contract, move to June, sell 100 XYZ short, then
              close both.
            </p>
            <p id="co1562" tabIndex={-1} role="status" style={st.answer}>
              {v.cT}
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>From result to cash, USD</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("66%")}>
                        Line
                      </th>
                      <th scope="col" style={st.columnHead("34%", "right")}>
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.brg ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>From result to cash, USD</div>
                  <ul style={st.plainList}>
                    {(v.brg ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Amount</dt>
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
              <div style={st.stack12min}>
                <p style={st.small}>
                  {v.rlT} {v.tuT}
                </p>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.stP} onClick={v.stF} style={st.choice}>
                    Change costs and show each trade: {v.stT}
                  </button>
                </div>
                <div style={st.box}>
                  <h4 style={st.h14}>A replay stops at zero</h4>
                  <p style={st.smallMuted}>USD 100,000.00 account, 1,000 shares sold short at 100.00, no fee.</p>
                  <label style={st.fieldLabel}>
                    Price then moves to
                    <select value={v.zp} onChange={v.setZp} id="zp1562" style={st.input}>
                      <option value="199.99">199.99</option>
                      <option value="200">200.00</option>
                      <option value="late">200.00, then 0.01</option>
                    </select>
                  </label>
                  <p id="ze1562" tabIndex={-1} role="status" style={st.textStrong}>
                    {v.zT}
                  </p>
                </div>
              </div>
            </div>
            {v.stO ? (
              <>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Fee
                    <select value={v.cf} onChange={v.setCf} id="cf1562" style={st.input}>
                      <option value="0">0 basis points</option>
                      <option value="10">10 basis points</option>
                      <option value="25">25 basis points</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Borrow rate, a year
                    <select value={v.cb} onChange={v.setCb} id="cb1562" style={st.input}>
                      <option value="0">0.00%</option>
                      <option value="360">3.60%</option>
                      <option value="1000">10.00%</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Days held
                    <select value={v.cd} onChange={v.setCd} id="cd1562" style={st.input}>
                      <option value="0">0</option>
                      <option value="1">1</option>
                      <option value="10">10</option>
                      <option value="90">90</option>
                    </select>
                  </label>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Cash after each trade, USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("46%")}>
                          Trade
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          Prices
                        </th>
                        <th scope="col" style={st.columnHead("24%", "right")}>
                          Cash after
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.steps ?? []).map((r: Values, i0: number) => (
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
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Cash after each trade, USD</div>
                    <ul style={st.plainList}>
                      {(v.steps ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Prices</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Cash after</dt>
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
                <p style={st.smallMuted}>
                  An order in this example is refused in full, never made smaller, if a quote is over 500 ms old, the lot is not whole, too
                  little is on offer, no borrow rate exists or cash is short.
                </p>
              </>
            ) : null}
          </section>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 285px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Can these option prices be used?</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p
                id="op1562"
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
                {v.pT}
              </p>
              <p style={st.small}>{v.pP}</p>
              <label style={st.fieldLabel}>
                Test-period prices
                <select value={v.os} onChange={v.setOs} id="os1562" style={st.input}>
                  <option value="def">15.00 against 5.00, received</option>
                  <option value="eq">14.50 against 5.00</option>
                  <option value="over">14.51 against 5.00</option>
                  <option value="nosz">No size at 15.00</option>
                  <option value="fin">One price, no volatility</option>
                  <option value="split">Call and put split up</option>
                  <option value="chr">Test before calibration</option>
                </select>
              </label>
              <p style={st.text}>{v.opN}</p>
              <div style={st.row}>
                <button type="button" aria-pressed={v.ogP} onClick={v.ogF} style={st.choice}>
                  Groups and rules: {v.ogT}
                </button>
              </div>
              {v.ogO ? (
                <>
                  <ul style={st.plainList}>
                    {(v.grp ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          padding: "10px 12px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                        }}
                      >
                        <div style={{ fontSize: "13px", fontWeight: "600" }}>{r?.a}</div>
                        <dl style={st.factList}>
                          {(r?.d ?? []).map((d: Values, i2: number) => (
                            <div key={i2} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </li>
                    ))}
                  </ul>
                  <p style={st.smallMuted}>
                    All prices are for SYN-INDEX in USD: European, cash settled, one contract each side, no fees. Everything quoted at one
                    time stays together: same underlying, currency, terms and time, with all strikes and expiries. Calls and puts are paired
                    by strike and expiry. Volatility figures were worked out beforehand.
                  </p>
                </>
              ) : null}
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What is the two-year rate?</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p
                id="ra1562"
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
                {v.rT}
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
                  One-year rate, %
                  <input
                    type="text"
                    inputMode="decimal"
                    id="r11562"
                    value={v.r1}
                    onChange={v.setR1}
                    aria-invalid={v.inv?.eR1}
                    aria-describedby="e-r11562"
                    style={st.input}
                  />
                </label>
                <label style={st.fieldLabel}>
                  Two-year rate, %
                  <input
                    type="text"
                    inputMode="decimal"
                    id="r21562"
                    value={v.r2}
                    onChange={v.setR2}
                    aria-invalid={v.inv?.eR2}
                    aria-describedby="e-r21562"
                    style={st.input}
                  />
                </label>
              </div>
              {v.eR1 ? (
                <p role="alert" id="e-r11562" style={st.fieldError}>
                  {v.eR1}
                </p>
              ) : null}
              {v.eR2 ? (
                <p role="alert" id="e-r21562" style={st.fieldError}>
                  {v.eR2}
                </p>
              ) : null}
              {v.rOk ? (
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
              ) : null}
              <p style={st.smallMuted}>
                Annual coupons, valued on a coupon date, in whole coupon years. Within 0.000000005 points of the exact value.
              </p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Is this interest rate usable?</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p
                id="ac1562"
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
                {v.aT}
              </p>
              <p style={st.smallMuted}>What 1.00 becomes with interest from 1 January 2025. Checked apart from the two-year rate.</p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 110px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Rate
                  <select value={v.ar} onChange={v.setAr} id="ar1562" style={st.input}>
                    <option value="4">4%</option>
                    <option value="6">6%</option>
                    <option value="-99">−99%</option>
                    <option value="-100">−100%</option>
                    <option value="-100.01">−100.01%</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Day count
                  <select value={v.ab} onChange={v.setAb} id="ab1562" style={st.input}>
                    <option value="365">Act/365F</option>
                    <option value="360">Act/360</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Period
                  <select value={v.ad} onChange={v.setAd} id="ad1562" style={st.input}>
                    <option value="365">365 days</option>
                    <option value="0">Same day</option>
                  </select>
                </label>
              </div>
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Not available here</h3>
              <span style={st.pill}>Proposed, not in the product</span>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                gap: "12px",
                alignItems: "start",
              }}
            >
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="po1562" style={st.buttonHeld}>
                    ⊘ Place order
                  </button>
                </div>
                <p id="po1562" style={st.tinyMuted}>
                  Unavailable. Live order routing is held.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="fa1562" style={st.buttonHeld}>
                    ⊘ Fund account
                  </button>
                </div>
                <p id="fa1562" style={st.tinyMuted}>
                  Unavailable. No money moves from this screen.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="sv1562" style={st.buttonHeld}>
                    ⊘ Save to study
                  </button>
                </div>
                <p id="sv1562" style={st.tinyMuted}>
                  Proposed. Nothing is stored, and /evaluation has no page for STU-0120.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="ss1562" style={st.buttonHeld}>
                    ⊘ Share or send
                  </button>
                </div>
                <p id="ss1562" style={st.tinyMuted}>
                  Unavailable. Nothing leaves this page.
                </p>
              </div>
            </div>
            <p style={st.text}>Reviewer role: market research reviewer. Not yet signed.</p>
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
                    <strong>Shares funded, cash left</strong>
                    <br />
                    fundedShares, residualShares, cashAfterMinor
                    <br />
                    <span style={st.muted}>Sizing rule in the current research code; example values from its tests</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Windows planned, with data, received, repeated</strong>
                    <br />
                    plannedWindows, distinctPopulatedWindows, receivedRows, duplicateRows
                    <br />
                    <span style={st.muted}>Window rule in the current research code. Dates and study STU-0120 are demo values</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Combined result</strong>
                    <br />
                    linkedWindowReturnFraction
                    <br />
                    <span style={st.muted}>
                      Same rule: given only when every planned window has a result. The figures for the first two windows are worked out on
                      this page from the order above and demo prices
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Plan fingerprint</strong>
                    <br />
                    lockedScheduleSha256
                    <br />
                    <span style={st.muted}>Worked out beforehand with the current code for the two demo plans</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Quote ages, leftover currency</strong>
                    <br />
                    quote timestamps, residual by currency
                    <br />
                    <span style={st.muted}>Currency check in the current research code. Its link to W-3 is proposed</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Spread, fees, borrowing, roll, turnover</strong>
                    <br />
                    borrowBps, rollCostIncludedMinor, turnoverMinor
                    <br />
                    <span style={st.muted}>Open change #1868, awaiting review. Demo trades use its test prices</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Option counts and spread limit</strong>
                    <br />
                    priceObservations, successfulInversions, eligibleInversions
                    <br />
                    <span style={st.muted}>Options check in the current research code; test prices</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Two-year rate, interest growth</strong>
                    <br />
                    discount factors, zero rate
                    <br />
                    <span style={st.muted}>
                      Rate check in the current research code; recomputed here from a synthetic example, no run is recorded
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Screens</strong>
                    <br />
                    None
                    <br />
                    <span style={st.muted}>None of these checks has a product screen or stored run yet</span>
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
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <label style={st.fieldLabel}>
                Acting as
                <select value={v.who} onChange={v.setWho} id="who1562" style={st.input}>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="AO">A. Okafor, treasurer and owner</option>
                  <option value="JP">J. Park, can only read</option>
                </select>
              </label>
              <p style={st.smallMuted}>
                Only the analyst can change the order, the records or the plan, or attach a quote. Everyone can try the separate examples;
                they change nothing in the replay.
              </p>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you did in this demo</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.logNone ? (
              <p style={st.smallMuted}>Nothing yet. Changes to the order, records, plan and attached quotes are listed here.</p>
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
            <h3 style={st.h18}>W-3 has a quote in time, but no result yet</h3>
          </div>
          <p style={st.lead}>
            A quote stamped 1,000 ms passes and is attached to W-3 (simulated, nothing is stored). W-3 still needs opening and closing
            values and W-4 is empty, so the combined result stays withheld. No screen takes those values: the analyst, R. Lindqvist, would
            record them outside this demo.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open W-3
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
            <h3 style={st.h18}>No records have arrived</h3>
          </div>
          <p style={st.lead}>
            The plan is locked with four windows, and all four stay visible: three are empty and W-3&apos;s quote was rejected. There are no
            earnings and no combined result to show.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              Show the four windows without a result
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
            <h3 style={st.h18}>Replaying window 3 of 4</h3>
          </div>
          <p style={st.lead}>
            Checking quote times first, then size. No new figure is shown until every check has run. This tab only shows how loading looks.
          </p>
          <div aria-hidden="true" style={st.skeleton92} />
          <div aria-hidden="true" style={st.skeleton76} />
          <div aria-hidden="true" style={st.skeleton84} />
          <div aria-hidden="true" style={st.skeleton60} />
          <div>
            <button type="button" onClick={v.back?.load} style={st.buttonPrimaryBase}>
              Return to the last reading
            </button>
          </div>
        </div>
      ) : null}
      {v.is?.denied ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>You can read this replay, not change it</h3>
          </div>
          <p style={st.lead}>
            J. Park can only read. The order, the records, the plan and attached quotes can be changed only by the analyst, R. Lindqvist.
            Nothing was changed.
          </p>
        </div>
      ) : null}
      {v.is?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>The plan was changed after it was locked</h3>
          </div>
          <p style={st.lead}>
            Someone tried to drop W-3 and W-4. The edited plan is refused and gives no result. The earlier reading stays, under its own
            fingerprint.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the refused change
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
            <h3 style={st.h18}>The account reached zero in W-2</h3>
          </div>
          <p style={st.lead}>
            The W-2 price fell to 0.00 and a late charge took the last 0.10 of cash. The replay stopped there. W-3 and W-4 are not counted
            and no return is given. From W-2 you can go back to the first records.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              View the stop point
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1562() {
  return <IssueScreen issue={1562} screen={Screen} context={Context} view={View} />;
}
