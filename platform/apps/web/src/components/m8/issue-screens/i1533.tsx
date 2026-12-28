"use client";
// #1533 Version-aware model guide beside results
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1533.mjs";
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
        <div style={st.tinyNote}>/workspace/models</div>
        <h2 style={st.title}>Explain this result</h2>
        <p style={st.intro}>Open the guide for the exact version that made your result, then return to the same place.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Result you opened" value={v.rnI} note={v.rnS} />
          <Kpi label="First below zero" value={v.rnM} note={<>month-end cash {v.rnC} USD</>} />
          <Kpi label="Runway" value={<>{v.rnN} months</>} note="full months before that close" />
          <Kpi label="Guide" value={v.kG} note={v.kGs} />
        </div>
      ) : null}
      {v.is?.loading ? (
        <div style={st.kpiGrid}>
          <Kpi label="Result you opened" value={v.rnI} note={v.rnS} />
          <Kpi label="First below zero" value={v.rnM} note={<>month-end cash {v.rnC} USD</>} />
          <Kpi label="Runway" value={<>{v.rnN} months</>} note="full months before that close" />
          <Kpi label="Guide" value={v.kG} note={v.kGs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <div style={{ display: v.resDis, flexDirection: "column", gap: "16px", minWidth: "0" }}>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Your result</h3>
                </div>
                <p style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", color: "var(--tx)", overflowWrap: "anywhere" }}>
                  Cash lasts {v.rnN} full months. It first goes below zero in {v.rnM} ({v.rnC} USD).
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.exR} id="xr1533" style={st.buttonPrimary}>
                    Explain this result
                  </button>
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
                    ◇ SIMULATED
                  </span>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Month-end figures, {v.rnI}, USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("34%")}>
                          Month
                        </th>
                        <th scope="col" style={st.columnHead("33%")}>
                          Net cash flow
                        </th>
                        <th scope="col" style={st.columnHead("33%")}>
                          Month-end cash
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.rows ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.m}
                          </th>
                          <td className={css.num} style={st.cell}>
                            {r?.n}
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
                    <div style={st.strong14}>Month-end figures, {v.rnI}, USD</div>
                    <ul style={st.plainList}>
                      {(v.rows ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.m}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Net cash flow</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.n}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Month-end cash</dt>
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
                <div style={st.row}>
                  <button type="button" onClick={v.exC} id="xc1533" style={st.button}>
                    How is closing cash calculated?
                  </button>
                  <button type="button" onClick={v.exK} id="xk1533" style={st.button}>
                    How is this checked?
                  </button>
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
                    Your draft: revenue growth, % a month
                    <input
                      type="text"
                      inputMode="decimal"
                      id="gr1533"
                      value={v.gr}
                      onChange={v.setGr}
                      aria-invalid={v.inv?.grE}
                      aria-describedby="e-gr1533"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Compare with
                    <select value={v.cmpv} onChange={v.setCmp} id="cm1533" style={st.input}>
                      <option value="2291">RUN-2291, Baseline</option>
                      <option value="up">DEMO-UPSIDE-08</option>
                      <option value="none">Nothing</option>
                    </select>
                  </label>
                </div>
                {v.grE ? (
                  <p role="alert" id="e-gr1533" style={st.fieldError}>
                    {v.grE}
                  </p>
                ) : null}
                {v.drO ? <p style={st.smallMuted}>{v.drT}</p> : null}
              </section>
              {v.clM ? (
                <p id="cl1533" tabIndex={-1} role="status" style={st.callout}>
                  {v.clM}
                </p>
              ) : null}
            </div>
            {v.gO ? (
              <section
                role="region"
                aria-label="Model guide"
                id="g1533"
                tabIndex={-1}
                onKeyDown={v.gKey}
                style={{
                  border: "1px solid var(--ln)",
                  background: "var(--s1)",
                  borderRadius: "10px",
                  padding: "14px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  minWidth: "0",
                  borderColor: "var(--prit)",
                }}
              >
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>{v.gT}</h3>
                  <button type="button" onClick={v.gC} style={st.button}>
                    {v.gB}
                  </button>
                </div>
                {v.gNo ? (
                  <>
                    <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                      No published method for MDL-0007 v1.2 is linked to this run. No newer guide was opened in its place.
                    </p>
                    <dl style={st.factList}>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>v1.3</dt>
                        <dd className={css.num} style={st.factValue}>
                          How the runway calculation works, reviewed 3 Dec 2026
                        </dd>
                      </div>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>v1.2</dt>
                        <dd className={css.num} style={st.factValue}>
                          No guide on record
                        </dd>
                      </div>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>Your result</dt>
                        <dd className={css.num} style={st.factValue}>
                          Still readable; only the instructions are missing
                        </dd>
                      </div>
                    </dl>
                  </>
                ) : null}
                {v.gYes ? (
                  <>
                    <p style={st.small}>How the runway calculation works · MDL-0007 v1.3 · {v.gA}</p>
                    <div role="group" aria-label="Guide section" style={st.wrap8}>
                      {(v.secs ?? []).map((o: Values, i0: number) => (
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
                    <h4 id="gs1533" tabIndex={-1} style={st.h15}>
                      {v.sT}
                    </h4>
                    <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.6" }}>{v.sP}</p>
                    <dl style={st.factList}>
                      {(v.sD ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {v.sIn ? (
                      <>
                        <label style={st.fieldLabel}>
                          Trace an input
                          <select value={v.inp} onChange={v.setInp} id="in1533" style={st.input}>
                            <option value="A-01">A-01 Opening cash</option>
                            <option value="A-02">A-02 Revenue, first month</option>
                            <option value="A-03">A-03 Revenue growth</option>
                            <option value="A-04">A-04 Gross margin</option>
                            <option value="A-05">A-05 Operating expenses, first month</option>
                            <option value="A-06">A-06 Opex growth</option>
                          </select>
                        </label>
                        <dl style={st.factList}>
                          {(v.inD ?? []).map((d: Values, i0: number) => (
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
                    {v.sRun ? (
                      <div style={st.box}>
                        <h4 style={st.h14}>Try the rule</h4>
                        <label style={st.fieldLabel}>
                          Month-end cash
                          <select value={v.tz} onChange={v.setTz} id="tz1533" style={st.input}>
                            <option value="0">USD 0</option>
                            <option value="-1">USD −1</option>
                            <option value="rec">−170,400 in Jan 2027, positive again in Dec 2027</option>
                          </select>
                        </label>
                        <p role="status" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                          {v.tzT}
                        </p>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </section>
            ) : null}
          </div>
          {v.v5 ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>A default changed after your run</h3>
              </div>
              <p id="v51533" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                Your result has not changed.
              </p>
              <p style={st.text}>
                ASM-0007 v5 (demo) raises A-06, Opex growth, from 1% to 1.5% a month. Your result used v4 and has not changed.
              </p>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Your result beside the newer default</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("30%")} />
                      <th scope="col" style={st.columnHead("35%")}>
                        Your result, v4
                      </th>
                      <th scope="col" style={st.columnHead("35%")}>
                        Example on v5
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Opex growth
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        1% a month
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        1.5% a month
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        First below zero
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        Aug 2028
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        Jun 2028 (−20,715 USD)
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Runway
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        19 months
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        17 months
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Dec 2028 cash
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        −1,446,713 USD
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        −2,110,735 USD
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : null}
              {v.narrow ? (
                <div style={st.stack8}>
                  <div style={st.strong14}>Your result beside the newer default</div>
                  <ul style={st.plainList}>
                    <li style={st.item}>
                      <div style={st.strong}>Opex growth</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Your result, v4</dt>
                          <dd className={css.num} style={st.pairValue}>
                            1% a month
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Example on v5</dt>
                          <dd className={css.num} style={st.pairValue}>
                            1.5% a month
                          </dd>
                        </div>
                      </dl>
                    </li>
                    <li style={st.item}>
                      <div style={st.strong}>First below zero</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Your result, v4</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Aug 2028
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Example on v5</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Jun 2028 (−20,715 USD)
                          </dd>
                        </div>
                      </dl>
                    </li>
                    <li style={st.item}>
                      <div style={st.strong}>Runway</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Your result, v4</dt>
                          <dd className={css.num} style={st.pairValue}>
                            19 months
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Example on v5</dt>
                          <dd className={css.num} style={st.pairValue}>
                            17 months
                          </dd>
                        </div>
                      </dl>
                    </li>
                    <li style={st.item}>
                      <div style={st.strong}>Dec 2028 cash</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Your result, v4</dt>
                          <dd className={css.num} style={st.pairValue}>
                            −1,446,713 USD
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Example on v5</dt>
                          <dd className={css.num} style={st.pairValue}>
                            −2,110,735 USD
                          </dd>
                        </div>
                      </dl>
                    </li>
                  </ul>
                </div>
              ) : null}
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Guide history</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("40%")}>
                        Guide
                      </th>
                      <th scope="col" style={st.columnHead("25%")}>
                        Opex growth
                      </th>
                      <th scope="col" style={st.columnHead("35%")}>
                        For this result
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        For ASM-0007 v4
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        1% a month
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        Matches; opens as read-only
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        For ASM-0007 v5 (demo), current
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        1.5% a month
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        Does not match this result
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : null}
              {v.narrow ? (
                <div style={st.stack8}>
                  <div style={st.strong14}>Guide history</div>
                  <ul style={st.plainList}>
                    <li style={st.item}>
                      <div style={st.strong}>For ASM-0007 v4</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Opex growth</dt>
                          <dd className={css.num} style={st.pairValue}>
                            1% a month
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>For this result</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Matches; opens as read-only
                          </dd>
                        </div>
                      </dl>
                    </li>
                    <li style={st.item}>
                      <div style={st.strong}>For ASM-0007 v5 (demo), current</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Opex growth</dt>
                          <dd className={css.num} style={st.pairValue}>
                            1.5% a month
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>For this result</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Does not match this result
                          </dd>
                        </div>
                      </dl>
                    </li>
                  </ul>
                </div>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.exM} id="xm1533" style={st.button}>
                  Open the matching guide
                </button>
                <button type="button" onClick={v.exN} id="xn1533" style={st.button}>
                  Open the current guide (does not match this result)
                </button>
              </div>
            </section>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>The same guide layout for three kinds of record</h3>
            </div>
            <div role="group" aria-label="Record" style={st.wrap8}>
              {(v.recs ?? []).map((o: Values, i0: number) => (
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
              {(v.recD ?? []).map((d: Values, i0: number) => (
                <div key={i0} style={st.factRow}>
                  <dt style={st.factLabel}>{d?.k}</dt>
                  <dd className={css.num} style={st.factValue}>
                    {d?.v}
                  </dd>
                </div>
              ))}
            </dl>
            <div style={st.row}>
              {v.recRun ? (
                <Link
                  href="/issue-designs/82"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    minHeight: "44px",
                    padding: "0 16px",
                    borderRadius: "8px",
                    fontSize: "14px",
                    fontWeight: "600",
                    textDecoration: "none",
                    background: "var(--prit)",
                    color: "var(--bg)",
                  }}
                >
                  Try the calculator
                </Link>
              ) : null}
              {v.recNo ? <p style={st.text}>{v.recW}</p> : null}
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>All 92 catalogue models</h3>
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
                Find a model
                <input type="text" id="cq1533" value={v.cq} onChange={v.setCq} style={st.input} />
              </label>
              <label style={st.fieldLabel}>
                Show
                <select value={v.cf} onChange={v.setCf} id="cf1533" style={st.input}>
                  <option value="all">All 92</option>
                  <option value="api">Has a routed version (10)</option>
                  <option value="no">No routed version (82)</option>
                </select>
              </label>
            </div>
            <p id="cn1533" tabIndex={-1} role="status" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
              {v.cN}
            </p>
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>Catalogue links</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("21%")}>
                      Model
                    </th>
                    <th scope="col" style={st.columnHead("18%")}>
                      Public name in links
                    </th>
                    <th scope="col" style={st.columnHead("14%")}>
                      Routed version
                    </th>
                    <th scope="col" style={st.columnHead("10%")}>
                      Guide
                    </th>
                    <th scope="col" style={st.columnHead("13%")}>
                      Owner
                    </th>
                    <th scope="col" style={st.columnHead("10%")}>
                      Review date
                    </th>
                    <th scope="col" style={st.columnHead("14%")}>
                      What you can do
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.cr ?? []).map((r: Values, i0: number) => (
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
                        {r?.e}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.f}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.g}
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
                <div style={st.strong14}>Catalogue links</div>
                <ul style={st.plainList}>
                  {(v.cr ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.a}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Public name in links</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.b}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Routed version</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.c}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Guide</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.e}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Owner</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.f}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Review date</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.g}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>What you can do</dt>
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
            {v.m38 ? (
              <div style={st.box}>
                <p style={st.text}>
                  GF-M38 has no guide of its own. The MDL-0007 guide is not used in its place, because the two treat a balance of zero
                  differently.
                </p>
              </div>
            ) : null}
            <div style={st.row}>
              {v.cMore ? (
                <button type="button" onClick={v.more} style={st.button}>
                  Show 8 more
                </button>
              ) : null}
            </div>
            <p style={st.smallMuted}>
              A routed version is not the same as public access. GF-M38’s public address opens the MDL-0007 calculator, but that link is not
              confirmed: GF-M38 counts a balance of exactly zero as the crossing, and MDL-0007 does not.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Can people find the right help?</h3>
            </div>
            <label style={st.fieldLabel}>
              Question
              <select value={v.jq} onChange={v.setJq} id="jq1533" style={st.input}>
                <option value="0">Find: when does cash run out?</option>
                <option value="1">Find: which model made this?</option>
                <option value="2">Enter: is 3 the same as 3%?</option>
                <option value="3">Enter: which opening date?</option>
                <option value="4">Interpret: does zero end runway?</option>
                <option value="5">Interpret: what does 24+ mean?</option>
                <option value="6">Compare: why do two runs differ?</option>
                <option value="7">Compare: can horizons differ?</option>
                <option value="8">Export: what does the file hold?</option>
                <option value="9">Recover: my run is gone</option>
                <option value="10">Old link: /learn?doc=runway#learning-reference-heading</option>
                <option value="11">Old link: /learn?doc=runway-old</option>
                <option value="12">Link to a project I cannot open</option>
              </select>
            </label>
            <div style={st.row}>
              <button type="button" onClick={v.jGo} style={st.button}>
                Try this question
              </button>
            </div>
            {v.jMsg ? (
              <p id="jm1533" tabIndex={-1} role="status" style={st.callout}>
                {v.jMsg}
              </p>
            ) : null}
            {v.jMsg ? (
              <div style={st.row}>
                <button type="button" onClick={v.jF} style={st.button}>
                  Mark: right guide found
                </button>
                <button type="button" onClick={v.jT} style={st.button}>
                  Mark: task completed
                </button>
              </div>
            ) : null}
            <dl style={st.factList}>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Right guide found</dt>
                <dd className={css.num} style={st.factValue}>
                  {v.jFs}
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Task completed</dt>
                <dd className={css.num} style={st.factValue}>
                  {v.jTs}
                </dd>
              </div>
            </dl>
            <p style={st.tinyMutedText}>Links and usage notes hold the run, figure and section only. They never hold what you typed.</p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>When something in the product changes</h3>
            </div>
            <div role="group" aria-label="What changed?" style={st.wrap8}>
              {(v.chs ?? []).map((o: Values, i0: number) => (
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
            {v.chO ? (
              <>
                <p id="ch1533" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                  {v.chT}
                </p>
                <dl style={st.factList}>
                  {(v.chD ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.c1p} onClick={v.c1f} style={st.choice}>
                    Worked example rerun: {v.c1}
                  </button>
                  <button type="button" aria-pressed={v.c2p} onClick={v.c2f} style={st.choice}>
                    Refusal path rerun: {v.c2}
                  </button>
                </div>
                <p role="status" style={{ margin: "0", fontSize: "14px", fontWeight: "600" }}>
                  {v.chS}
                </p>
              </>
            ) : null}
            <div style={st.row}>
              <button type="button" aria-disabled="true" aria-describedby="pb1533" style={st.buttonHeld}>
                ⊘ Release the guide change
              </button>
            </div>
            <p id="pb1533" style={st.tinyMuted}>
              Unavailable here. A named reviewer must rerun both checks; no reviewer is named yet.
            </p>
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" aria-pressed={v.v5P} onClick={v.v5F} style={st.choice}>
                Newer default in place: {v.v5T}
              </button>
              <button type="button" aria-pressed={v.v2P} onClick={v.v2F} style={st.choice}>
                Open a v1.2 result: {v.v2T}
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
            <h3 style={st.h18}>Guide open beside your result</h3>
          </div>
          <p style={st.lead}>{v.nxT}</p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Show the guide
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
            <h3 style={st.h18}>No guide for this model yet</h3>
          </div>
          <p style={st.lead}>
            GF-M38 has no guide of its own. The MDL-0007 guide is not used in its place, because the two treat a balance of zero
            differently.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              Show GF-M38 in the catalogue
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
            <h3 style={st.h18}>Loading guide revision</h3>
          </div>
          <p style={st.lead}>Finding the guide revision that matches RUN-2292 and ASM-0007 v4.</p>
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
            <h3 style={st.h18}>This project is not among this session’s current grants</h3>
          </div>
          <p style={st.lead}>
            No project name is shown, and the link does not confirm that one exists. You can review your workspace access.
          </p>
          <div>
            <button type="button" onClick={v.back?.res} style={st.buttonPrimaryBase}>
              Back to a project you can open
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
            <h3 style={st.h18}>A default changed after your run</h3>
          </div>
          <p style={st.lead}>
            Your result used ASM-0007 v4. The newer v5 (demo) changes operating expense growth. The guide for v4 opens as read-only.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See what changed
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
            <h3 style={st.h18}>Reference not found</h3>
          </div>
          <p style={st.lead}>“runway-old” is not a reference here. The default runway reference is shown and labelled as the default.</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Show the default reference
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1533() {
  return <IssueScreen issue={1533} screen={Screen} context={Context} view={View} />;
}
