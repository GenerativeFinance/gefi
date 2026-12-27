"use client";
// #1573 Post-award obligations and reports
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1573.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · {v.prj}</> : null}</span>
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
          <Kpi label="Outstanding" value={v.k1} note={v.k1s} />
          <Kpi label="Received, unspent, restricted" value={v.k2} note={v.k2s} />
          <Kpi label="Eligible spend" value={v.k3} note={v.k3s} />
          <Kpi label="Overdue milestones" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.shut ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing to show</h3>
                <span style={st.pill}>Access rule: proposed</span>
              </div>
              <p id="dn1573" tabIndex={-1} role="status" style={st.answer}>
                There is nothing here that J. Park can open.
              </p>
              <p style={st.text}>
                Ask A. Okafor, who owns the project, about access. To continue, choose another person under Demo conditions.
              </p>
            </section>
          ) : null}
          {v.emp ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>PRJ-032 has no award on record</h3>
                <span style={st.pill}>Empty example</span>
              </div>
              <p id="em1573" tabIndex={-1} role="status" style={st.answer}>
                No award, so no schedule, report or balance exists.
              </p>
              <p style={st.text}>
                Coastal Flood Study, Phase 2 (demo) has a similar name, but it is a different project. A schedule starts only after an award
                is recorded from evidence. That record is proposed (#1572) and does not exist in the product.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.emGo} style={st.button}>
                  Open the award of PRJ-023
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What is outstanding, unspent and restricted, and what must happen next?</h3>
                  <span style={st.pill}>Calculated here, demo data</span>
                </div>
                <p id="hd1573" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <div style={st.columns}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <div
                      role="group"
                      aria-label={v.barA}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "14px",
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                        padding: "14px",
                        background: "var(--bg)",
                      }}
                    >
                      {(v.bars ?? []).map((x: Values, i0: number) => (
                        <div key={i0} style={st.stack6min}>
                          {x?.t ? <span style={{ fontSize: "13px", fontWeight: "600" }}>{x?.t}</span> : null}
                          <div aria-hidden="true" style={{ display: "flex", gap: "2px", height: "22px" }}>
                            {(x?.s ?? []).map((y: Values, i2: number) => (
                              <span
                                key={i2}
                                style={{
                                  boxSizing: "border-box",
                                  flex: "0 0 auto",
                                  width: y?.w,
                                  background: y?.f,
                                  border: y?.b,
                                  borderRadius: "4px",
                                }}
                              />
                            ))}
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 20px" }}>
                            {(x?.s ?? []).map((y: Values, i2: number) => (
                              <span
                                key={i2}
                                className={css.num}
                                style={{ display: "inline-flex", gap: "8px", alignItems: "center", fontSize: "13px", lineHeight: "1.5" }}
                              >
                                <span
                                  aria-hidden="true"
                                  style={{
                                    boxSizing: "border-box",
                                    flex: "none",
                                    width: "12px",
                                    height: "12px",
                                    borderRadius: "3px",
                                    background: y?.f,
                                    border: y?.b,
                                  }}
                                />
                                <span>
                                  {y?.t} <strong>{y?.v}</strong>
                                </span>
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.pyP} onClick={v.pyF} style={st.choice}>
                        {v.pyT}
                      </button>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <h4 style={st.h14}>What must happen next</h4>
                    <ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "12px" }}>
                      {(v.acts ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            borderLeft: `3px solid ${x?.col}`,
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                            <strong style={{ color: x?.col }}>{x?.a}</strong>
                            <span className={css.num} style={{ fontWeight: "600" }}>
                              {x?.c}, {x?.d}
                            </span>
                          </span>
                          {x?.b}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
                {v.pyO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>The bridge in figures, and what each payment waits for</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("34%")}>
                              Line
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Amount
                            </th>
                            <th scope="col" style={st.columnHead("48%")}>
                              How it is reached
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.pays ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>The bridge in figures, and what each payment waits for</div>
                        <ul style={st.plainList}>
                          {(v.pays ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Amount</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>How it is reached</dt>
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
                  Policy POL-FUND r3 (demo) allows only reading and reviewing demo grant notices. Every other step on this page is a
                  simulation: nothing is sent, paid or stored. Unavailable in GeFi: drawing down, paying, transferring or returning money,
                  and contacting the funder.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Where is spending off plan, and why?</h3>
                  <span style={st.pill}>Plan and difference: proposed</span>
                </div>
                <p id="bd1573" tabIndex={-1} role="status" style={st.answer}>
                  {v.bdT}
                </p>
                {v.fOk ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Budget and plan to 30 Nov 2026, in USD</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("18%")}>
                              Category
                            </th>
                            <th scope="col" style={st.columnHead("15%", "right")}>
                              Budget
                            </th>
                            <th scope="col" style={st.columnHead("16%", "right")}>
                              Plan to date
                            </th>
                            <th scope="col" style={st.columnHead("16%", "right")}>
                              Eligible spend
                            </th>
                            <th scope="col" style={st.columnHead("20%", "right")}>
                              Difference
                            </th>
                            <th scope="col" style={st.columnHead("15%", "right")}>
                              Budget left
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.vars ?? []).map((r: Values, i0: number) => (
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
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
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
                        <div style={st.strong14}>Budget and plan to 30 Nov 2026, in USD</div>
                        <ul style={st.plainList}>
                          {(v.vars ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Budget</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Plan to date</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Eligible spend</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Difference</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Budget left</dt>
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
                    <div role="group" aria-label="Show the costs behind one category" style={st.wrap8}>
                      {(v.cts ?? []).map((o: Values, i0: number) => (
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
                    <div style={st.boxStrong}>
                      <p id="dr1573" tabIndex={-1} role="status" style={st.textStrong}>
                        {v.drT}
                      </p>
                      {v.drN ? <p style={st.smallMuted}>{v.drN}</p> : null}
                      {v.drL ? (
                        <ul style={st.plainList}>
                          {(v.costs ?? []).map((c: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                justifyContent: "space-between",
                                gap: "2px 16px",
                                fontSize: "13px",
                                lineHeight: "1.5",
                                borderTop: "1px solid var(--ln)",
                                paddingTop: "8px",
                              }}
                            >
                              <span style={{ flex: "1 1 220px", minWidth: "0" }}>
                                <strong>{c?.a}</strong>
                                <br />
                                <span style={st.muted}>{c?.b}</span>
                              </span>
                              <span className={css.num} style={{ fontWeight: "600" }}>
                                {c?.v}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {v.drI ? (
                        <>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                              gap: "10px",
                              alignItems: "start",
                            }}
                          >
                            <div
                              style={{
                                border: "1px solid var(--ln)",
                                borderRadius: "8px",
                                padding: "12px",
                                display: "flex",
                                flexDirection: "column",
                                gap: "4px",
                                minWidth: "0",
                              }}
                            >
                              <h4 style={st.h14}>First INV-0331, kept</h4>
                              <p
                                style={{
                                  margin: "0",
                                  fontSize: "18px",
                                  lineHeight: "1.5",
                                  color: "var(--tx)",
                                  overflowWrap: "anywhere",
                                  fontWeight: "700",
                                }}
                              >
                                {v.i1}
                              </p>
                              <p style={st.tinyMutedText}>{v.i1s}</p>
                            </div>
                            <div
                              style={{
                                border: "1px solid var(--ln)",
                                borderRadius: "8px",
                                padding: "12px",
                                display: "flex",
                                flexDirection: "column",
                                gap: "4px",
                                minWidth: "0",
                              }}
                            >
                              <h4 style={st.h14}>Corrected INV-0331, used now</h4>
                              <p
                                style={{
                                  margin: "0",
                                  fontSize: "18px",
                                  lineHeight: "1.5",
                                  color: "var(--tx)",
                                  overflowWrap: "anywhere",
                                  fontWeight: "700",
                                }}
                              >
                                {v.i2}
                              </p>
                              <p style={st.tinyMutedText}>{v.i2s}</p>
                            </div>
                          </div>
                          <p style={st.small}>{v.iE}</p>
                        </>
                      ) : null}
                    </div>
                  </>
                ) : null}
                <p style={st.small}>{v.dpT}</p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which duties are due, and what is missing?</h3>
                  <span style={st.pill}>Rules proposed, steps simulated here</span>
                </div>
                <p id="ob1573" tabIndex={-1} role="status" style={st.answer}>
                  {v.obT}
                </p>
                <div style={st.columns}>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>Duties by due date, New York time</h4>
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(v.obs ?? []).map((r: Values, i0: number) => (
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
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>M2 Tide gauge field test</h4>
                      <dl style={st.factList}>
                        {(v.m2D ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {v.m2A ? (
                        <>
                          {v.aE?.no ? (
                            <>
                              <p style={st.small}>{v.aE?.t}</p>
                              <div style={st.row}>
                                <button type="button" onClick={v.aE?.sw} style={st.button}>
                                  {v.aE?.b}
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v.aE?.yes ? (
                            <>
                              <div>
                                <label style={st.fieldLabel}>
                                  Date on the signed report<span style={st.lightMuted}>{v.ddW}</span>
                                  <input
                                    type="date"
                                    id="dd1573"
                                    value={v.dd}
                                    onChange={v.setDd}
                                    aria-invalid={v.inv?.err?.dd}
                                    aria-describedby="e-dd1573"
                                    style={st.input}
                                  />
                                </label>
                              </div>
                              {v.err?.dd ? (
                                <p role="alert" id="e-dd1573" style={st.fieldError}>
                                  {v.err?.dd}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v.m2Add} style={st.buttonPrimary}>
                                  {v.m2B}
                                </button>
                              </div>
                              <p style={st.tinyMutedText}>The missing file is only named here. No file is stored.</p>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {v.m2R ? (
                        <>
                          {v.aV?.no ? (
                            <>
                              <p style={st.small}>{v.aV?.t}</p>
                              <div style={st.row}>
                                <button type="button" onClick={v.aV?.sw} style={st.button}>
                                  {v.aV?.b}
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v.aV?.yes ? (
                            <>
                              <label style={st.fieldStack}>
                                Reason, kept with the decision
                                <textarea
                                  id="mr1573"
                                  rows={2}
                                  maxLength={2000}
                                  value={v.mr}
                                  onChange={v.setMr}
                                  aria-invalid={v.inv?.err?.mr}
                                  aria-describedby="e-mr1573"
                                  style={st.textarea}
                                />
                              </label>
                              {v.err?.mr ? (
                                <p role="alert" id="e-mr1573" style={st.fieldError}>
                                  {v.err?.mr}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v.m2Ok} style={st.buttonPrimary}>
                                  Accept M2 (simulated)
                                </button>
                                <button type="button" onClick={v.m2No} style={st.button}>
                                  Return it (simulated)
                                </button>
                              </div>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {v.mM ? (
                        <p id="mm1573" tabIndex={-1} role="status" style={st.callout}>
                          {v.mM}
                        </p>
                      ) : null}
                    </div>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.tmP} onClick={v.tmF} style={st.choice}>
                        {v.tmT}
                      </button>
                    </div>
                    <p style={st.smallMuted}>
                      Sponsorship SPN-003 has no schedule. One starts only when an executed agreement is recorded, and none is on file.
                      Agreed text inside the demo or the documented commitment of USD 20,000 does not replace it.
                    </p>
                  </div>
                </div>
                {v.tmO ? (
                  <div style={st.columns}>
                    <div style={st.stack12min}>
                      <h4 style={st.h14}>Accepted terms TRM-0009, version 2</h4>
                      <dl style={st.factList}>
                        {(v.tmD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    <div style={st.stack12min}>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>Schedule versions, both kept</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("18%")}>
                                Version
                              </th>
                              <th scope="col" style={st.columnHead("26%")}>
                                Reviewed
                              </th>
                              <th scope="col" style={st.columnHead("22%")}>
                                M2 due
                              </th>
                              <th scope="col" style={st.columnHead("34%")}>
                                Why
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.schs ?? []).map((r: Values, i0: number) => (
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
                          <div style={st.strong14}>Schedule versions, both kept</div>
                          <ul style={st.plainList}>
                            {(v.schs ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Reviewed</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>M2 due</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.c}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Why</dt>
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
                      <p style={st.smallMuted}>{v.schN}</p>
                      <h4 style={st.h14}>History of M2</h4>
                      <ol style={st.plainListTight}>
                        {(v.m2H ?? []).map((x: Values, i0: number) => (
                          <li
                            key={i0}
                            className={css.num}
                            style={{
                              fontSize: "13px",
                              lineHeight: "1.5",
                              borderLeft: "2px solid var(--control-border)",
                              paddingLeft: "10px",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {x?.t}
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                ) : null}
              </section>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Can a cost be split or charged twice?</h3>
                    <span style={st.pill}>Test only</span>
                  </div>
                  {v.fOk ? (
                    <>
                      <p style={st.smallMuted}>
                        COST-0518 Model calibration, November. Eligible: {v.spE}. On file: {v.spR} to the award and {v.spO} to own
                        contribution.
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
                          Part for the award, USD
                          <input
                            type="text"
                            inputMode="decimal"
                            id="pa1573"
                            value={v.pa}
                            onChange={v.setPa}
                            aria-invalid={v.inv?.spa}
                            aria-describedby="e-pa1573"
                            style={st.input}
                          />
                        </label>
                        <label style={st.fieldLabel}>
                          Part for own contribution, USD
                          <input
                            type="text"
                            inputMode="decimal"
                            id="pb1573"
                            value={v.pb}
                            onChange={v.setPb}
                            aria-invalid={v.inv?.spb}
                            aria-describedby="e-pb1573"
                            style={st.input}
                          />
                        </label>
                      </div>
                      {v.spa ? (
                        <p role="alert" id="e-pa1573" style={st.fieldError}>
                          {v.spa}
                        </p>
                      ) : null}
                      {v.spb ? (
                        <p role="alert" id="e-pb1573" style={st.fieldError}>
                          {v.spb}
                        </p>
                      ) : null}
                      <p
                        id="sp1573"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "14px",
                          lineHeight: "1.5",
                          color: v.spC,
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.spT}
                      </p>
                      {v.spN ? <p style={st.smallMuted}>{v.spN}</p> : null}
                    </>
                  ) : null}
                  {v.fNo ? (
                    <p id="sq1573" tabIndex={-1} role="status" style={st.textStrong}>
                      This test is off. {v.whyF}
                    </p>
                  ) : null}
                  {v.fOk ? (
                    <>
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.tcP} onClick={v.tcF} style={st.choice}>
                          {v.tcT}
                        </button>
                      </div>
                      {v.tcO ? (
                        <>
                          <label style={st.fieldLabel}>
                            Test another case
                            <select value={v.tk} onChange={v.setTk} id="tk1573" style={st.input}>
                              <option value="same_invoice">The same invoice under a second cost</option>
                              <option value="old_revision">A charge on the first INV-0331</option>
                              <option value="rent">Office rent</option>
                              <option value="equipment">The disputed pump hire, COST-0516</option>
                              <option value="early">Travel dated 28 Jul 2026</option>
                              <option value="late">Travel dated 5 Dec 2026</option>
                              <option value="euro">A cost in EUR</option>
                              <option value="wrong_project">A cost of PRJ-032</option>
                              <option value="over_category">Compute above its budget</option>
                              <option value="over_award">Costs above the award</option>
                              <option value="same_payment">The same bank payment again</option>
                              <option value="promised">Promised USD 30,000 counted as received</option>
                              <option value="too_much_received">Receipts above the award</option>
                            </select>
                          </label>
                          <p
                            id="tk11573"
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
                            {v.tkT}
                          </p>
                          {v.tkN ? <p style={st.tinyMutedText}>{v.tkN}</p> : null}
                        </>
                      ) : null}
                    </>
                  ) : null}
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Can the grant cover the February payroll?</h3>
                    <span style={st.pill}>Calculated here</span>
                  </div>
                  <p id="ca1573" tabIndex={-1} role="status" style={st.answer}>
                    {v.caT}
                  </p>
                  <p style={st.smallMuted}>{v.caP}</p>
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.coP} onClick={v.coF} style={st.choice}>
                      {v.coT}
                    </button>
                  </div>
                  {v.coO ? (
                    <>
                      <div role="group" aria-label="Which receipts count" style={st.wrap8}>
                        {(v.cas ?? []).map((o: Values, i0: number) => (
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
                      {v.caW ? (
                        <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                          {v.caW}
                        </p>
                      ) : null}
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>{v.caC}</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("24%")}>
                                Date
                              </th>
                              <th scope="col" style={st.columnHead("32%")}>
                                What
                              </th>
                              <th scope="col" style={st.columnHead("22%", "right")}>
                                Counted
                              </th>
                              <th scope="col" style={st.columnHead("22%", "right")}>
                                Balance
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.cash ?? []).map((r: Values, i0: number) => (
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
                                  <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      {v.narrow ? (
                        <div style={st.stack8}>
                          <div style={st.strong14}>{v.caC}</div>
                          <ul style={st.plainList}>
                            {(v.cash ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>What</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Counted</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.c}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Balance</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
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
                    From CALC-0118 (demo). Planned customer receipts count. Restricted or unpaid grant money counts as 0. The hand-over to
                    that calculation is by hand; no link is built.
                  </p>
                </section>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What changed between the original report and the corrected one?</h3>
                  <span style={st.pill}>Simulated here; belongs in /reports</span>
                </div>
                <p id="rp1573" tabIndex={-1} role="status" style={st.answer}>
                  {v.rpT}
                </p>
                {v.rpP ? <p style={st.smallMuted}>{v.rpP}</p> : null}
                {v.rvM ? (
                  <div role="group" aria-label="Version beside the original" style={st.wrap8}>
                    {(v.rvs ?? []).map((o: Values, i0: number) => (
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
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>RPT-0052, 1 Aug to 30 Nov 2026, amounts in USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("28%")}>
                          Line
                        </th>
                        <th scope="col" style={st.columnHead("26%", "right")}>
                          Version 1, original
                        </th>
                        <th scope="col" style={st.columnHead("26%", "right")}>
                          Version {v.rvN}
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Change
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cmp ?? []).map((r: Values, i0: number) => (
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
                            <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>RPT-0052, 1 Aug to 30 Nov 2026, amounts in USD</div>
                    <ul style={st.plainList}>
                      {(v.cmp ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Version 1, original</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Version {v.rvN}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Change</dt>
                              <dd className={css.num} style={st.factValue}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {v.cmpN ? <p style={st.smallMuted}>{v.cmpN}</p> : null}
                <div style={st.columns}>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>Known recipients, never removed</h4>
                    <ul style={st.plainListTight}>
                      {(v.recs ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.disclosure}>
                          <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                            <span style={st.disclosureText}>
                              <span style={st.stackMin}>
                                <span style={st.strong14}>{r?.t}</span>
                                <span style={st.tinyMutedAny}>{r?.s}</span>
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
                    <p style={st.tinyMutedText}>
                      Telling them is unavailable: GeFi contacts nobody. A handed-over report does not prove that it arrived.
                    </p>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>Review of version {v.rvN}</h4>
                      <p id="rs1573" tabIndex={-1} role="status" style={st.textStrong}>
                        {v.rsT}
                      </p>
                      {v.rvS ? (
                        <>
                          {v.aS?.no ? (
                            <>
                              <p style={st.small}>{v.aS?.t}</p>
                              <div style={st.row}>
                                <button type="button" onClick={v.aS?.sw} style={st.button}>
                                  {v.aS?.b}
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v.aS?.yes ? (
                            <div style={st.row}>
                              <button type="button" onClick={v.svGo} style={st.buttonPrimary}>
                                {v.svB}
                              </button>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      {v.rvR ? (
                        <>
                          {v.aR?.no ? (
                            <>
                              <p style={st.small}>{v.aR?.t}</p>
                              <div style={st.row}>
                                <button type="button" onClick={v.aR?.sw} style={st.button}>
                                  {v.aR?.b}
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v.aR?.yes ? (
                            <>
                              <label style={st.fieldStack}>
                                Reason for the approval
                                <textarea
                                  id="wy1573"
                                  rows={2}
                                  maxLength={2000}
                                  value={v.wy}
                                  onChange={v.setWy}
                                  aria-invalid={v.inv?.err?.wy}
                                  aria-describedby="e-wy1573"
                                  style={st.textarea}
                                />
                              </label>
                              {v.err?.wy ? (
                                <p role="alert" id="e-wy1573" style={st.fieldError}>
                                  {v.err?.wy}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v.apGo} style={st.buttonPrimary}>
                                  {v.apB}
                                </button>
                              </div>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {v.mR ? (
                        <p id="mr11573" tabIndex={-1} role="status" style={st.callout}>
                          {v.mR}
                        </p>
                      ) : null}
                    </div>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.cnP} onClick={v.cnF} style={st.choice}>
                        {v.cnT}
                      </button>
                    </div>
                  </div>
                </div>
                {v.cnO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Every version stays on file</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("13%")}>
                              Version
                            </th>
                            <th scope="col" style={st.columnHead("22%")}>
                              Saved
                            </th>
                            <th scope="col" style={st.columnHead("29%")}>
                              Review
                            </th>
                            <th scope="col" style={st.columnHead("22%")}>
                              State now
                            </th>
                            <th scope="col" style={st.columnHead("14%")}>
                              Check code
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.vers ?? []).map((r: Values, i0: number) => (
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
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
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
                        <div style={st.strong14}>Every version stays on file</div>
                        <ul style={st.plainList}>
                          {(v.vers ?? []).map((r: Values, i0: number) => (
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
                                  <dt style={st.factLabel}>Review</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>State now</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Check code</dt>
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
                    {v.srO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Exact sources of version {v.rvN}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("46%")}>
                                  Cost or duty
                                </th>
                                <th scope="col" style={st.columnHead("20%")}>
                                  Source version
                                </th>
                                <th scope="col" style={st.columnHead("34%")}>
                                  Evidence
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.srcs ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Exact sources of version {v.rvN}</div>
                            <ul style={st.plainList}>
                              {(v.srcs ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Source version</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Evidence</dt>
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
                        <p style={st.smallMuted}>{v.srP}</p>
                      </>
                    ) : null}
                    {v.srN ? <p style={st.smallMuted}>{v.srN}</p> : null}
                  </>
                ) : null}
              </section>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What if permission for a file is withdrawn?</h3>
                    <span style={st.pill}>Rehearsal</span>
                  </div>
                  <p id="wd1573" tabIndex={-1} role="status" style={st.answer}>
                    {v.wdT}
                  </p>
                  <p style={st.smallMuted}>{v.wdP}</p>
                  {v.wdA ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.wdGo} style={st.button}>
                        Rehearse: withdraw permission for DOC-0602
                      </button>
                    </div>
                  ) : null}
                  {v.wdB ? (
                    <>
                      {v.aW?.no ? (
                        <>
                          <p style={st.small}>{v.aW?.t}</p>
                          <div style={st.row}>
                            <button type="button" onClick={v.aW?.sw} style={st.button}>
                              {v.aW?.b}
                            </button>
                          </div>
                        </>
                      ) : null}
                      {v.aW?.yes ? (
                        <>
                          <div role="group" aria-label="How to settle the October cost" style={st.wrap8}>
                            {(v.wds ?? []).map((o: Values, i0: number) => (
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
                          {v.err?.wx ? (
                            <p role="alert" id="e-wx1573" style={st.fieldError}>
                              {v.err?.wx}
                            </p>
                          ) : null}
                          <div style={st.row}>
                            <button type="button" onClick={v.wxGo} style={st.buttonPrimary}>
                              Use this choice (simulated)
                            </button>
                          </div>
                        </>
                      ) : null}
                    </>
                  ) : null}
                  {v.mW ? (
                    <p id="mw1573" tabIndex={-1} role="status" style={st.callout}>
                      {v.mW}
                    </p>
                  ) : null}
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What would the funder’s copy show?</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p id="cp1573" tabIndex={-1} role="status" style={st.answer}>
                    {v.cpT}
                  </p>
                  {v.cpA ? (
                    <>
                      {v.cpL && v.cpW ? (
                        <>
                          <h4 style={st.h14}>{v.cpW}</h4>
                          <ul style={st.plainListTight}>
                            {(v.cpH2 ?? []).map((x: Values, i0: number) => (
                              <li
                                key={i0}
                                style={{
                                  fontSize: "13px",
                                  lineHeight: "1.5",
                                  borderLeft: `3px solid ${x?.c}`,
                                  paddingLeft: "10px",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                <strong>{x?.t}</strong> {x?.w}
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : null}
                      {v.cpX ? (
                        <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                          {v.cpX}
                        </p>
                      ) : null}
                      {v.cpK ? (
                        <label style={st.checkRow}>
                          <input type="checkbox" checked={!!v.cs} onChange={v.setCs} style={st.checkbox} />
                          {v.cpKt}
                        </label>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.cvP} onClick={v.cvF} style={st.choice}>
                          {v.cvT}
                        </button>
                      </div>
                      {v.cvO ? (
                        <>
                          <p style={st.smallMuted}>{v.cpP}</p>
                          {v.cpL ? (
                            <div
                              style={{
                                border: "1px solid var(--ln)",
                                borderRadius: "8px",
                                padding: "12px",
                                display: "flex",
                                flexDirection: "column",
                                gap: "6px",
                                minWidth: "0",
                              }}
                            >
                              <h4 style={st.h14}>{v.cpH}</h4>
                              <ul
                                style={{
                                  listStyle: "none",
                                  margin: "0",
                                  padding: "0",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: "4px",
                                }}
                              >
                                {(v.cps ?? []).map((x: Values, i0: number) => (
                                  <li
                                    key={i0}
                                    style={{
                                      display: "flex",
                                      justifyContent: "space-between",
                                      gap: "12px",
                                      fontSize: "13px",
                                      lineHeight: "1.45",
                                    }}
                                  >
                                    <span style={{ minWidth: "0" }}>{x?.t}</span>
                                    <span className={css.num} style={{ fontWeight: "600", whiteSpace: "nowrap" }}>
                                      {x?.v}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                          <p style={st.tinyMutedText}>
                            Always left out: names of people, the supplier name, the bank reference, notes on disputed costs, and evidence
                            files.
                          </p>
                          <label style={st.fieldLabel}>
                            Test another list
                            <select value={v.ct} onChange={v.setCt} id="ct1573" style={st.input}>
                              <option value="no">No test</option>
                              <option value="a2">Also show Field analysts, October</option>
                              <option value="a18">Also show Model calibration, November</option>
                              <option value="n7">Leave out Cloud compute, October</option>
                              <option value="g7">Smallest group 7 instead of 5</option>
                              <option value="g2">Smallest group 2, show every line</option>
                              <option value="end">The policy has ended</option>
                            </select>
                          </label>
                          {v.ctT ? (
                            <p
                              id="ct11573"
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
                              {v.ctT}
                            </p>
                          ) : null}
                        </>
                      ) : null}
                    </>
                  ) : null}
                  {v.aC?.no ? (
                    <>
                      <p style={st.small}>{v.aC?.t}</p>
                      <div style={st.row}>
                        <button type="button" onClick={v.aC?.sw} style={st.button}>
                          {v.aC?.b}
                        </button>
                      </div>
                    </>
                  ) : null}
                  {v.aC?.yes ? (
                    <div style={st.row}>
                      {v.cbP ? (
                        <button type="button" onClick={v.cpGo} style={st.buttonPrimary}>
                          Prepare the copy (simulated)
                        </button>
                      ) : null}
                      {v.cbA ? (
                        <button type="button" onClick={v.coGo} style={st.buttonPrimary}>
                          Approve this exact copy
                        </button>
                      ) : null}
                      {v.cbH ? (
                        <button type="button" onClick={v.chGo} style={st.buttonPrimary}>
                          Mark as handed over by hand (simulated)
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {v.mC ? (
                    <p id="mc1573" tabIndex={-1} role="status" style={st.callout}>
                      {v.mC}
                    </p>
                  ) : null}
                  {v.ocL ? (
                    <>
                      <h4 style={st.h14}>Copies not handed over, kept</h4>
                      <ul style={st.plainListTight}>
                        {(v.ocs ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.disclosure}>
                            <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                              <span style={st.disclosureText}>
                                <span style={st.stackMin}>
                                  <span style={st.strong14}>{r?.t}</span>
                                  <span style={st.tinyMutedAny}>{r?.s}</span>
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
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What would stay open after a closeout?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="cl1573" tabIndex={-1} role="status" style={st.answer}>
                  {v.clT}
                </p>
                <p style={st.smallMuted}>
                  CLP-0002 is an exit archive for an award that runs to 31 May 2027. It ends no duty, returns no money and does not end the
                  award.
                </p>
                <div style={st.columns}>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>{v.rdH}</h4>
                    <ul style={st.plainListTight}>
                      {(v.rds ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            borderLeft: `3px solid ${x?.c}`,
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <strong>{x?.t}</strong> {x?.s}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>{v.xcH}</h4>
                    <ul style={st.plainListTight}>
                      {(v.xcs ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            borderLeft: `3px solid ${x?.c}`,
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.ctP} onClick={v.ctF} style={st.choice}>
                    {v.ctH}
                  </button>
                </div>
                {v.ctO ? (
                  <dl style={st.factList}>
                    {(v.ctD ?? []).map((d: Values, i0: number) => (
                      <div key={i0} style={st.factRow}>
                        <dt style={st.factLabel}>{d?.k}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {d?.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {v.pkP ? (
                  <>
                    {v.aP?.no ? (
                      <>
                        <p style={st.small}>{v.aP?.t}</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.aP?.sw} style={st.button}>
                            {v.aP?.b}
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.aP?.yes ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.pkGo} style={st.buttonPrimary}>
                          Prepare the archive (simulated)
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {v.pkA ? (
                  <>
                    {v.aP?.no ? (
                      <>
                        <p style={st.small}>{v.aP?.t}</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.aP?.sw} style={st.button}>
                            {v.aP?.b}
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.aP?.yes ? (
                      <>
                        <label style={st.checkRow}>
                          <input type="checkbox" checked={!!v.ak} onChange={v.setAk} style={st.checkbox} />
                          {v.akT}
                        </label>
                        {v.err?.ak ? (
                          <p role="alert" id="e-ak1573" style={st.fieldError}>
                            {v.err?.ak}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.paGo} style={st.buttonPrimary}>
                            Approve the archive (simulated)
                          </button>
                        </div>
                      </>
                    ) : null}
                  </>
                ) : null}
                {v.mP ? (
                  <p id="mp1573" tabIndex={-1} role="status" style={st.callout}>
                    {v.mP}
                  </p>
                ) : null}
                {v.pkL ? (
                  <>
                    <h4 style={st.h14}>Archive versions</h4>
                    <ul style={st.plainListTight}>
                      {(v.pks ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.disclosure}>
                          <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                            <span style={st.disclosureText}>
                              <span style={st.stackMin}>
                                <span style={st.strong14}>{r?.t}</span>
                                <span style={st.tinyMutedAny}>{r?.s}</span>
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
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1573" style={st.input}>
                  <option value="ao">A. Okafor, treasurer, owner and controller</option>
                  <option value="rl">R. Lindqvist, analyst, prepares</option>
                  <option value="mh">M. Haddad, reviewer</option>
                  <option value="jp">J. Park, read-only</option>
                </select>
              </label>
            </section>
            <div style={st.stack16min}>
              {v.noS ? (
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
                          <strong>Awarded, received, outstanding, eligible spend, unspent</strong>
                          <br />
                          documentedAward, evidencedReceipts, outstandingAward, eligibleExpenditure, unspentReceipts
                          <br />
                          <span style={st.muted}>
                            Demo data. The rule is on main as an offline reference (grant_award_reconciliation.py, eb048075c, checked on 24
                            Dec 2026). No screen, route or stored award uses it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Duties, evidence, review, extension</strong>
                          <br />
                          dueOn, ownerId, reviewerId, requiredEvidence
                          <br />
                          <span style={st.muted}>
                            Proposed: open pull request #1896, revision 6bab03412. It has due days but no time zone. Storage is proposed in
                            open pull request #1986, revision 99eea88a7. It does not allow a second schedule version once work has started,
                            and it counts days in UTC. Both checked on 24 Dec 2026.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Copy for one recipient, smallest group, refusal when a withheld figure could be worked out</strong>
                          <br />
                          minimumGroupSize, allowedFields
                          <br />
                          <span style={st.muted}>
                            Proposed: open pull request #1861, revision 9b7abcb60, checked on 24 Dec 2026. It has no report type for a
                            funder and checks one copy at a time. Counting the copies a recipient already has is proposed on this page only.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Cash and payroll</strong>
                          <br />
                          openingCash, minimumReserve, restricted
                          <br />
                          <span style={st.muted}>
                            CALC-0118 (demo). The rule that restricted money counts as 0 is on main as an offline reference
                            (project_funding_gap.py).
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            Plan to date, difference, disputed cost, same-invoice check, budget check for each category, period report for a
                            funder, exit archive, New York due time, holdback, own contribution
                          </strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed on this page only.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Check code</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Worked out on this page to show that content changed. It is not a security seal.</span>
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
            <h3 style={st.h18}>{v.tb?.next?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.next?.p}</p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              {v.tb?.next?.b}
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
            <h3 style={st.h18}>{v.tb?.empty?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.empty?.p}</p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              {v.tb?.empty?.b}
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
            <h3 style={st.h18}>{v.tb?.loading?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.loading?.p}</p>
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
            <h3 style={st.h18}>Nothing to show</h3>
          </div>
          <p style={st.lead}>There is nothing here that J. Park can open. Ask A. Okafor, who owns the project, about access.</p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimaryBase}>
              See the page as J. Park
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
            <h3 style={st.h18}>{v.tb?.stale?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.stale?.p}</p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              {v.tb?.stale?.b}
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
            <h3 style={st.h18}>{v.tb?.recovery?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.recovery?.p}</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              {v.tb?.recovery?.b}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1573() {
  return <IssueScreen issue={1573} screen={Screen} context={Context} view={View} />;
}
