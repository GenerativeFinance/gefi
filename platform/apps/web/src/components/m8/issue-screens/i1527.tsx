"use client";
// #1527 Service operations report: delivery and cost per result
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1527.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>{v.org}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>{v.crumb}</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <p style={st.intro}>{v.h1P}</p>
      </div>
      {v.is?.primary ? (
        <>
          {v.full ? (
            <div role="group" aria-label="Week" style={st.wrap8}>
              {(v.wks ?? []).map((o: Values, i0: number) => (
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
          ) : null}
          {v.ok ? (
            <div style={st.kpiGrid}>
              <Kpi label="On time" value={v.k1} note={v.k1s} />
              <Kpi label="Accepted receipts" value={v.k2} note={v.k2s} />
              <Kpi label="Attempts" value={v.k3} note={v.k3s} />
              <Kpi label="Cost per successful result" value={v.k4} note={v.k4s} />
            </div>
          ) : null}
        </>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.none ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Service report</h3>
                <span style={st.pill}>Access rule: proposed</span>
              </div>
              <p id="dn1527" tabIndex={-1} role="status" style={st.answerLarge}>
                This report is about the whole service. Only its operators can open it.
              </p>
              <p style={st.text}>
                Being the administrator of an organisation does not give access. If you have a question about your own work, ask your
                contact at the service.
              </p>
            </section>
          ) : null}
          {v.w51 ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>How many results arrived on time this week?</h3>
                <span style={st.pill}>Demo data</span>
              </div>
              <p
                id="em1527"
                tabIndex={-1}
                role="status"
                style={{
                  margin: "0",
                  fontSize: "20px",
                  lineHeight: "1.5",
                  color: "var(--tx)",
                  fontWeight: "700",
                  overflowWrap: "anywhere",
                }}
              >
                Rate not shown: nothing is due yet.
              </p>
              <p style={st.text}>
                The week of 14 to 20 Dec 2026 is still running. No operation had been requested when it was read on 15 Dec 2026, 11:00. A
                rate needs at least one operation whose deadline has passed.
              </p>
              <p style={st.smallMuted}>
                Deadline for this week: 5 minutes. Internal target: 90%. Version 2, used only for requests from 14 Dec 2026.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.w50} style={st.buttonPrimary}>
                  Go to the week of 7 to 13 Dec 2026
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>How many results arrived on time last week, and can that be stated?</h3>
                  <span style={st.pill}>Demo data</span>
                </div>
                <p
                  id="hd1527"
                  tabIndex={-1}
                  role="status"
                  style={{
                    margin: "0",
                    fontSize: "20px",
                    lineHeight: "1.5",
                    color: "var(--tx)",
                    fontWeight: "700",
                    overflowWrap: "anywhere",
                  }}
                >
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.rs ? (
                  <div role="img" aria-label={v.altR} style={{ display: "flex", flexDirection: "column" }}>
                    <div
                      aria-hidden="true"
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "12px",
                        color: "var(--mu)",
                        paddingBottom: "4px",
                      }}
                    >
                      <span>All results of the week</span>
                      <span className={css.num}>100%</span>
                    </div>
                    <div
                      aria-hidden="true"
                      style={{
                        display: "flex",
                        height: "26px",
                        borderRadius: "4px",
                        overflow: "hidden",
                        border: "1px solid var(--control-border)",
                      }}
                    >
                      {(v.seg ?? []).map((x: Values, i0: number) => (
                        <div key={i0} style={{ width: x?.w, background: x?.f }} />
                      ))}
                    </div>
                    <svg
                      aria-hidden="true"
                      width="100%"
                      height="30"
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      style={{ display: "block" }}
                    >
                      <polygon points="80,0 100,0 100,100 0,100" fill="var(--s3)" />
                    </svg>
                    <div aria-hidden="true" style={{ background: "var(--s3)", borderRadius: "0 0 8px 8px", padding: "0 14px 10px" }}>
                      <div style={{ position: "relative", height: "128px" }}>
                        <span
                          style={{
                            position: "absolute",
                            left: v.tg,
                            top: "0",
                            transform: "translateX(-50%)",
                            fontSize: "13px",
                            lineHeight: "18px",
                            fontWeight: "600",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Target 90%
                        </span>
                        <span
                          style={{
                            position: "absolute",
                            left: v.tg,
                            top: "20px",
                            height: "62px",
                            borderLeft: "2px dashed var(--tx)",
                            zIndex: "1",
                          }}
                        />
                        <span
                          style={{
                            position: "absolute",
                            left: "0",
                            right: "0",
                            top: "76px",
                            height: "2px",
                            background: "var(--control-border)",
                          }}
                        />
                        <span
                          style={{
                            position: "absolute",
                            left: v.z1,
                            width: v.zw,
                            top: "28px",
                            height: "48px",
                            boxSizing: "border-box",
                            background: v.zf,
                            border: `2px solid ${v.zb}`,
                          }}
                        />
                        <span
                          className={css.num}
                          style={{
                            position: "absolute",
                            left: v.zl,
                            top: "82px",
                            transform: v.zt,
                            fontSize: "20px",
                            lineHeight: "26px",
                            fontWeight: "700",
                          }}
                        >
                          {v.zlT}
                        </span>
                        {v.two_ ? (
                          <span
                            className={css.num}
                            style={{
                              position: "absolute",
                              left: v.zr,
                              top: "82px",
                              fontSize: "20px",
                              lineHeight: "26px",
                              fontWeight: "700",
                            }}
                          >
                            {v.zrT}
                          </span>
                        ) : null}
                        <span
                          className={css.num}
                          style={{
                            position: "absolute",
                            left: "0",
                            top: "110px",
                            fontSize: "12px",
                            lineHeight: "16px",
                            color: "var(--mu)",
                          }}
                        >
                          80%
                        </span>
                        <span
                          className={css.num}
                          style={{
                            position: "absolute",
                            right: "0",
                            top: "110px",
                            fontSize: "12px",
                            lineHeight: "16px",
                            color: "var(--mu)",
                          }}
                        >
                          100%
                        </span>
                      </div>
                    </div>
                  </div>
                ) : null}
                {v.noR ? (
                  <div
                    style={{
                      border: "2px dashed var(--wa)",
                      borderRadius: "8px",
                      padding: "22px 14px",
                      textAlign: "center",
                      fontSize: "16px",
                      fontWeight: "600",
                    }}
                  >
                    {v.noT}
                  </div>
                ) : null}
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                    gap: "10px",
                  }}
                >
                  {(v.leg ?? []).map((x: Values, i0: number) => (
                    <li key={i0} style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                      <span
                        aria-hidden="true"
                        style={{
                          flex: "none",
                          width: "22px",
                          height: "22px",
                          marginTop: "2px",
                          borderRadius: "4px",
                          border: "1px solid var(--control-border)",
                          background: x?.f,
                        }}
                      />
                      <span style={{ fontSize: "13px", lineHeight: "1.45" }}>
                        <strong className={css.num} style={{ fontSize: "15px" }}>
                          {x?.n} {x?.a}
                        </strong>
                        <span style={{ display: "block", color: "var(--mu)" }}>{x?.b}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p style={st.smallMuted}>A receipt says that a result was accepted. It does not say when.</p>
                <dl style={st.factList}>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Fixed at the request</dt>
                    <dd className={css.num} style={st.factValue}>
                      Test backtests on demo data. Week of 7 to 13 Dec 2026, COH-W50, version 1. Deadline: 10 minutes after the request.
                      Internal target: 90%. Accepted: the result was saved and has a receipt.
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Sources</dt>
                    <dd className={css.num} style={st.factValue}>
                      {v.fresh}
                    </dd>
                  </div>
                </dl>
                <div style={st.row}>
                  <button type="button" onClick={v.nbF} id="nb1527" style={st.buttonPrimary}>
                    {v.nbT}
                  </button>
                  <button type="button" aria-pressed={v.ocP} onClick={v.ocF} style={st.choice}>
                    {v.ocT}
                  </button>
                </div>
                {v.mA ? (
                  <p id="ma1527" tabIndex={-1} role="status" style={st.callout}>
                    {v.mA}
                  </p>
                ) : null}
                {v.ocO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Every operation that was read has one outcome</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("26%")}>
                              Outcome
                            </th>
                            <th scope="col" style={st.columnHead("14%", "right")}>
                              Operations
                            </th>
                            <th scope="col" style={st.columnHead("34%")}>
                              What it means
                            </th>
                            <th scope="col" style={st.columnHead("26%")}>
                              Counts as
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.OUTC ?? []).map((r: Values, i0: number) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Every operation that was read has one outcome</div>
                        <ul style={st.plainList}>
                          {(v.OUTC ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Operations</dt>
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
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Counts as</dt>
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
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What is missing, and which investigation helps?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.boxStrong}>
                    <div
                      style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "4px 12px", alignItems: "center" }}
                    >
                      <h4 style={st.h14}>Records of when results finished</h4>
                      <span className={css.num} style={{ fontSize: "13px", fontWeight: "600", color: "var(--wa)" }}>
                        {v.enK}
                      </span>
                    </div>
                    <p style={st.small}>{v.enP}</p>
                    <p id="is1527" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.isT}
                    </p>
                    {v.i1 ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.i1F} style={st.buttonPrimary}>
                          {v.i1T}
                        </button>
                      </div>
                    ) : null}
                    {v.i1L ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.i1F} style={st.button}>
                          {v.i1T}
                        </button>
                      </div>
                    ) : null}
                    {v.i2 ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.i2F} style={st.buttonPrimary}>
                          Read the original job list again (simulated)
                        </button>
                      </div>
                    ) : null}
                    {v.i3 ? (
                      <>
                        <label style={st.fieldLabel}>
                          Test a faulty copy before accepting
                          <select value={v.flt} onChange={v.setFlt} id="ft1527" style={st.input}>
                            <option value="ok">The records as found</option>
                            <option value="gap">One entry is missing</option>
                            <option value="time">The times are out of order</option>
                            <option value="open">One record says not finished</option>
                          </select>
                        </label>
                        <div style={st.row}>
                          {v.i3O ? (
                            <button type="button" onClick={v.i3F} style={st.buttonPrimary}>
                              {v.i3T}
                            </button>
                          ) : null}
                          {v.i3R ? (
                            <button type="button" onClick={v.i3F} style={st.button}>
                              {v.i3T}
                            </button>
                          ) : null}
                        </div>
                        {v.i3R ? <p style={st.smallMuted}>Only the service owner can accept them.</p> : null}
                      </>
                    ) : null}
                    {v.mI ? (
                      <p id="mi1527" tabIndex={-1} role="status" style={st.callout}>
                        {v.mI}
                      </p>
                    ) : null}
                  </div>
                  <div style={st.boxStrong}>
                    <div
                      style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "4px 12px", alignItems: "center" }}
                    >
                      <h4 style={st.h14}>Technical traces</h4>
                      <span className={css.num} style={{ fontSize: "13px", fontWeight: "600", color: "var(--mu)" }}>
                        {v.trK}
                      </span>
                    </div>
                    <p style={st.small}>{v.trP_}</p>
                    <p id="ts1527" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.tsT}
                    </p>
                    {v.t1 ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.t1F} style={st.button}>
                          Open INQ-0032 for the lost traces
                        </button>
                      </div>
                    ) : null}
                    {v.mT ? (
                      <p id="mt1527" tabIndex={-1} role="status" style={st.callout}>
                        {v.mT}
                      </p>
                    ) : null}
                  </div>
                </div>
                <p style={st.smallMuted}>
                  The service owner and the reliability role can open both. Opening one changes no figure and starts no job.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What must not be concluded from this report?</h3>
                  <span style={st.pill}>Proposed, not in the product</span>
                </div>
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                    gap: "10px 16px",
                    fontSize: "13px",
                    lineHeight: "1.5",
                  }}
                >
                  <li style={{ borderLeft: "3px solid var(--wa)", paddingLeft: "10px" }}>
                    <strong>{v.niA}</strong> {v.niB}
                  </li>
                  <li style={{ borderLeft: "3px solid var(--wa)", paddingLeft: "10px" }}>
                    <strong>Accepted does not mean on time, or right.</strong> No result was checked for correctness here.
                  </li>
                  <li style={{ borderLeft: "3px solid var(--wa)", paddingLeft: "10px" }}>
                    <strong>Lost traces do not mean lost results.</strong> Every operation that was read has a receipt.
                  </li>
                  <li style={{ borderLeft: "3px solid var(--wa)", paddingLeft: "10px" }}>
                    <strong>One test week is not a trend or a promise.</strong> It is not a service objective and says nothing about how
                    often the service can be reached.
                  </li>
                </ul>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.liP} onClick={v.liF} style={st.choice}>
                    {v.liT}
                  </button>
                </div>
                {v.liO ? (
                  <ul style={st.bulletList}>
                    <li>“Too early” is judged against the end of the week, not against the last deadlines.</li>
                    <li>If nothing at all can be read, no alert is raised.</li>
                    <li>Values that are numbers are not filtered, so an amount passed as a value would leave.</li>
                    <li>A cost in an unexpected currency is left out of the totals. Only the unit check shows it.</li>
                    <li>One missing cost in USD also hides the cost in EUR.</li>
                    <li>The proposed code gives a cost per result even while a source is missing. This page does not.</li>
                    <li>It counts no receipts and shows no budget use. Alerts are not stored, and nobody is named to receive them.</li>
                  </ul>
                ) : null}
              </section>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Do attempts and receipts fit together?</h3>
                    <span style={st.pill}>Demo data</span>
                  </div>
                  <p id="br1527" tabIndex={-1} role="status" style={st.answer}>
                    {v.brT}
                  </p>
                  <p style={st.small}>{v.brP}</p>
                  <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "10px" }}>
                    {(v.BR ?? []).map((x: Values, i0: number) => (
                      <li key={i0} style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                        <span
                          style={{ display: "flex", justifyContent: "space-between", gap: "12px", fontSize: "13px", fontWeight: "600" }}
                        >
                          <span>{x?.a}</span>
                          <span className={css.num} style={{ fontSize: "15px" }}>
                            {x?.n}
                          </span>
                        </span>
                        <span aria-hidden="true" style={{ display: "flex", height: "16px" }}>
                          {(x?.q ?? []).map((y: Values, i2: number) => (
                            <span key={i2} style={{ boxSizing: "border-box", width: y?.w, border: y?.b, background: y?.f }} />
                          ))}
                        </span>
                        {x?.x ? <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{x?.b}</span> : null}
                      </li>
                    ))}
                  </ul>
                  <p
                    id="rd1527"
                    tabIndex={-1}
                    role="status"
                    style={{
                      margin: "0",
                      fontSize: "13px",
                      lineHeight: "1.5",
                      color: "var(--tx)",
                      fontWeight: "600",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {v.rdT}
                  </p>
                  <div style={st.row}>
                    <button type="button" onClick={v.reaGo} style={st.button}>
                      Read one again (simulated)
                    </button>
                    <button type="button" aria-pressed={v.rlP} onClick={v.rlF} style={st.choice}>
                      {v.rlT}
                    </button>
                  </div>
                  {v.mD ? (
                    <p id="md1527" tabIndex={-1} role="status" style={st.callout}>
                      {v.mD}
                    </p>
                  ) : null}
                  {v.rlO ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>Repeated reads</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("38%")}>
                                When, UTC
                              </th>
                              <th scope="col" style={st.columnHead("32%")}>
                                Answer
                              </th>
                              <th scope="col" style={st.columnHead("30%")}>
                                Added
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.RL ?? []).map((r: Values, i0: number) => (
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
                          <div style={st.strong14}>Repeated reads</div>
                          <ul style={st.plainList}>
                            {(v.RL ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Answer</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Added</dt>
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
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What did each successful result cost?</h3>
                    <span style={st.pill}>Demo data</span>
                  </div>
                  <p id="ct1527" tabIndex={-1} role="status" style={st.answer}>
                    {v.ctT}
                  </p>
                  <p style={st.small}>{v.ctP}</p>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Invented test costs of the week</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("16%")}>
                            Currency
                          </th>
                          <th scope="col" style={st.columnHead("22%", "right")}>
                            Spent
                          </th>
                          <th scope="col" style={st.columnHead("16%", "right")}>
                            Results
                          </th>
                          <th scope="col" style={st.columnHead("21%", "right")}>
                            Each
                          </th>
                          <th scope="col" style={st.columnHead("25%", "right")}>
                            Test budget used
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.CT ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Invented test costs of the week</div>
                      <ul style={st.plainList}>
                        {(v.CT ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Spent</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Results</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Each</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.d}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Test budget used</dt>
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
                  {v.altC ? <p style={st.tinyMutedText}>{v.altC}</p> : null}
                </section>
              </div>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>When is no rate shown?</h3>
                    <span style={st.pill}>Proposed, not in the product</span>
                  </div>
                  <p id="pt1527" tabIndex={-1} role="status" style={st.answer}>
                    {v.ptT}
                  </p>
                  <p style={st.small}>
                    If a source is missing or was read too early, or an operation has no stored deadline, no rate and no cost per result is
                    shown. Known counts stay visible.
                  </p>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Sources of this week</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("28%")}>
                            Source
                          </th>
                          <th scope="col" style={st.columnHead("20%", "right")}>
                            Operations
                          </th>
                          <th scope="col" style={st.columnHead("26%")}>
                            Read, UTC
                          </th>
                          <th scope="col" style={st.columnHead("26%")}>
                            State
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.PT ?? []).map((r: Values, i0: number) => (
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
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>Sources of this week</div>
                      <ul style={st.plainList}>
                        {(v.PT ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Operations</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Read, UTC</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>State</dt>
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
                  <ul style={st.bulletList}>
                    <li>{v.unT}</li>
                    <li>{v.nuT}</li>
                  </ul>
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.caP} onClick={v.caF} style={st.choice}>
                      {v.caT}
                    </button>
                  </div>
                  {v.caO ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>Six examples, calculated from the week as it was first read</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("28%")}>
                                Case
                              </th>
                              <th scope="col" style={st.columnHead("18%")}>
                                On time
                              </th>
                              <th scope="col" style={st.columnHead("22%")}>
                                Cost per result
                              </th>
                              <th scope="col" style={st.columnHead("32%")}>
                                What helps
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.CASES ?? []).map((r: Values, i0: number) => (
                              <tr key={i0}>
                                <th scope="row" style={st.cellHead}>
                                  {r?.a}
                                </th>
                                <td className={css.num} style={st.cell}>
                                  {r?.c}
                                </td>
                                <td className={css.num} style={st.cell}>
                                  {r?.e}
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
                          <div style={st.strong14}>Six examples, calculated from the week as it was first read</div>
                          <ul style={st.plainList}>
                            {(v.CASES ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>On time</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.c}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Cost per result</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.e}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>What helps</dt>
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
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Why were results late?</h3>
                    <span style={st.pill}>Demo data</span>
                  </div>
                  <p id="lt1527" tabIndex={-1} role="status" style={st.answer}>
                    {v.ltT}
                  </p>
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                    <div
                      role="img"
                      aria-label={v.dyA}
                      style={{
                        display: "flex",
                        gap: "8px",
                        alignItems: "flex-end",
                        borderBottom: "1px solid var(--control-border)",
                        height: "124px",
                      }}
                    >
                      {(v.DY ?? []).map((d: Values, i0: number) => (
                        <div key={i0} aria-hidden="true" style={{ flex: "1 1 0", minWidth: "0", display: "flex", flexDirection: "column" }}>
                          {(d?.q ?? []).map((y: Values, i2: number) => (
                            <span
                              key={i2}
                              style={{ height: y?.h, background: y?.f, borderTop: "1px solid var(--bg)", boxSizing: "border-box" }}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                    <div aria-hidden="true" style={{ display: "flex", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                      {(v.DY ?? []).map((d: Values, i0: number) => (
                        <span key={i0} className={css.num} style={{ flex: "1 1 0", minWidth: "0", textAlign: "center" }}>
                          {d?.n}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p style={st.tinyMutedText}>By day of request, December 2026. Colours as in the first card.</p>
                  <p style={st.small}>{v.ltP}</p>
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.dyP} onClick={v.dyF} style={st.choice}>
                      {v.dyT}
                    </button>
                  </div>
                  {v.dyO ? (
                    <>
                      {v.nd0 ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>{v.dyC}</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("24%")}>
                                    Day
                                  </th>
                                  <th scope="col" style={st.columnHead("19%", "right")}>
                                    Requested
                                  </th>
                                  <th scope="col" style={st.columnHead("19%", "right")}>
                                    On time
                                  </th>
                                  <th scope="col" style={st.columnHead("19%", "right")}>
                                    No evidence
                                  </th>
                                  <th scope="col" style={st.columnHead("19%", "right")}>
                                    Late
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.DY ?? []).map((r: Values, i0: number) => (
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
                              <div style={st.strong14}>{v.dyC}</div>
                              <ul style={st.plainList}>
                                {(v.DY ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Requested</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>On time</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.c}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>No evidence</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.d}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Late</dt>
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
                      {v.nd1 ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>{v.dyC}</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("20%")}>
                                    Day
                                  </th>
                                  <th scope="col" style={st.columnHead("17%", "right")}>
                                    Requested
                                  </th>
                                  <th scope="col" style={st.columnHead("15%", "right")}>
                                    On time
                                  </th>
                                  <th scope="col" style={st.columnHead("17%", "right")}>
                                    No evidence
                                  </th>
                                  <th scope="col" style={st.columnHead("14%", "right")}>
                                    Late
                                  </th>
                                  <th scope="col" style={st.columnHead("17%", "right")}>
                                    No deadline
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.DY ?? []).map((r: Values, i0: number) => (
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
                              <div style={st.strong14}>{v.dyC}</div>
                              <ul style={st.plainList}>
                                {(v.DY ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Requested</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>On time</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.c}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>No evidence</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.d}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Late</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.e}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>No deadline</dt>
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
                    </>
                  ) : null}
                </section>
              </div>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Would we notice a user problem?</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p style={st.smallMuted}>Rehearsal of 14 Dec 2026 in a separate test. It counts in no week.</p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Hour
                      <select value={v.hr} onChange={v.setHr} id="hr1527" style={st.input}>
                        <option value="1">14:00 to 15:00</option>
                        <option value="2">15:00 to 16:00</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      What is lost
                      <select value={v.ls} onChange={v.setLs} id="ls1527" style={st.input}>
                        <option value="nothing">Nothing</option>
                        <option value="traces">Traces</option>
                        <option value="entries">One result record</option>
                      </select>
                    </label>
                  </div>
                  <p id="rq1527" tabIndex={-1} role="status" style={st.answer}>
                    {v.rhT}
                  </p>
                  <dl style={st.factList}>
                    {(v.rhL ?? []).map((d: Values, i0: number) => (
                      <div key={i0} style={st.factRow}>
                        <dt style={st.factLabel}>{d?.k}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {d?.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.amP} onClick={v.amF} style={st.choice}>
                      {v.amT}
                    </button>
                  </div>
                  {v.amO ? (
                    <>
                      <div role="group" aria-label="Course of the alert" style={st.wrap8}>
                        {(v.scs ?? []).map((o: Values, i0: number) => (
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
                          <caption style={st.caption}>{v.alC}</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("16%")}>
                                Time, UTC
                              </th>
                              <th scope="col" style={st.columnHead("34%")}>
                                What happens
                              </th>
                              <th scope="col" style={st.columnHead("50%")}>
                                Alert
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.AL ?? []).map((r: Values, i0: number) => (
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
                          <div style={st.strong14}>{v.alC}</div>
                          <ul style={st.plainList}>
                            {(v.AL ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>What happens</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Alert</dt>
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
                        A message holds the step, the kind of work, the week or test name, the cause and the time. It names no institution,
                        person, job or amount.
                      </p>
                    </>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="h11527" style={st.buttonHeld}>
                      ⊘ Connect a real alert channel
                    </button>
                  </div>
                  <p id="h11527" style={st.tinyMuted}>
                    Unavailable. No alert service is connected, and nobody has been named to receive alerts (#1282).
                  </p>
                </section>
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Can the count be changed later?</h3>
                      <span style={st.pill}>Proposed, not in the product</span>
                    </div>
                    <p style={st.text}>
                      No. The kind of work, the week, the deadline, the target and the rule for “accepted” (saved, with a receipt) are fixed
                      at the moment of the request. A new version counts only for later requests: from 14 Dec 2026 the deadline is 5 minutes
                      (version 2).
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.cnP} onClick={v.cnF} style={st.choice}>
                        {v.cnT}
                      </button>
                      <button type="button" aria-pressed={v.dqP} onClick={v.dqF} style={st.choice}>
                        {v.dqT}
                      </button>
                    </div>
                    {v.cnO ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Try a cancellation</h4>
                        <p style={st.smallMuted}>One test operation was requested on 9 Dec 2026, 12:00:00. Its deadline is 12:10:00.</p>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Customer request checked
                            <select value={v.cv} onChange={v.setCv} id="cv1527" style={st.input}>
                              <option value="yes">Yes</option>
                              <option value="no">No</option>
                            </select>
                          </label>
                          <label style={st.fieldLabel}>
                            Cancellation asked for
                            <select value={v.cc} onChange={v.setCc} id="cc1527" style={st.input}>
                              <option value="599">12:09:59</option>
                              <option value="600">12:10:00</option>
                              <option value="120">12:02:00</option>
                              <option value="">Not asked for</option>
                            </select>
                          </label>
                          <label style={st.fieldLabel}>
                            What happened to the work
                            <select value={v.ce} onChange={v.setCe} id="ce1527" style={st.input}>
                              <option value="none">No result</option>
                              <option value="a90">Accepted at 12:01:30</option>
                              <option value="f90">Failed at 12:01:30</option>
                              <option value="a600">Accepted at 12:10:00</option>
                              <option value="a601">Accepted at 12:10:01</option>
                            </select>
                          </label>
                        </div>
                        <p id="cx1527" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.cxT}
                        </p>
                        <p style={st.tinyMutedText}>
                          Nothing records today who asked for a cancellation, so in practice none can be checked yet.
                        </p>
                      </div>
                    ) : null}
                    {v.dqN ? <p style={st.small}>{v.dqW}</p> : null}
                    {v.dqY ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Not used. The deadline was fixed at the request</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("40%")}>
                                  Deadline
                                </th>
                                <th scope="col" style={st.columnHead("20%", "right")}>
                                  On time
                                </th>
                                <th scope="col" style={st.columnHead("20%", "right")}>
                                  No evidence
                                </th>
                                <th scope="col" style={st.columnHead("20%", "right")}>
                                  Late
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.DQ ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Not used. The deadline was fixed at the request</div>
                            <ul style={st.plainList}>
                              {(v.DQ ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>On time</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>No evidence</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Late</dt>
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
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Does private text leave with the technical data?</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p id="pv1527" tabIndex={-1} role="status" style={st.answer}>
                      {v.pvT}
                    </p>
                    <p style={st.small}>{v.pvP}</p>
                    <p style={st.small}>{v.pvN}</p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.pxP} onClick={v.pxF} style={st.choice}>
                        {v.pxT}
                      </button>
                    </div>
                    {v.pxO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>One private text in each place</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("34%")}>
                                  Place
                                </th>
                                <th scope="col" style={st.columnHead("44%")}>
                                  What the filter does
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  Exported with it
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.PVR ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>One private text in each place</div>
                            <ul style={st.plainList}>
                              {(v.PVR ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>What the filter does</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Exported with it</dt>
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
                    <p style={st.tinyMutedText}>
                      Only four labels may leave: kind of work, week, step and outcome, each from a fixed list. This checks a small test
                      set. It is not a proof about real logs.
                    </p>
                  </section>
                </div>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What goes into the weekly review?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="rh1527" tabIndex={-1} role="status" style={st.answer}>
                  {v.rhH}
                </p>
                <p style={st.text}>{v.rvP}</p>
                <label style={st.fieldStack}>
                  Your note on the corrective action
                  <textarea
                    id="nt1527"
                    rows={2}
                    maxLength={2000}
                    value={v.note}
                    onChange={v.setNote}
                    aria-invalid={v.inv?.ne}
                    aria-describedby="e-nt1527"
                    style={st.textarea}
                  />
                </label>
                {v.ne ? (
                  <p role="alert" id="e-nt1527" style={st.fieldError}>
                    {v.ne}
                  </p>
                ) : null}
                <p style={st.tinyMutedText}>
                  Up to 240 characters. Words that promise something to customers are refused. The check finds only a few such words.
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.rvGo} style={st.buttonPrimary}>
                    Prepare the weekly review (on this page)
                  </button>
                </div>
                {v.mR ? (
                  <p id="rm1527" tabIndex={-1} role="status" style={st.callout}>
                    {v.mR}
                  </p>
                ) : null}
                <ul style={st.plainList}>
                  {(v.RV ?? []).map((v_0: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button type="button" id={v_0?.id} aria-expanded={v_0?.exp} onClick={v_0?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{v_0?.a}</span>
                            <span style={st.tinyMutedAny}>{v_0?.b}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: v_0?.col }}>{v_0?.c}</span>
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
                            {(v_0?.L ?? []).map((d: Values, i2: number) => (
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
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h21527" style={st.buttonHeld}>
                        ⊘ Send the review
                      </button>
                    </div>
                    <p id="h21527" style={st.tinyMuted}>
                      Unavailable. There is no schedule, no storage and no receiver for reviews yet.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h31527" style={st.buttonHeld}>
                        ⊘ Publish a service objective or uptime figure
                      </button>
                    </div>
                    <p id="h31527" style={st.tinyMuted}>
                      Unavailable. Journeys, deadlines, targets and who responds are still open (#1282).
                    </p>
                  </div>
                </div>
              </section>
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1527" style={st.input}>
                  <option value="owner">Service owner (role without a name)</option>
                  <option value="reliability">Reliability role (without a name)</option>
                  <option value="okafor">A. Okafor, administrator of Northwind</option>
                  <option value="park">J. Park, read-only at Northwind</option>
                </select>
              </label>
              {v.full ? (
                <>
                  <label style={st.fieldLabel}>
                    Load an example
                    <select value={v.exv} onChange={v.setEx} id="ex1527" style={st.input}>
                      <option value="">Choose an example</option>
                      <option value="week">The week as it was first read</option>
                      <option value="missing">Organisation C is missing</option>
                      <option value="early">Organisation C was read too early</option>
                      <option value="no_objective">One deadline is missing</option>
                      <option value="no_cost">One cost is missing</option>
                      <option value="wrong_unit">One cost is in GBP</option>
                    </select>
                  </label>
                  <p style={st.tinyMutedText}>
                    Loading an example clears the investigations, the kept reviews and the list of what you did.
                  </p>
                </>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.full ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? (
                    <p style={st.smallMuted}>
                      Nothing yet. Investigations, simulated readings, kept reviews and loaded examples are listed here.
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
              ) : null}
              {v.full ? (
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
                          <strong>On time, late, no evidence, range, target</strong>
                          <br />
                          onTime, failures, unknown, due, onTimeRange
                          <br />
                          <span style={st.muted}>
                            Proposed code of #1939 at 917613909, checked on 24 Dec 2026. Not on main: it was merged into another
                            branch, and open pull request #2113 would bring it to main. Tested on its own, not part of the
                            running product.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Attempts and accepted receipts</strong>
                          <br />
                          attempts; no receipt count
                          <br />
                          <span style={st.muted}>
                            Attempts are in the proposed report. The receipt count and the check that both fit are proposed on this page
                            only.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Entries of 11 Dec 2026 and INQ-0031</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>
                            Invented here. The database keeps an operation and its numbered entries together, so an original could be read
                            again. The separate copy that lost them is an assumption.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Cost per result, spent</strong>
                          <br />
                          costPerAcceptedResult
                          <br />
                          <span style={st.muted}>
                            The proposed code divides by results whose time is known. This page follows the owner’s rule: the total cost,
                            with failed and cancelled runs, divided by the results that finished successfully. A result counts when its
                            receipt was accepted. All costs and test budgets are invented.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Budget use, reasons for lateness, kept reviews</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>Proposed on this page only.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Kind of work, week, deadline, rule and target</strong>
                          <br />
                          objective, revision
                          <br />
                          <span style={st.muted}>Proposed code of #1939. Stored in the same step that accepts an operation for work.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Filter for technical data, alerts</strong>
                          <br />
                          telemetry_other_values, alert steps
                          <br />
                          <span style={st.muted}>
                            Proposed code of #1939. It counts replaced values. The number of dropped fields is counted by this page only.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Who may open the page</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>
                            Proposed. Neither the service owner nor the reliability role exists in the product. The proposed code asks for
                            no user.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Who gets the report</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>
                            Recipients: service owner and reliability role. Purpose: improve the service. Fields: totals only. Storage
                            place, retention and end of access are not decided. Nothing goes to an outside service.
                          </span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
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
            <h3 style={st.h18}>Nothing is due yet in COH-W51</h3>
          </div>
          <p style={st.lead}>
            The week of 14 to 20 Dec 2026 is still running and no operation had been requested when it was read. No rate is shown, because
            there is nothing to divide by. This is an example. The button resets the demo and loads it.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the week without results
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
            <h3 style={st.h18}>Matching receipts with job entries</h3>
          </div>
          <p style={st.lead}>The sources of COH-W50 are being read. No rate and no cost per result is shown until all four are complete.</p>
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
            <h3 style={st.h18}>{v.dnH}</h3>
          </div>
          <p style={st.lead}>{v.dnP}</p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimary}>
              {v.dnB}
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
            <h3 style={st.h18}>Organisation C was read too early</h3>
          </div>
          <p style={st.lead}>
            It was read on 13 Dec 2026, 23:59, before the week closed. The known counts stay visible, but no rate and no cost per result is
            shown until it is read again. This is an example. The button resets the demo and loads it.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the week with an early reading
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
            <h3 style={st.h18}>Organisation C could not be read</h3>
          </div>
          <p style={st.lead}>
            Nobody knows how many operations it holds, so no rate is shown, not even a provisional one. On the page, “Read the source again
            (simulated)” completes the week. This is an example. The button resets the demo and loads it.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the week with a missing source
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1527() {
  return <IssueScreen issue={1527} screen={Screen} context={Context} view={View} />;
}
