"use client";
// #1541 Decision-first model catalog with register crosswalk
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1541.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>{v.shell}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>{v.path}</div>
        <h2 style={st.title}>Financial models</h2>
        <p style={st.intro}>
          Find a model by the question it answers. Each entry says what it needs, what evidence exists and why it may not run.
        </p>
      </div>
      {v.is?.primary ? (
        <>
          <div
            style={{
              border: "1px solid var(--ln)",
              borderRadius: "8px",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              minWidth: "0",
            }}
          >
            <div style={st.row}>
              <strong style={{ fontSize: "14px" }}>Viewing</strong>
              <div role="group" aria-label="Viewing" style={st.wrap8}>
                {(v.vws ?? []).map((o: Values, i0: number) => (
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
            </div>
            <p style={st.smallMuted}>{v.vwT}</p>
          </div>
          <div style={st.kpiGrid}>
            <Kpi label="In the catalogue" value="92" note={v.kpT} />
            <Kpi label="Research proposals" value="308" note="stated in #1541; no records supplied" />
            <Kpi label="Evidence that passed" value="46 of 92" note="synthetic experiments only" />
            <Kpi label="New model IDs" value="None" note="paused 15 Dec 2026 to 14 Mar 2027" />
          </div>
        </>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.isList ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>{v.fT}</h3>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: "600",
                    color: "var(--mu)",
                    border: "1px solid var(--ln)",
                    borderRadius: "6px",
                    padding: "3px 8px",
                  }}
                >
                  Recorded in the model register
                </span>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Search models
                  <input
                    type="text"
                    id="q1541"
                    value={v.q}
                    onChange={v.setQ}
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  />
                </label>
                <div>
                  {v.pub ? (
                    <label style={st.fieldLabel}>
                      Availability
                      <select
                        value={v.av}
                        onChange={v.setAv}
                        id="av1541"
                        style={{
                          minHeight: "44px",
                          boxSizing: "border-box",
                          width: "100%",
                          border: "1px solid var(--mu2)",
                          borderRadius: "8px",
                          padding: "0 12px",
                          background: "var(--bg)",
                          color: "var(--tx)",
                          font: "inherit",
                          fontSize: "14px",
                        }}
                      >
                        <option value="">Any</option>
                        <option value="run">Available to run</option>
                        <option value="sample">Sample available</option>
                        <option value="spec">Research specification</option>
                      </select>
                    </label>
                  ) : null}
                  {v.mnt ? (
                    <label style={st.fieldLabel}>
                      Model family
                      <select
                        value={v.fam}
                        onChange={v.setFam}
                        id="fm1541"
                        style={{
                          minHeight: "44px",
                          boxSizing: "border-box",
                          width: "100%",
                          border: "1px solid var(--mu2)",
                          borderRadius: "8px",
                          padding: "0 12px",
                          background: "var(--bg)",
                          color: "var(--tx)",
                          font: "inherit",
                          fontSize: "14px",
                        }}
                      >
                        <option value="">All families</option>
                        <option value="AML">AML</option>
                        <option value="Banking / ALM">Banking / ALM</option>
                        <option value="Banking / Capital">Banking / Capital</option>
                        <option value="Banking / Provisioning">Banking / Provisioning</option>
                        <option value="Capital Budgeting">Capital Budgeting</option>
                        <option value="Compliance">Compliance</option>
                        <option value="Compliance / NLP">Compliance / NLP</option>
                        <option value="Credit">Credit</option>
                        <option value="Credit / Risk">Credit / Risk</option>
                        <option value="Crypto / Compliance">Crypto / Compliance</option>
                        <option value="Crypto / Risk">Crypto / Risk</option>
                        <option value="ESG">ESG</option>
                        <option value="Fraud / AML">Fraud / AML</option>
                        <option value="Generative / Copilot">Generative / Copilot</option>
                        <option value="Generative / Documents">Generative / Documents</option>
                        <option value="Generative / Narrative">Generative / Narrative</option>
                        <option value="Insurance">Insurance</option>
                        <option value="Insurance / Pricing">Insurance / Pricing</option>
                        <option value="Insurance / Reserving">Insurance / Reserving</option>
                        <option value="Investing">Investing</option>
                        <option value="M&amp;A">M&amp;A</option>
                        <option value="Macro">Macro</option>
                        <option value="Macro / Investing">Macro / Investing</option>
                        <option value="NLP / Investing">NLP / Investing</option>
                        <option value="Ops / Risk">Ops / Risk</option>
                        <option value="Optimisation / Investing">Optimisation / Investing</option>
                        <option value="Payments">Payments</option>
                        <option value="Primitives / Simulation">Primitives / Simulation</option>
                        <option value="Primitives / Treasury">Primitives / Treasury</option>
                        <option value="Primitives / Volatility">Primitives / Volatility</option>
                        <option value="Private Funds">Private Funds</option>
                        <option value="Project Finance">Project Finance</option>
                        <option value="Real Estate">Real Estate</option>
                        <option value="Risk">Risk</option>
                        <option value="Structured Finance">Structured Finance</option>
                        <option value="Trade Finance / Compliance">Trade Finance / Compliance</option>
                        <option value="Trading / Arbitrage">Trading / Arbitrage</option>
                        <option value="Trading / Directional">Trading / Directional</option>
                        <option value="Trading / Factor">Trading / Factor</option>
                        <option value="Trading / Infrastructure">Trading / Infrastructure</option>
                        <option value="Trading / ML &amp; Alt-Data">Trading / ML &amp; Alt-Data</option>
                        <option value="Trading / Microstructure">Trading / Microstructure</option>
                        <option value="Treasury">Treasury</option>
                        <option value="Valuation">Valuation</option>
                        <option value="Venture / Growth">Venture / Growth</option>
                      </select>
                    </label>
                  ) : null}
                </div>
              </div>
              <div role="group" aria-label="Try a search" style={st.wrap8}>
                {(v.eg ?? []).map((o: Values, i0: number) => (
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
              <p id="c1541" tabIndex={-1} role="status" style={st.textStrong}>
                {v.cnt}
              </p>
              {v.idN ? <p style={st.smallMuted}>{v.idN}</p> : null}
              <ul style={st.plainList}>
                {(v.hits ?? []).map((h: Values, i0: number) => (
                  <li
                    key={i0}
                    style={{
                      border: "1px solid var(--ln)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                    }}
                  >
                    <span style={st.tinyLabel}>{h?.s}</span>
                    <strong style={{ fontSize: "15px" }}>{h?.n}</strong>
                    <span style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>{h?.q}</span>
                    <div>
                      <button type="button" id={h?.id} onClick={h?.go} aria-label={h?.l} style={st.button}>
                        Open
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {v.none ? <p style={st.text}>{v.emT}</p> : null}
              <div style={st.row}>
                {v.fcut ? (
                  <button type="button" onClick={v.fcF} style={st.buttonPrimary}>
                    {v.fcT}
                  </button>
                ) : null}
                {v.more ? (
                  <button type="button" onClick={v.moreF} style={st.button}>
                    {v.moreT}
                  </button>
                ) : null}
                {v.filt ? (
                  <button type="button" onClick={v.clear} style={st.button}>
                    Clear filters
                  </button>
                ) : null}
              </div>
              {v.pub ? (
                <>
                  <label style={st.checkRow}>
                    <input type="checkbox" checked={!!v.xt} onChange={v.xtF} style={st.checkbox} />
                    Also show proposals and older versions (proposed)
                  </label>
                  {v.xt ? (
                    <div style={st.box}>
                      <h4 style={st.h14}>Kept apart from the 92 (all fictional)</h4>
                      <p
                        id="x1541"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          color: "var(--mu)",
                          fontWeight: "400",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.xCnt}
                      </p>
                      <ul style={st.plainList}>
                        {(v.xs ?? []).map((h: Values, i0: number) => (
                          <li key={i0} style={{ fontSize: "14px", lineHeight: "1.5" }}>
                            <strong>{h?.n}</strong>
                            <br />
                            {h?.d}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              ) : null}
            </section>
          ) : null}
          {v.isDet ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>{v.d?.n}</h3>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: "600",
                    color: "var(--mu)",
                    border: "1px solid var(--ln)",
                    borderRadius: "6px",
                    padding: "3px 8px",
                  }}
                >
                  Recorded in the model register
                </span>
              </div>
              <p id="d1541" tabIndex={-1} role="status" style={st.textStrong}>
                {v.d?.s}
              </p>
              <p style={st.text}>{v.d?.q}</p>
              {v.d?.run ? (
                <div style={st.box}>
                  <h4 style={st.h14}>What you can run here</h4>
                  <p style={st.small}>
                    “Available to run” means the separate sample calculator, MDL-0007 v1.3, with fictional figures. It is not GF-M38, and it
                    does not share GF-M38’s evidence. The six conditions further down apply to runs in a project, not to this calculator.
                    GF-M38 itself cannot run: {v.d?.first}
                  </p>
                  <div role="group" aria-label="Monthly revenue growth in the sample" style={st.wrap8}>
                    {(v.rg ?? []).map((o: Values, i0: number) => (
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
                    <button type="button" onClick={v.runF} style={st.buttonPrimary}>
                      Run the sample calculator
                    </button>
                    <Link
                      href="/issue-designs/1533"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        minHeight: "44px",
                        padding: "0 16px",
                        borderRadius: "8px",
                        fontSize: "14px",
                        fontWeight: "600",
                        textDecoration: "none",
                        border: "1px solid var(--control-border)",
                        color: "var(--tx)",
                      }}
                    >
                      Open the guide: MDL-0007 v1.3
                    </Link>
                  </div>
                  {v.rT ? (
                    <p id="rr1541" tabIndex={-1} role="status" style={st.callout}>
                      {v.rT}
                    </p>
                  ) : null}
                  <p style={st.tinyMutedText}>Simulated here. Starts with USD 5,400,000 of cash at 31 Dec 2026 and covers 24 months.</p>
                </div>
              ) : null}
              {v.d?.noRun ? (
                <>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="r1541" style={st.buttonHeld}>
                      ⊘ Run
                    </button>
                  </div>
                  <p id="r1541" style={st.tinyMuted}>
                    {v.d?.why}
                  </p>
                </>
              ) : null}
              <h4 style={st.h14}>What is recorded and what is missing</h4>
              <p style={st.smallMuted}>{v.d?.miss}</p>
              <dl style={st.factList}>
                {(v.d?.r ?? []).map((r: Values, i0: number) => (
                  <div key={i0} style={st.factRow}>
                    <dt style={st.factLabel}>{r?.k}</dt>
                    <dd className={css.num} style={st.factValue}>
                      {r?.v}
                    </dd>
                  </div>
                ))}
              </dl>
              <div style={st.row}>
                <button type="button" onClick={v.backL} style={st.button}>
                  Back to results
                </button>
              </div>
              <p style={st.tinyMutedText}>
                Back to results keeps your search and filter and returns to the model you opened. Today only the browser’s Back button does
                this; the link is proposed.
              </p>
            </section>
          ) : null}
          {v.pub ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Three entries side by side</h3>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: "600",
                    color: "var(--mu)",
                    border: "1px solid var(--ln)",
                    borderRadius: "6px",
                    padding: "3px 8px",
                  }}
                >
                  First entry recorded, the others fictional
                </span>
              </div>
              <p style={st.text}>The question: can a project’s cash cover its debt payments?</p>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>One registered model, one proposal, one older version</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("16%")} />
                      <th scope="col" style={st.columnHead("28%")}>
                        GF-M42 Project Finance Modeler
                      </th>
                      <th scope="col" style={st.columnHead("28%")}>
                        Proposal RP-DEMO-07 (fictional)
                      </th>
                      <th scope="col" style={st.columnHead("28%")}>
                        Demo Debt Planner v1.4 (fictional)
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
                  <div style={st.strong14}>One registered model, one proposal, one older version</div>
                  <ul style={st.plainList}>
                    {(v.cmp ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>GF-M42 Project Finance Modeler</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Proposal RP-DEMO-07 (fictional)</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Demo Debt Planner v1.4 (fictional)</dt>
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
              <p style={st.text}>Run is unavailable for all three, for three different reasons. None borrows another’s evidence.</p>
            </section>
          ) : null}
          {v.mnt ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Match older records to models</h3>
                <span
                  style={{
                    fontSize: "12px",
                    fontWeight: "600",
                    color: "var(--mu)",
                    border: "1px solid var(--ln)",
                    borderRadius: "6px",
                    padding: "3px 8px",
                  }}
                >
                  Proposed, not in the product
                </span>
              </div>
              <p style={st.smallMuted}>
                GeFi keeps older screens, proposals, studies and sample records under their own IDs. A shared number is never proof that two
                are the same. Only a catalogue maintainer sees this list.
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Record to compare with GF-M42
                  <select
                    value={v.xr}
                    onChange={v.setXr}
                    id="xr1541"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="s42">Older screen 42: page address, title and definition</option>
                    <option value="p42">Proposal 42 (fictional): number only</option>
                    <option value="p118">Proposal 118 (fictional): title, not page address</option>
                    <option value="p231">Proposal 231 (fictional): page address</option>
                    <option value="st42">Study 42 (fictional): number only</option>
                    <option value="mdl">Sample record MDL-0042 (fictional): number only</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Decision
                  <select
                    value={v.dc}
                    onChange={v.setDc}
                    id="dc1541"
                    aria-invalid={v.inv?.dcE}
                    aria-describedby="e-dc1541"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="alias">Another name for GF-M42</option>
                    <option value="ext">Extension of GF-M42</option>
                    <option value="sep">Separate proposal</option>
                    <option value="un">Unresolved</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Reviewer
                  <select
                    value={v.rv}
                    onChange={v.setRv}
                    id="rv1541"
                    aria-invalid={v.inv?.rvE}
                    aria-describedby="e-rv1541"
                    style={{
                      minHeight: "44px",
                      boxSizing: "border-box",
                      width: "100%",
                      border: "1px solid var(--mu2)",
                      borderRadius: "8px",
                      padding: "0 12px",
                      background: "var(--bg)",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                    }}
                  >
                    <option value="">No reviewer yet</option>
                    <option value="Independent reviewer">Independent reviewer (demo role)</option>
                    <option value="Finance reviewer">Finance reviewer (demo role)</option>
                  </select>
                </label>
              </div>
              {v.dcE ? (
                <p role="alert" id="e-dc1541" style={st.fieldError}>
                  {v.dcE}
                </p>
              ) : null}
              {v.rvE ? (
                <p role="alert" id="e-rv1541" style={st.fieldError}>
                  {v.rvE}
                </p>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.match} style={st.buttonPrimary}>
                  Record the decision
                </button>
              </div>
              {v.mM ? (
                <p id="m1541" tabIndex={-1} role="status" style={st.callout}>
                  {v.mM}
                </p>
              ) : null}
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Decisions on the six records</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("24%")}>
                        Original ID
                      </th>
                      <th scope="col" style={st.columnHead("22%")}>
                        What agrees with GF-M42
                      </th>
                      <th scope="col" style={st.columnHead("20%")}>
                        Decision
                      </th>
                      <th scope="col" style={st.columnHead("17%")}>
                        Evidence owner
                      </th>
                      <th scope="col" style={st.columnHead("17%")}>
                        Reviewer
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.maps ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>Decisions on the six records</div>
                  <ul style={st.plainList}>
                    {(v.maps ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>What agrees with GF-M42</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Decision</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Evidence owner</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.d}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Reviewer</dt>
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
              <p style={st.smallMuted}>
                Refused records stay in the list as unresolved. To undo a decision, record it as Unresolved. A second proposal matched to
                GF-M42 needs a reviewer. Older screens are counted separately from proposals.
              </p>
            </section>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Why can’t I run this?</h3>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: "600",
                  color: "var(--mu)",
                  border: "1px solid var(--ln)",
                  borderRadius: "6px",
                  padding: "3px 8px",
                }}
              >
                Simulated here
              </span>
            </div>
            <p style={st.smallMuted}>Change what is true about a fictional model. The first unmet condition is the reason shown.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 290px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.checkRow}>
                <input type="checkbox" checked={!!v.w?.ver} onChange={v.wf?.ver} style={st.checkbox} />A version is declared
              </label>
              <label style={st.checkRow}>
                <input type="checkbox" checked={!!v.w?.rev} onChange={v.wf?.rev} style={st.checkbox} />
                The description was reviewed
              </label>
              <label style={st.checkRow}>
                <input type="checkbox" disabled={!!v.smOff} checked={!!v.smV} onChange={v.wf?.same} style={st.checkbox} />
                The declaration is unchanged since review
              </label>
              <label style={st.checkRow}>
                <input type="checkbox" checked={!!v.w?.ev} onChange={v.wf?.ev} style={st.checkbox} />
                Evidence was accepted
              </label>
              <label style={st.checkRow}>
                <input type="checkbox" checked={!!v.w?.rt} onChange={v.wf?.rt} style={st.checkbox} />
                This version can be started
              </label>
              <label style={st.checkRow}>
                <input type="checkbox" checked={!!v.w?.own} onChange={v.wf?.own} style={st.checkbox} />
                Someone monitors it
              </label>
            </div>
            <p id="y1541" tabIndex={-1} role="status" style={st.answer}>
              {v.yT}
            </p>
            <p style={st.text}>{v.yE}</p>
            {v.yM ? (
              <p id="ym1541" tabIndex={-1} role="status" style={st.callout}>
                {v.yM}
              </p>
            ) : null}
            {v.yS ? (
              <div style={st.row}>
                <button type="button" onClick={v.regen} style={st.button}>
                  Rebuild the model list
                </button>
              </div>
            ) : null}
          </section>
          {v.mnt ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Does the count of 400 add up?</h3>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Records at 20 Dec 2026</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("46%")}>
                          Group
                        </th>
                        <th scope="col" style={st.columnHead("27%")}>
                          Stated
                        </th>
                        <th scope="col" style={st.columnHead("27%")}>
                          With records
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Catalogue models
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          92
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          92
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Research proposals
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          308
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          0
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Total
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          400
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          92
                        </td>
                      </tr>
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Records at 20 Dec 2026</div>
                    <ul style={st.plainList}>
                      <li style={st.item}>
                        <div style={st.strong}>Catalogue models</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Stated</dt>
                            <dd className={css.num} style={st.pairValue}>
                              92
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>With records</dt>
                            <dd className={css.num} style={st.pairValue}>
                              92
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>Research proposals</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Stated</dt>
                            <dd className={css.num} style={st.pairValue}>
                              308
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>With records</dt>
                            <dd className={css.num} style={st.pairValue}>
                              0
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>Total</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Stated</dt>
                            <dd className={css.num} style={st.pairValue}>
                              400
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>With records</dt>
                            <dd className={css.num} style={st.pairValue}>
                              92
                            </dd>
                          </div>
                        </dl>
                      </li>
                    </ul>
                  </div>
                ) : null}
                <p style={st.text}>
                  The 308 stay unresolved until their records are supplied. Since that date, declared versions went from 108 to 109 and
                  registered studies from 68 to 72.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Adding a model</h3>
                </div>
                <p style={st.text}>
                  No new model ID is given out from 15 Dec 2026 to 14 Mar 2027. The review at the end of that period decides what happens
                  next.
                </p>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="n1541" style={st.buttonHeld}>
                    ⊘ Request a new model ID
                  </button>
                </div>
                <p id="n1541" style={st.tinyMuted}>
                  Unavailable during the pause. Nothing was allocated.
                </p>
              </section>
            </div>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Figures and sources</h3>
            </div>
            <div style={st.row}>
              <button type="button" onClick={v.pvF} aria-expanded={v.pvX} aria-controls="pv1541" style={st.button}>
                Where these figures come from
              </button>
            </div>
            <div id="pv1541">
              {v.pv ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Main values, with a proposed field name for each</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("34%")}>
                            Value
                          </th>
                          <th scope="col" style={st.columnHead("26%")}>
                            Proposed field name
                          </th>
                          <th scope="col" style={st.columnHead("40%")}>
                            Source
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.pvR ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Main values, with a proposed field name for each</div>
                      <ul style={st.plainList}>
                        {(v.pvR ?? []).map((r: Values, i0: number) => (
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
                Nothing yet. Changing the view, opening a model, running the sample, recording a decision, rebuilding and clearing a search
                are listed here.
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
            <h3 style={st.h18}>Read about the project finance model</h3>
          </div>
          <p style={st.lead}>
            It has a declared version and a passed synthetic experiment. Its description has not been reviewed, so it cannot run, and it has
            no guide. Going back keeps your search.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open Project Finance Modeler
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
            <h3 style={st.h18}>No models match “merchant tolling”</h3>
          </div>
          <p style={st.lead}>Nothing in the catalogue answers that yet. This is an empty search, not an error.</p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              Clear the search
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
            <h3 style={st.h18}>Loading 92 models</h3>
          </div>
          <p style={st.lead}>Your search and filter stay as they are. The 308 proposals have no records to load.</p>
          <div>
            <button type="button" onClick={v.keep} style={st.buttonPrimaryBase}>
              Stop loading, back to the models
            </button>
          </div>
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
            <h3 style={st.h18}>Match records are for catalogue maintainers</h3>
          </div>
          <p style={st.lead}>
            The public page shows a model’s status, evidence and limits. It does not show who reviewed a match or why two records collide.
            Ask a catalogue maintainer if a match looks wrong.
          </p>
          <div>
            <button type="button" onClick={v.keep} style={st.buttonPrimaryBase}>
              Back to the models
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
            <h3 style={st.h18}>The declaration changed after review</h3>
          </div>
          <p style={st.lead}>
            The evidence belongs to the earlier declaration, so it is no longer current and Run is unavailable. The page does not keep
            showing the model as approved.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the reason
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
            <h3 style={st.h18}>The catalogue could not load</h3>
          </div>
          <p style={st.lead}>Your search for “project finance” is kept. No older list is shown in its place.</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Try again
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1541() {
  return <IssueScreen issue={1541} screen={Screen} context={Context} view={View} light />;
}
