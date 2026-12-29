"use client";
// #1518 Tenant exit and model retirement checklist
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1518.mjs";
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
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label="Package" value={v.k1} note={v.k1s} />
          <Kpi label="Steps done" value={v.k2} note={v.k2s} />
          <Kpi label="Exceptions" value={v.k3} note={v.k3s} />
          <Kpi label="Export deadline" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.no ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>No access to this checklist</h3>
                <span style={st.pill}>Access rule: proposed</span>
              </div>
              <p id="dn1518" tabIndex={-1} role="status" style={st.answer}>
                You cannot open this checklist. Only A. Okafor and M. Haddad can.
              </p>
              <p style={st.text}>To continue the review of this design, choose another person under Demo conditions.</p>
            </section>
          ) : null}
          {v.emp ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Has an exit rehearsal been started?</h3>
                <span style={st.pill}>Empty example</span>
              </div>
              <p id="em1518" tabIndex={-1} role="status" style={st.answerLarge}>
                No exit rehearsal has been started in this organisation.
              </p>
              <p style={st.text}>
                There is no cutoff, no package and no plan. Starting a real one is not possible: GeFi cannot stop new jobs for one
                organisation yet.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.emGo} style={st.buttonPrimary}>
                  Load the rehearsal example
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is the exit rehearsal ready to be confirmed?</h3>
                  <span style={st.pill}>Simulated here, not in the product</span>
                </div>
                <p id="hd1518" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.mA ? (
                  <p id="mgA1518" tabIndex={-1} role="status" style={st.callout}>
                    {v.mA}
                  </p>
                ) : null}
                <div style={st.columns}>
                  <div style={st.boxStrong}>
                    <p
                      id="nx1518"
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
                      {v.nT}
                    </p>
                    <p style={st.small}>{v.nP}</p>
                    {v.nBm ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.nxGo} style={st.buttonPrimary}>
                          {v.nB}
                        </button>
                      </div>
                    ) : null}
                    {v.nSw ? (
                      <>
                        <p style={st.small}>{v.nSt}</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.nSg} style={st.buttonPrimary}>
                            {v.nSb}
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.nPl ? (
                      <>
                        <label style={st.fieldLabel}>
                          Type PKX-0003
                          <input
                            type="text"
                            id="ph1518"
                            value={v.ph}
                            onChange={v.setPh}
                            aria-invalid={v.inv?.err?.ph}
                            aria-describedby="e-ph1518"
                            style={st.input}
                          />
                        </label>
                        {v.err?.ph ? (
                          <p role="alert" id="e-ph1518" style={st.fieldError}>
                            {v.err?.ph}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.doPlan} style={st.buttonPrimary}>
                            Record the plan (simulated)
                          </button>
                        </div>
                      </>
                    ) : null}
                  </div>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>Five separate states</h4>
                    <dl style={{ margin: "0", display: "flex", flexDirection: "column", gap: "8px", fontSize: "13px", lineHeight: "1.45" }}>
                      {(v.five ?? []).map((x: Values, i0: number) => (
                        <div
                          key={i0}
                          style={{ borderLeft: `3px solid ${x?.c}`, paddingLeft: "10px", display: "flex", flexWrap: "wrap", gap: "0 10px" }}
                        >
                          <dt style={{ fontWeight: "600", flex: "0 0 100px" }}>{x?.a}</dt>
                          <dd className={css.num} style={{ margin: "0", flex: "1 1 170px", minWidth: "0", color: "var(--mu)" }}>
                            {x?.b}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Checklist: eight steps and their evidence</caption>
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          style={{
                            width: "33%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          Step
                        </th>
                        <th
                          scope="col"
                          style={{
                            width: "10%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          State
                        </th>
                        <th
                          scope="col"
                          style={{
                            width: "57%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          Evidence
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.steps ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th
                            scope="row"
                            style={{
                              textAlign: "left",
                              verticalAlign: "top",
                              padding: "6px 8px",
                              fontWeight: "600",
                              borderBottom: "1px solid var(--ln)",
                            }}
                          >
                            {r?.a}
                          </th>
                          <td
                            className={css.num}
                            style={{
                              verticalAlign: "top",
                              padding: "6px 8px",
                              borderBottom: "1px solid var(--ln)",
                              textAlign: "left",
                              overflowWrap: "anywhere",
                            }}
                          >
                            <span style={{ fontWeight: "600", color: r?.c }}>{r?.b}</span>
                          </td>
                          <td
                            className={css.num}
                            style={{
                              verticalAlign: "top",
                              padding: "6px 8px",
                              borderBottom: "1px solid var(--ln)",
                              textAlign: "left",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {r?.d}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Checklist: eight steps and their evidence</div>
                    <ul style={st.plainList}>
                      {(v.steps ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>State</dt>
                              <dd className={css.num} style={st.factValue}>
                                <span style={{ fontWeight: "600", color: r?.c }}>{r?.b}</span>
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Evidence</dt>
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
                <div style={st.row}>
                  <button type="button" aria-pressed={v.jbP} onClick={v.jbF} style={st.choice}>
                    {v.jbT}
                  </button>
                  <button type="button" aria-pressed={v.ivP} onClick={v.ivF} style={st.choice}>
                    {v.ivT}
                  </button>
                  <button type="button" aria-pressed={v.hiP} onClick={v.hiF} style={st.choice}>
                    {v.hiT}
                  </button>
                </div>
                {v.jbO ? <p style={st.smallMuted}>{v.wkP}</p> : null}
                {v.jbO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Jobs on 15 Dec 2026, UTC</caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                width: "34%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Job
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "28%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Asked
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "38%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Outcome
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.jobs ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                {r?.a}
                              </th>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.b}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.c}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Jobs on 15 Dec 2026, UTC</div>
                        <ul style={st.plainList}>
                          {(v.jobs ?? []).map((r: Values, i0: number) => (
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
                                  <dt style={st.factLabel}>Outcome</dt>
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
                {v.ivO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.invC}</caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                width: "34%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Kind
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "14%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Count
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "52%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Which
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.invL ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                {r?.a}
                              </th>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.b}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.c}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>{v.invC}</div>
                        <ul style={st.plainList}>
                          {(v.invL ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Count</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Which</dt>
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
                {v.hiO ? (
                  <>
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(v.hisL ?? []).map((x: Values, i0: number) => (
                        <li key={i0} className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                    <p style={st.tinyMutedText}>Demo record. The backup and the export steps are not entries of this history.</p>
                  </>
                ) : null}
                {v.planO ? (
                  <>
                    <h4 style={st.h14}>Recorded plans, kept</h4>
                    <ul style={st.plainListTight}>
                      {(v.planL ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.disclosure}>
                          <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                            <span style={st.disclosureText}>
                              <span style={st.stackMin}>
                                <span style={st.strong14}>{r?.t}</span>
                              </span>
                              <span style={{ fontSize: "13px", fontWeight: "600", color: r?.col }}>{r?.st}</span>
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
                              style={{ flex: "none", transform: `rotate(${r?.rot})` }}
                            >
                              <path d="M4 7l5 5 5-5" />
                            </svg>
                          </button>
                          {r?.open ? (
                            <div style={st.disclosureBody}>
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
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What is in the package PKX-0003, and what stays out?</h3>
                  <span style={st.pill}>Proposed code, simulated here</span>
                </div>
                <p id="pk1518" tabIndex={-1} role="status" style={st.answer}>
                  {v.pkT}
                </p>
                <p style={st.smallMuted}>{v.pkP}</p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack8min}>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Part by part</caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                width: "42%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Part
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "28%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              State
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "30%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Written
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.parts ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                {r?.a}
                              </th>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                <span style={{ fontWeight: "600", color: r?.c }}>{r?.b}</span>
                                <span
                                  aria-hidden="true"
                                  style={{
                                    display: "block",
                                    height: "6px",
                                    marginTop: "4px",
                                    borderRadius: "3px",
                                    background: "var(--ln)",
                                    overflow: "hidden",
                                  }}
                                >
                                  <span style={{ display: "block", height: "6px", width: r?.w, background: r?.c }} />
                                </span>
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.d}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Part by part</div>
                        <ul style={st.plainList}>
                          {(v.parts ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>State</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.c }}>{r?.b}</span>
                                    <span
                                      aria-hidden="true"
                                      style={{
                                        display: "block",
                                        height: "6px",
                                        marginTop: "4px",
                                        borderRadius: "3px",
                                        background: "var(--ln)",
                                        overflow: "hidden",
                                      }}
                                    >
                                      <span style={{ display: "block", height: "6px", width: r?.w, background: r?.c }} />
                                    </span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Written</dt>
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
                    <p style={st.smallMuted}>{v.fldT}</p>
                  </div>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>{v.hbC}</caption>
                      <thead>
                        <tr>
                          <th
                            scope="col"
                            style={{
                              width: "28%",
                              textAlign: "left",
                              padding: "6px 8px",
                              fontSize: "12px",
                              fontWeight: "600",
                              color: "var(--mu)",
                              background: "var(--s2)",
                              borderBottom: "1px solid var(--ln)",
                            }}
                          >
                            Held back
                          </th>
                          <th
                            scope="col"
                            style={{
                              width: "72%",
                              textAlign: "left",
                              padding: "6px 8px",
                              fontSize: "12px",
                              fontWeight: "600",
                              color: "var(--mu)",
                              background: "var(--s2)",
                              borderBottom: "1px solid var(--ln)",
                            }}
                          >
                            Why, and the other way to check it
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.heldL ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th
                              scope="row"
                              style={{
                                textAlign: "left",
                                verticalAlign: "top",
                                padding: "6px 8px",
                                fontWeight: "600",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              {r?.a}
                            </th>
                            <td
                              className={css.num}
                              style={{
                                verticalAlign: "top",
                                padding: "6px 8px",
                                borderBottom: "1px solid var(--ln)",
                                textAlign: "left",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {r?.b} {r?.c}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>{v.hbC}</div>
                      <ul style={st.plainList}>
                        {(v.heldL ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Why, and the other way to check it</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b} {r?.c}
                                </dd>
                              </div>
                            </dl>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
                <div style={st.boxStrong}>
                  <p id="ck1518" tabIndex={-1} role="status" style={st.textStrong}>
                    Can someone outside GeFi check it? {v.ckT}
                  </p>
                  <p style={st.smallMuted}>{v.ckP}</p>
                  {v.rbO ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>What the reader rebuilt</caption>
                          <thead>
                            <tr>
                              <th
                                scope="col"
                                style={{
                                  width: "24%",
                                  textAlign: "left",
                                  padding: "6px 8px",
                                  fontSize: "12px",
                                  fontWeight: "600",
                                  color: "var(--mu)",
                                  background: "var(--s2)",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                Run
                              </th>
                              <th
                                scope="col"
                                style={{
                                  width: "24%",
                                  textAlign: "left",
                                  padding: "6px 8px",
                                  fontSize: "12px",
                                  fontWeight: "600",
                                  color: "var(--mu)",
                                  background: "var(--s2)",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                Outside GeFi
                              </th>
                              <th
                                scope="col"
                                style={{
                                  width: "52%",
                                  textAlign: "left",
                                  padding: "6px 8px",
                                  fontSize: "12px",
                                  fontWeight: "600",
                                  color: "var(--mu)",
                                  background: "var(--s2)",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                Result
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.rb ?? []).map((r: Values, i0: number) => (
                              <tr key={i0}>
                                <th
                                  scope="row"
                                  style={{
                                    textAlign: "left",
                                    verticalAlign: "top",
                                    padding: "6px 8px",
                                    fontWeight: "600",
                                    borderBottom: "1px solid var(--ln)",
                                  }}
                                >
                                  {r?.a}
                                </th>
                                <td
                                  className={css.num}
                                  style={{
                                    verticalAlign: "top",
                                    padding: "6px 8px",
                                    borderBottom: "1px solid var(--ln)",
                                    textAlign: "left",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {r?.b}
                                </td>
                                <td
                                  className={css.num}
                                  style={{
                                    verticalAlign: "top",
                                    padding: "6px 8px",
                                    borderBottom: "1px solid var(--ln)",
                                    textAlign: "left",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {r?.c}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      {v.narrow ? (
                        <div style={st.stack8}>
                          <div style={st.strong14}>What the reader rebuilt</div>
                          <ul style={st.plainList}>
                            {(v.rb ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Outside GeFi</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Result</dt>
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
                  {v.mC ? (
                    <p id="mgC1518" tabIndex={-1} role="status" style={st.callout}>
                      {v.mC}
                    </p>
                  ) : null}
                  {v.cpO ? (
                    <>
                      <div style={st.row}>
                        <button type="button" onClick={v.doWo} style={st.button}>
                          Try it without the separate fingerprint (simulated)
                        </button>
                      </div>
                      <label style={st.fieldLabel}>
                        Test a changed copy
                        <select value={v.tst} onChange={v.setTst} id="ts1518" style={st.input}>
                          <option value="no">No test</option>
                          <option value="cent">One cent changed in a result</option>
                          <option value="entry">One history entry removed</option>
                          <option value="result">A result replaced, with its fingerprints</option>
                          <option value="all">Inputs, result and every fingerprint replaced</option>
                        </select>
                      </label>
                    </>
                  ) : null}
                  {v.tsT ? (
                    <p
                      id="tt1518"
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
                      {v.tsT}
                    </p>
                  ) : null}
                </div>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.pv_P} onClick={v.pv_F} style={st.choice}>
                    {v.pv_T}
                  </button>
                  <button type="button" aria-pressed={v.gdP} onClick={v.gdF} style={st.choice}>
                    {v.gdT}
                  </button>
                  {v.raO ? (
                    <button type="button" onClick={v.doRead} style={st.button}>
                      Read the records again and start a new version (simulated)
                    </button>
                  ) : null}
                </div>
                {v.raW ? (
                  <p style={st.tinyMutedText}>A new version starts from nothing. The check and a recorded plan do not carry over.</p>
                ) : null}
                {v.gdO ? (
                  <>
                    <h4 style={st.h14}>Part 4, instructions for the reader</h4>
                    <ul style={st.plainList}>
                      {(v.gdL ?? []).map((x: Values, i0: number) => (
                        <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5" }}>
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                    <h4 style={st.h14}>Part 1, fields of the originals</h4>
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(v.flL ?? []).map((x: Values, i0: number) => (
                        <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5" }}>
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
                {v.pv_O ? (
                  <dl style={st.factList}>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Recipient</dt>
                      <dd className={css.num} style={st.factValue}>
                        A. Okafor, for the organisation. Nobody else
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Purpose</dt>
                      <dd className={css.num} style={st.factValue}>
                        Moving away, and checking results without GeFi
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Fields</dt>
                      <dd className={css.num} style={st.factValue}>
                        The five parts above. No contact or sign-in details
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Place of storage</dt>
                      <dd className={css.num} style={st.factValue}>
                        Not decided (#1520)
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Kept until</dt>
                      <dd className={css.num} style={st.factValue}>
                        Not decided (#1253). Proposed: 14 Jan 2027
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Taking it back</dt>
                      <dd className={css.num} style={st.factValue}>
                        Impossible once it has been downloaded
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Receipt</dt>
                      <dd className={css.num} style={st.factValue}>
                        None. The report of the outside check is a check, not a receipt
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Availability</dt>
                      <dd className={css.num} style={st.factValue}>
                        Simulated here. No download exists
                      </dd>
                    </div>
                  </dl>
                ) : null}
                {v.oldO ? (
                  <>
                    <h4 style={st.h14}>Earlier versions, kept to read</h4>
                    <ul style={st.plainListTight}>
                      {(v.oldL ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.disclosure}>
                          <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                            <span style={st.disclosureText}>
                              <span style={st.stackMin}>
                                <span style={st.strong14}>{r?.t}</span>
                              </span>
                              <span style={{ fontSize: "13px", fontWeight: "600", color: r?.col }}>{r?.st}</span>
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
                              style={{ flex: "none", transform: `rotate(${r?.rot})` }}
                            >
                              <path d="M4 7l5 5 5-5" />
                            </svg>
                          </button>
                          {r?.open ? (
                            <div style={st.disclosureBody}>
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
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which exceptions remain, who owns them and until when?</h3>
                  <span style={st.pill}>Simulated here, not in the product</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px" }}>
                  <div style={{ flex: "1 1 260px", minWidth: "0" }}>
                    <p id="xh1518" tabIndex={-1} role="status" style={st.answer}>
                      {v.xhT}
                    </p>
                  </div>
                  {v.edB ? (
                    <button type="button" aria-pressed={v.edP} onClick={v.edF} style={st.choice}>
                      {v.edT}
                    </button>
                  ) : null}
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption
                      style={{
                        position: "absolute",
                        width: "1px",
                        height: "1px",
                        overflow: "hidden",
                        clipPath: "inset(50%)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Exceptions of the rehearsal
                    </caption>
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          style={{
                            width: "12%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          Exception
                        </th>
                        <th
                          scope="col"
                          style={{
                            width: "44%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          What stays
                        </th>
                        <th
                          scope="col"
                          style={{
                            width: "18%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          Owner
                        </th>
                        <th
                          scope="col"
                          style={{
                            width: "26%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          Date
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.excL ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th
                            scope="row"
                            style={{
                              textAlign: "left",
                              verticalAlign: "top",
                              padding: "6px 8px",
                              fontWeight: "600",
                              borderBottom: "1px solid var(--ln)",
                            }}
                          >
                            {r?.a}
                          </th>
                          <td
                            className={css.num}
                            style={{
                              verticalAlign: "top",
                              padding: "6px 8px",
                              borderBottom: "1px solid var(--ln)",
                              textAlign: "left",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {r?.b}
                          </td>
                          <td
                            className={css.num}
                            style={{
                              verticalAlign: "top",
                              padding: "6px 8px",
                              borderBottom: "1px solid var(--ln)",
                              textAlign: "left",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {r?.c}
                          </td>
                          <td
                            className={css.num}
                            style={{
                              verticalAlign: "top",
                              padding: "6px 8px",
                              borderBottom: "1px solid var(--ln)",
                              textAlign: "left",
                              overflowWrap: "anywhere",
                            }}
                          >
                            <span style={{ fontWeight: "600", color: r?.e }}>{r?.d}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Exceptions of the rehearsal</div>
                    <ul style={st.plainList}>
                      {(v.excL ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What stays</dt>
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
                              <dt style={st.factLabel}>Date</dt>
                              <dd className={css.num} style={st.factValue}>
                                <span style={{ fontWeight: "600", color: r?.e }}>{r?.d}</span>
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {v.mX ? (
                  <p id="mgX1518" tabIndex={-1} role="status" style={st.callout}>
                    {v.mX}
                  </p>
                ) : null}
                {v.edO ? (
                  <>
                    <div role="group" aria-label="Exception whose date you set" style={st.wrap8}>
                      {(v.pxs ?? []).map((o: Values, i0: number) => (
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
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end" }}>
                      <label
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          fontSize: "13px",
                          fontWeight: "600",
                          flex: "0 1 320px",
                          minWidth: "0",
                        }}
                      >
                        <span>
                          {v.cxT} <span style={st.lightMuted}>{v.dtW}</span>
                        </span>
                        <input
                          type="date"
                          id="dt1518"
                          value={v.dt}
                          onChange={v.setDt}
                          aria-invalid={v.inv?.err?.dt}
                          aria-describedby="e-dt1518"
                          style={st.input}
                        />
                      </label>
                      {v.dtM ? (
                        <button type="button" onClick={v.doDate} style={st.buttonPrimary}>
                          {v.svT}
                        </button>
                      ) : null}
                      {v.dtL ? (
                        <button type="button" onClick={v.doDate} style={st.button}>
                          {v.svT}
                        </button>
                      ) : null}
                      {v.sug ? (
                        <button type="button" onClick={v.sugF} style={st.button}>
                          Use 29 Jan 2027
                        </button>
                      ) : null}
                    </div>
                    {v.err?.dt ? (
                      <p role="alert" id="e-dt1518" style={st.fieldError}>
                        {v.err?.dt}
                      </p>
                    ) : null}
                    <p style={st.tinyMutedText}>A new date ends M. Haddad’s review and a recorded plan.</p>
                  </>
                ) : null}
                {v.nEd ? (
                  <>
                    <p style={st.small}>{v.rvP}</p>
                    {v.rvM ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.doRev} style={st.buttonPrimary}>
                          {v.rvT}
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Whose access has ended, and whose was only asked to end?</h3>
                  <span style={st.pill}>Preview only, nothing happens</span>
                </div>
                <p
                  id="ac1518"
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
                  {v.acT}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px" }}>
                  <div style={{ flex: "1 1 260px", minWidth: "0" }}>
                    <p style={st.smallMuted}>{v.acE}</p>
                  </div>
                  <button type="button" aria-pressed={v.alP} onClick={v.alF} style={st.choice}>
                    {v.alT}
                  </button>
                </div>
                <dl
                  style={{
                    margin: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                    gap: "8px",
                  }}
                >
                  {(v.acP ?? []).map((x: Values, i0: number) => (
                    <div key={i0} style={{ borderLeft: "3px solid var(--control-border)", padding: "0 10px" }}>
                      <dt style={st.tinyNote}>{x?.a}</dt>
                      <dd className={css.num} style={{ margin: "0", fontSize: "13px", lineHeight: "1.45", overflowWrap: "anywhere" }}>
                        <strong style={{ fontSize: "16px" }}>{x?.b}</strong> {x?.c}
                      </dd>
                    </div>
                  ))}
                </dl>
                {v.alO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Access in the rehearsal organisation</caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                width: "24%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Who or what
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "38%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Access
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "38%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              In this preview
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.accL ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                {r?.a}
                              </th>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.b}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.c}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Access in the rehearsal organisation</div>
                        <ul style={st.plainList}>
                          {(v.accL ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Access</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>In this preview</dt>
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
                  <h3 style={st.h15}>What would be deleted, held or kept, and why?</h3>
                  <span style={st.pill}>Preview only, nothing happens</span>
                </div>
                <p
                  id="de1518"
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
                  {v.dlT}
                </p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption
                      style={{
                        position: "absolute",
                        width: "1px",
                        height: "1px",
                        overflow: "hidden",
                        clipPath: "inset(50%)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {v.dlC}
                    </caption>
                    <thead>
                      <tr>
                        <th
                          scope="col"
                          style={{
                            width: "18%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          Outcome
                        </th>
                        <th
                          scope="col"
                          style={{
                            width: "40%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          Records
                        </th>
                        <th
                          scope="col"
                          style={{
                            width: "42%",
                            textAlign: "left",
                            padding: "6px 8px",
                            fontSize: "12px",
                            fontWeight: "600",
                            color: "var(--mu)",
                            background: "var(--s2)",
                            borderBottom: "1px solid var(--ln)",
                          }}
                        >
                          Why
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.delL ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th
                            scope="row"
                            style={{
                              textAlign: "left",
                              verticalAlign: "top",
                              padding: "6px 8px",
                              fontWeight: "600",
                              borderBottom: "1px solid var(--ln)",
                            }}
                          >
                            {r?.a}
                          </th>
                          <td
                            className={css.num}
                            style={{
                              verticalAlign: "top",
                              padding: "6px 8px",
                              borderBottom: "1px solid var(--ln)",
                              textAlign: "left",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {r?.b}
                          </td>
                          <td
                            className={css.num}
                            style={{
                              verticalAlign: "top",
                              padding: "6px 8px",
                              borderBottom: "1px solid var(--ln)",
                              textAlign: "left",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {r?.c}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>{v.dlC}</div>
                    <ul style={st.plainList}>
                      {(v.delL ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Records</dt>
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
                <p style={st.smallMuted}>{v.dlP}</p>
                <p style={st.small}>{v.rsT0}</p>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.rsP} onClick={v.rsF} style={st.choice}>
                    {v.rsT}
                  </button>
                  <button type="button" aria-pressed={v.wiP} onClick={v.wiF} style={st.choice}>
                    {v.wiT}
                  </button>
                </div>
                {v.rsO ? (
                  <>
                    <h4 style={st.h14}>If the older backup BKP-0014 is restored</h4>
                    <p style={st.small}>{v.rsT1}</p>
                    <p style={st.small}>{v.rsT2}</p>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.rsC}</caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                width: "36%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Record
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "28%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              With the list
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "36%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Without it
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.resL ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                {r?.a}
                              </th>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.b}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.c}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>{v.rsC}</div>
                        <ul style={st.plainList}>
                          {(v.resL ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>With the list</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Without it</dt>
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
                  <h3 style={st.h15}>Can MDL-0061 version 1 be retired without changing older results?</h3>
                  <span style={st.pill}>Simulated here, not in the product</span>
                </div>
                <p id="mo1518" tabIndex={-1} role="status" style={st.answer}>
                  {v.moT}
                </p>
                <p style={st.smallMuted}>
                  “Short cash plan (demo)”. This is a separate path. An exit would delete version 2, so the two are rehearsed apart.
                </p>
                <dl style={st.factList}>
                  {(v.moD ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.cmpC}</caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                width: "20%",
                                textAlign: "left",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Month
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "20%",
                                textAlign: "right",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Version 1 receipts
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "20%",
                                textAlign: "right",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Version 1 closing
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "20%",
                                textAlign: "right",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Version 2 receipts
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "20%",
                                textAlign: "right",
                                padding: "6px 8px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Version 2 closing
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.cmpL ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                {r?.a}
                              </th>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "right",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.b}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "right",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.c}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "right",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.d}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "top",
                                  padding: "6px 8px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "right",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.e}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>{v.cmpC}</div>
                        <ul style={st.plainList}>
                          {(v.cmpL ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Version 1 receipts</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Version 1 closing</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Version 2 receipts</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Version 2 closing</dt>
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
                    <p style={st.tinyMutedText}>{v.oldT}</p>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <span
                      className={css.num}
                      style={{ fontSize: "14px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                    >
                      {v.cpT}
                    </span>
                    <p style={st.smallMuted}>{v.cpP}</p>
                    <div style={st.boxStrong}>
                      <p id="co1518" tabIndex={-1} role="status" style={st.textStrong}>
                        {v.coT}
                      </p>
                      <p style={st.small}>{v.coP}</p>
                      {v.mM ? (
                        <p id="mgM1518" tabIndex={-1} role="status" style={st.callout}>
                          {v.mM}
                        </p>
                      ) : null}
                      <div style={st.row}>
                        {v.coY ? (
                          <button type="button" onClick={v.doY} style={st.button}>
                            Agree (simulated)
                          </button>
                        ) : null}
                        {v.coN ? (
                          <button type="button" onClick={v.doN} style={st.button}>
                            Decline (simulated)
                          </button>
                        ) : null}
                      </div>
                      {v.coX ? <p style={st.smallMuted}>Only A. Okafor decides about moving to version 2.</p> : null}
                    </div>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What cannot be done here?</h3>
                  <span style={st.pill}>Unavailable today</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h11518" style={st.buttonHeld}>
                        ⊘ End access
                      </button>
                    </div>
                    <p id="h11518" style={st.tinyMuted}>
                      Not built for a whole organisation. On main, an owner or administrator can remove one member at a time
                      through the API (#2054). No page calls it.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h21518" style={st.buttonHeld}>
                        ⊘ Confirm exit and erase
                      </button>
                    </div>
                    <p id="h21518" style={st.tinyMuted}>
                      Not built. It needs deletion rules (#1253) and the security review (#1287).
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h31518" style={st.buttonHeld}>
                        ⊘ Release the hold
                      </button>
                    </div>
                    <p id="h31518" style={st.tinyMuted}>
                      HLD-02. Not built. One authorized person releases a hold, and a second authorized person confirms it. Neither can do
                      it alone. Who is authorized for a real organisation is not named yet.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h41518" style={st.buttonHeld}>
                        ⊘ Hand over the package
                      </button>
                    </div>
                    <p id="h41518" style={st.tinyMuted}>
                      To anyone outside. No download exists. Its place is not decided (#1520).
                    </p>
                  </div>
                </div>
                <p style={st.smallMuted}>
                  Also not possible: deleting a backup or an offline copy, or stopping new jobs of a real organisation. The owner of GeFi
                  decides later.
                </p>
              </section>
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1518" style={st.input}>
                  <option value="O">A. Okafor, owner and only administrator</option>
                  <option value="H">M. Haddad, reviewer</option>
                  <option value="L">R. Lindqvist, analyst</option>
                  <option value="T">T. Weber, independent validator</option>
                  <option value="P">J. Park, read-only</option>
                </select>
              </label>
              {v.ok ? (
                <>
                  <label style={st.fieldLabel}>
                    Terms of DS-092
                    <select value={v.tc} onChange={v.setTc} id="tc1518" style={st.input}>
                      <option value="no">As recorded: results may be passed on</option>
                      <option value="yes">Changed: the licensor also forbids results</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Ended access tried again
                    <select value={v.acc} onChange={v.setAcc} id="acc1518" style={st.input}>
                      <option value="none">Nothing asked, nothing tried</option>
                      <option value="link">What-if: the link still opens</option>
                      <option value="one">What-if: one connection not tried</option>
                      <option value="all">What-if: all refused</option>
                    </select>
                  </label>
                </>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.ok ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? <p style={st.smallMuted}>Nothing yet. Steps that change this demo are listed here.</p> : null}
                  <ul style={st.bulletList}>
                    {(v.log ?? []).map((l: Values, i0: number) => (
                      <li key={i0} className={css.num} style={st.anywhere}>
                        {l?.t}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {v.ok ? (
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
                          <strong>Counted records, what is held back, package files, outside reader</strong>
                          <br />
                          exit.json, tables, withheld, separate digest
                          <br />
                          <span style={st.muted}>
                            #1952 at 9b27d4191, checked on 24 Dec 2026. Not on main: it was merged into another branch, and open
                            pull request #2113 would bring it to main. No page calls it. Its reader rebuilt RUN-2381 and
                            RUN-2383 from a small folder made by hand for this board. Its database tests were not run again.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Would be deleted, held, markers, older backup</strong>
                          <br />
                          plan, hold, tombstone, restore
                          <br />
                          <span style={st.muted}>
                            Open pull request #1912 at 4711173c6, a draft, checked on 24 Dec 2026. Offline rules, they delete nothing. This
                            page agreed with them on 2,002 plans. Keeping a model version for a kept run is this page’s own rule.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Activity history with linked entries</strong>
                          <br />
                          previous, mark
                          <br />
                          <span style={st.muted}>
                            On main since 25 Dec 2026, #1864. Events from before it have no number or link of their own. The
                            activity page does not show either.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Limits of the proposed export and deletion rules</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>
                            Found while reading and running #1952 and #1912. The export leaves out a held-back result but keeps the inputs
                            of its run, so the result could be worked out again. Here both are held back. It checks the terms once, when it
                            reads, and not again before a hand-over. It cannot tell “may be calculated” from “results may be passed on”. It
                            has no size, no version and no way to continue. Free text such as review reasons leaves unchecked. The deletion
                            rules cover records, not access that comes back with an older backup.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Terms of the data</strong>
                          <br />
                          from, end, rows, results
                          <br />
                          <span style={st.muted}>
                            The rule for terms is on main at a81d26931, checked on 24 Dec 2026. This page agreed with it on 1,958 answers.
                            Separate rights for lines and results are proposed.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            Cutoff, settled jobs, parts, size, version, continuing, access preview, exceptions, review, plan, consent,
                            costs, end of support
                          </strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed on this page only. Nothing on main or in an open pull request does this.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Closing cash of RUN-2381 and RUN-2383</strong>
                          <br />
                          openingMinor, receiptsMinor, paymentsMinor
                          <br />
                          <span style={st.muted}>
                            Calculated on this page from invented inputs. The same plan rules agreed with the reader of #1952 on 1,494
                            plans.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Fingerprints</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Short labels worked out on this page. They change when the content changes. They are not a security measure.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Data classes and licence routing</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            The owner answered these questions on 23 and 25 Dec 2026 (#1257). No real source is approved, and counsel has not reviewed the answers.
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
            <h3 style={st.h18}>No exit rehearsal yet</h3>
          </div>
          <p style={st.lead}>
            No exit rehearsal has been started in this organisation. This is an example. The button resets the demo, continues as A. Okafor
            and shows the page before a rehearsal.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page without a rehearsal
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
            <h3 style={st.h18}>Counting records</h3>
          </div>
          <p style={st.lead}>
            Counting records. The size appears when the parts are written. This is an example. It changes nothing in the demo.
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
            <h3 style={st.h18}>No access to this checklist</h3>
          </div>
          <p style={st.lead}>You cannot open this checklist. Only A. Okafor and M. Haddad can.{v.dnX}</p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimaryBase}>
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
            <h3 style={st.h18}>The records were read too early</h3>
          </div>
          <p style={st.lead}>{v.stT}</p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the page with old records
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
            <h3 style={st.h18}>The export was interrupted</h3>
          </div>
          <p style={st.lead}>{v.rcT}</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Go to the interrupted export
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1518() {
  return <IssueScreen issue={1518} screen={Screen} context={Context} view={View} />;
}
