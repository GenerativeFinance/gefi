"use client";
// #1578 Method-neutral multi-institution sharing decision
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1578.mjs";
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
        <div style={st.tinyNote}>{v.crumb}</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <p style={st.intro}>{v.h1P}</p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label="Current permissions" value={v.k1} note={v.k1s} />
          <Kpi label="Totals released" value={v.k2} note={v.k2s} />
          <Kpi label="Budget counter left" value={v.k3} note={v.k3s} />
          <Kpi label="Group needed" value={v.k4} note={v.k4s} />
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
              <p id="dn1578" tabIndex={-1} role="status" style={st.answer}>
                Your role, read-only, is not covered.
              </p>
              <p style={st.text}>To continue the review of this design, choose another person under Demo conditions.</p>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Can the three institutions share one more total?</h3>
                  <span style={st.pill}>Proposed, demo data</span>
                </div>
                <p id="hd1578" tabIndex={-1} role="status" style={st.answerLarge}>
                  No. Tidewater withdrew on 12 Dec 2026. A total of the two that are left would show each the other’s figure.
                </p>
                <p style={st.text}>{v.hdS}</p>
                <p style={st.smallMuted}>
                  A round is one joint calculation of one total. The coordinator is GeFi’s role that adds up the figures.
                </p>
                <p
                  style={{
                    margin: "0",
                    fontSize: "14px",
                    lineHeight: "1.5",
                    color: "var(--tx)",
                    overflowWrap: "anywhere",
                    fontWeight: "600",
                  }}
                >
                  {v.nxT}
                </p>
                {v.old ? (
                  <div
                    id="st1578"
                    tabIndex={-1}
                    role="alert"
                    style={{ border: "1px solid var(--wa)", borderRadius: "8px", padding: "12px", fontSize: "14px", lineHeight: "1.5" }}
                  >
                    {v.oldT}
                  </div>
                ) : null}
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>What each would give and learn, if a total of the two were made</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("26%")}>
                          Institution
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Stays there
                        </th>
                        <th scope="col" style={st.columnHead("17%")}>
                          Would leave
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Would learn
                        </th>
                        <th scope="col" style={st.columnHead("21%")}>
                          Permission
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.inst ?? []).map((r: Values, i0: number) => (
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
                            <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>What each would give and learn, if a total of the two were made</div>
                    <ul style={st.plainList}>
                      {(v.inst ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Stays there</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Would leave</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Would learn</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Permission</dt>
                              <dd className={css.num} style={st.factValue}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div style={st.row}>
                  {v.rdM ? (
                    <button type="button" onClick={v.rdGo} style={st.buttonPrimary}>
                      Read the permissions again (simulated)
                    </button>
                  ) : null}
                  {v.rdL ? (
                    <button type="button" onClick={v.rdGo} style={st.button}>
                      Read the permissions again (simulated)
                    </button>
                  ) : null}
                  <button type="button" id="hi1578" aria-expanded={v.hiP} onClick={v.hiF} style={st.choice}>
                    {v.hiT}
                  </button>
                </div>
                {v.mA ? (
                  <p id="ma1578" tabIndex={-1} role="status" style={st.callout}>
                    {v.mA}
                  </p>
                ) : null}
                {v.hiO ? (
                  <ol style={st.plainListTight}>
                    {(v.hist ?? []).map((x: Values, i0: number) => (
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
                        <strong>{x?.at} UTC.</strong> {x?.t}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which way of sharing would fit?</h3>
                  <span style={st.pill}>Proposed, none available</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center" }}>
                  <div style={{ flex: "1 1 300px", minWidth: "0" }}>
                    <p
                      id="ft1578"
                      tabIndex={-1}
                      role="status"
                      style={{
                        margin: "0",
                        fontSize: "15px",
                        lineHeight: "1.5",
                        color: "var(--tx)",
                        fontWeight: "400",
                        overflowWrap: "anywhere",
                      }}
                    >
                      <strong style={{ color: v.fC }}>{v.fT}</strong> {v.fD}
                    </p>
                  </div>
                  <button type="button" id="qs1578" aria-expanded={v.qsP} onClick={v.qsF} style={st.choice}>
                    {v.qsT}
                  </button>
                </div>
                {v.qsO ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Is one combined figure needed?
                      <select value={v.q1} onChange={v.setQ1} id="qa1578" style={st.input}>
                        <option value="yes">Yes, as in UC-03</option>
                        <option value="no">No, own results are enough</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      May the coordinator see each figure?
                      <select value={v.q2} onChange={v.setQ2} id="qb1578" style={st.input}>
                        <option value="yes">Yes, as the scope says</option>
                        <option value="no">No</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Institutions with permission
                      <select value={v.q3} onChange={v.setQ3} id="qc1578" style={st.input}>
                        <option value="1">1</option>
                        <option value="2">2, as today</option>
                        <option value="3">3, if one joins</option>
                      </select>
                    </label>
                  </div>
                ) : null}
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Three ways side by side</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("17%")} />
                        <th scope="col" style={st.columnHead("28%")}>
                          Minimal total
                        </th>
                        <th scope="col" style={st.columnHead("27%")}>
                          Calculated by the institution
                        </th>
                        <th scope="col" style={st.columnHead("28%")}>
                          Federated round
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.ways ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cell}>
                            <span style={{ color: r?.col, fontWeight: r?.w }}>{r?.b}</span>
                          </td>
                          <td className={css.num} style={st.cell}>
                            <span style={{ color: r?.col, fontWeight: r?.w }}>{r?.c}</span>
                          </td>
                          <td className={css.num} style={st.cell}>
                            <span style={{ color: r?.col, fontWeight: r?.w }}>{r?.d}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Three ways side by side</div>
                    <ul style={st.plainList}>
                      {(v.ways ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Minimal total</dt>
                              <dd className={css.num} style={st.factValue}>
                                <span style={{ color: r?.col, fontWeight: r?.w }}>{r?.b}</span>
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Calculated by the institution</dt>
                              <dd className={css.num} style={st.factValue}>
                                <span style={{ color: r?.col, fontWeight: r?.w }}>{r?.c}</span>
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Federated round</dt>
                              <dd className={css.num} style={st.factValue}>
                                <span style={{ color: r?.col, fontWeight: r?.w }}>{r?.d}</span>
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center" }}>
                  <div style={{ flex: "1 1 300px", minWidth: "0" }}>
                    <p style={st.smallMuted}>
                      Zero-knowledge machine learning: one optional way to show that a calculation was done as agreed. Unavailable, and not
                      needed for this use case.
                    </p>
                  </div>
                  <button type="button" id="wm1578" aria-expanded={v.wmP} onClick={v.wmF} style={st.choice}>
                    {v.wmT}
                  </button>
                </div>
                {v.wmO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Basis, costs and guarantees</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("17%")} />
                            <th scope="col" style={st.columnHead("28%")}>
                              Minimal total
                            </th>
                            <th scope="col" style={st.columnHead("27%")}>
                              Calculated by the institution
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              Federated round
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.wayM ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Basis, costs and guarantees</div>
                        <ul style={st.plainList}>
                          {(v.wayM ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Minimal total</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Calculated by the institution</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Federated round</dt>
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
                  <h3 style={st.h15}>Why are two too few?</h3>
                  <span style={st.pill}>Rehearsal, made-up figures</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                    gap: "12px",
                    alignItems: "stretch",
                  }}
                >
                  <div
                    style={{
                      border: "1px solid var(--ln)",
                      borderTop: "4px solid var(--bad)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      minWidth: "0",
                    }}
                  >
                    <h4 style={st.h14}>A total of two gives a figure away</h4>
                    <div style={{ display: "flex", border: "1px solid var(--control-border)", borderRadius: "8px", overflow: "hidden" }}>
                      <div
                        style={{
                          flex: "0 0 50%",
                          boxSizing: "border-box",
                          minWidth: "0",
                          background: "var(--prit)",
                          color: "var(--bg)",
                          padding: "10px",
                          fontSize: "13px",
                          lineHeight: "1.35",
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        Northwind’s own figure
                      </div>
                      <div
                        style={{
                          flex: "0 0 50%",
                          boxSizing: "border-box",
                          minWidth: "0",
                          background: "var(--bad)",
                          color: "var(--bg)",
                          padding: "10px",
                          fontSize: "13px",
                          lineHeight: "1.35",
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        What is left is Fjord’s figure
                      </div>
                    </div>
                    <p style={st.smallMuted}>
                      Northwind takes off its own figure and sees what Fjord reported. Fjord can do the same. So no amount is shown here.
                    </p>
                  </div>
                  <div
                    style={{
                      border: "1px solid var(--ln)",
                      borderTop: "4px solid var(--prit)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      minWidth: "0",
                    }}
                  >
                    <h4 style={st.h14}>A total of three, as in the rehearsal</h4>
                    <div style={{ display: "flex", border: "1px solid var(--control-border)", borderRadius: "8px", overflow: "hidden" }}>
                      <div
                        style={{
                          flex: `0 0 ${v.oW}`,
                          boxSizing: "border-box",
                          minWidth: "0",
                          background: "var(--prit)",
                          color: "var(--bg)",
                          padding: "10px",
                          fontSize: "13px",
                          lineHeight: "1.35",
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        Northwind <span className={css.num}>{v.ow}</span>
                      </div>
                      <div
                        style={{
                          boxSizing: "border-box",
                          minWidth: "0",
                          background: "transparent",
                          color: "var(--tx)",
                          padding: "10px",
                          fontSize: "13px",
                          lineHeight: "1.35",
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                          flex: "1 1 0",
                        }}
                      >
                        Fjord and Tidewater together <span className={css.num}>{v.ot}</span>
                      </div>
                    </div>
                    <p style={st.smallMuted}>
                      Northwind can work out only the sum of the others. But two institutions that compare notes can work out the third
                      figure.
                    </p>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What does a withdrawal change?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="wd1578" tabIndex={-1} role="status" style={st.answer}>
                  It stops new totals. It does not undo a released one.
                </p>
                <p style={st.small}>
                  {v.wdT} The October total and its charge stay, with what Tidewater’s figure added. {v.keepT}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <p style={st.smallMuted}>
                      Tests with the three invented institutions. Each starts after the rehearsal and changes nothing above.
                    </p>
                    <div role="group" aria-label="Test to show" style={st.wrap8}>
                      {(v.css ?? []).map((o: Values, i0: number) => (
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
                    <label style={st.fieldLabel}>
                      All 16 tests
                      <select value={v.cs} onChange={v.setCs} id="cs1578" style={st.input}>
                        <option value="before">Withdrawn before the round, old group of three</option>
                        <option value="two">Two institutions only</option>
                        <option value="lower">Group of three, but two would be enough</option>
                        <option value="opened">Withdrawn after the round opened</option>
                        <option value="dropout">One institution never delivers</option>
                        <option value="repeat">The same delivery arrives twice</option>
                        <option value="changed">A second delivery with other content</option>
                        <option value="late">A delivery signed five minutes ago or more</option>
                        <option value="version">Another version of the calculation</option>
                        <option value="preparing">Withdrawn while the total is prepared</option>
                        <option value="publishing">Withdrawn while the total is released</option>
                        <option value="after">Withdrawn after the release, then asked again</option>
                        <option value="budget">A third round when 0.2 is left</option>
                        <option value="waiting">A third round while the second is still open</option>
                        <option value="unchecked">No check of the calculation, as in GeFi today</option>
                        <option value="simulated">A simulated check is offered as real</option>
                      </select>
                    </label>
                  </div>
                  <div style={st.boxStrong}>
                    <p style={st.smallMuted}>{v.cS}</p>
                    <p
                      id="ch1578"
                      tabIndex={-1}
                      role="status"
                      style={{ margin: "0", fontSize: "16px", lineHeight: "1.5", color: v.cC, fontWeight: "600", overflowWrap: "anywhere" }}
                    >
                      {v.cH}
                    </p>
                    <p style={st.text}>{v.cD}</p>
                    <div
                      aria-hidden="true"
                      style={{ display: "flex", border: "1px solid var(--control-border)", borderRadius: "6px", overflow: "hidden" }}
                    >
                      {(v.bar ?? []).map((x: Values, i0: number) => (
                        <div
                          key={i0}
                          className={css.num}
                          style={{
                            boxSizing: "border-box",
                            width: x?.w,
                            background: x?.f,
                            color: x?.c,
                            fontSize: "12px",
                            fontWeight: "600",
                            lineHeight: "24px",
                            padding: "0 8px",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                          }}
                        >
                          {x?.t}
                        </div>
                      ))}
                    </div>
                    <p style={st.small}>
                      {v.barT} {v.cL}
                      {v.cK}
                    </p>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What is kept of the rehearsal, and what may be shown?</h3>
                  <span style={st.pill}>Rules proposed</span>
                </div>
                <p id="kp1578" tabIndex={-1} role="status" style={st.answer}>
                  One total for October 2026: {v.to_}. It counts once.
                </p>
                <p style={st.small}>The rehearsal used made-up figures. No institution sent anything.</p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Evidence that may leave, and nothing else</h4>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                        gap: "12px",
                        alignItems: "start",
                      }}
                    >
                      <dl style={st.factList}>
                        {(v.evA ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={{ flex: "0 0 74px", color: "var(--mu)" }}>{d?.k}</dt>
                            <dd className={css.num} style={{ margin: "0", flex: "1 1 80px", minWidth: "0", overflowWrap: "anywhere" }}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <dl style={st.factList}>
                        {(v.evB ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={{ flex: "0 0 74px", color: "var(--mu)" }}>{d?.k}</dt>
                            <dd className={css.num} style={{ margin: "0", flex: "1 1 80px", minWidth: "0", overflowWrap: "anywhere" }}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    <dl style={st.factList}>
                      {(v.evC ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={{ flex: "0 0 74px", color: "var(--mu)" }}>{d?.k}</dt>
                          <dd className={css.num} style={{ margin: "0", flex: "1 1 80px", minWidth: "0", overflowWrap: "anywhere" }}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <div style={st.row}>
                      <button type="button" id="lm1578" aria-expanded={v.lmP} onClick={v.lmF} style={st.choice}>
                        {v.lmT}
                      </button>
                    </div>
                    {v.lmO ? (
                      <>
                        <ul style={st.plainListTight}>
                          {(v.lim ?? []).map((x: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{ fontSize: "13px", lineHeight: "1.5", borderLeft: "3px solid var(--wa)", paddingLeft: "10px" }}
                            >
                              {x?.t}
                            </li>
                          ))}
                        </ul>
                        <label style={st.fieldLabel}>
                          Try a change
                          <select value={v.ev} onChange={v.setEv} id="ev1578" style={st.input}>
                            <option value="none">Nothing added, as shown</option>
                            <option value="own">Add Northwind’s own figure</option>
                            <option value="pos">Add positions</option>
                            <option value="time">Add delivery times</option>
                            <option value="cents">Show the total with cents</option>
                            <option value="small">Use a total of two</option>
                            <option value="nolim">Leave out the limits</option>
                          </select>
                        </label>
                        <p
                          id="et1578"
                          tabIndex={-1}
                          role="status"
                          style={{
                            margin: "0",
                            fontSize: "13px",
                            lineHeight: "1.5",
                            color: v.eC,
                            fontWeight: "600",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.eT}
                        </p>
                      </>
                    ) : null}
                  </div>
                  <div style={st.stack12min}>
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>One total for each month-end, for one fixed group</h4>
                      <label style={st.fieldLabel}>
                        Ask for a total
                        <select value={v.mo} onChange={v.setMo} id="mo1578" style={st.input}>
                          <option value="again">October 2026 again, same group</option>
                          <option value="other">October 2026 again, new third institution</option>
                          <option value="pair">November 2026, Northwind and Fjord</option>
                          <option value="next">November 2026, with a new third institution</option>
                        </select>
                      </label>
                      <p
                        id="mt1578"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "14px",
                          lineHeight: "1.5",
                          color: v.mC,
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.mT}
                      </p>
                      <p style={st.small}>{v.mD_}</p>
                    </div>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="se1578" style={st.buttonHeld}>
                        ⊘ Share the evidence
                      </button>
                      <p
                        id="se1578"
                        style={{ margin: "0", flex: "1 1 200px", minWidth: "0", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}
                      >
                        Sharing is unavailable. It would go only to the institutions of the group. Nothing leaves now.
                      </p>
                    </div>
                  </div>
                </div>
                <p style={st.smallMuted}>
                  Payment for taking part is a separate matter (#90). Activity never shows what a contribution was worth, so no score is
                  shown.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Who still has to sign or approve?</h3>
                  <span style={st.pill}>Proposed, not in the product</span>
                </div>
                <p id="gt1578" tabIndex={-1} role="status" style={st.answer}>
                  {v.gT}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Way of sharing
                    <select value={v.gr} onChange={v.setGr} id="gr1578" style={st.input}>
                      <option value="minimal">Minimal total</option>
                      <option value="customer">Calculated by the institution</option>
                      <option value="federated">Federated round</option>
                    </select>
                  </label>
                  {v.thY ? (
                    <label style={st.checkRow}>
                      <input type="checkbox" checked={!!v.th} onChange={v.setTh} style={st.checkbox} />
                      Suppose a third institution joins and all sign
                    </label>
                  ) : null}
                </div>
                <p style={st.small}>
                  {v.gS} {v.sgT}
                </p>
                {v.thY ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                      gap: "12px",
                      alignItems: "stretch",
                    }}
                  >
                    {(v.sgn ?? []).map((x: Values, i0: number) => (
                      <div
                        key={i0}
                        style={{
                          border: "1px solid var(--ln)",
                          borderLeft: `4px solid ${x?.c}`,
                          borderRadius: "8px",
                          padding: "10px 12px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px",
                          minWidth: "0",
                        }}
                      >
                        <span style={st.tinyNote}>{x?.t}</span>
                        <strong style={{ fontSize: "14px" }}>{x?.s}</strong>
                      </div>
                    ))}
                  </div>
                ) : null}
                <h4 style={st.h14}>Missing, and who supplies it</h4>
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: "10px 16px",
                  }}
                >
                  {(v.miss ?? []).map((x: Values, i0: number) => (
                    <li key={i0} style={{ fontSize: "13px", lineHeight: "1.45", borderLeft: "3px solid var(--bad)", paddingLeft: "10px" }}>
                      <strong>{x?.t}</strong>
                      <br />
                      <span style={st.muted}>{x?.d}</span>
                    </li>
                  ))}
                </ul>
                <div style={st.row}>
                  <button type="button" id="gm1578" aria-expanded={v.gmP} onClick={v.gmF} style={st.choice}>
                    {v.gmT}
                  </button>
                  <button type="button" id="nb1578" aria-expanded={v.nbP} onClick={v.nbF} style={st.choice}>
                    {v.nbT}
                  </button>
                  <button type="button" aria-disabled="true" aria-describedby="sr1578" style={st.buttonHeld}>
                    ⊘ Start a round
                  </button>
                </div>
                <p id="sr1578" style={st.tinyMuted}>
                  Starting a round is unavailable and outside the pilot. The hold stands, and a decision on this page never starts one.
                </p>
                {v.gmO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>All 12 conditions</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("36%")}>
                              Condition
                            </th>
                            <th scope="col" style={st.columnHead("16%")}>
                              State
                            </th>
                            <th scope="col" style={st.columnHead("48%")}>
                              Reason
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.all ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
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
                        <div style={st.strong14}>All 12 conditions</div>
                        <ul style={st.plainList}>
                          {(v.all ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>State</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Reason</dt>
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
                {v.nbO ? (
                  <ul style={st.bulletList}>
                    <li>
                      All members of a round must belong to one organisation. Separate institutions cannot take part. The demo shows them as
                      if they could.
                    </li>
                    <li>There is no way to enrol or withdraw an institution, or to record its permission.</li>
                    <li>A withdrawal keeps the earlier delivery. Whether that is acceptable is an open question.</li>
                    <li>A held amount stays held after a stopped round. Nothing frees it.</li>
                    <li>The budget counts for one model only. The same data in another model is not added up.</li>
                  </ul>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What should happen with this use case?</h3>
                  <span style={st.pill}>Proposed, simulated here</span>
                </div>
                <p id="dq1578" tabIndex={-1} role="status" style={st.answer}>
                  {v.dqT}
                </p>
                {v.rcY ? (
                  <div
                    style={{
                      borderLeft: "3px solid var(--prit)",
                      paddingLeft: "10px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                    }}
                  >
                    <span
                      className={css.num}
                      style={{ fontSize: "14px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                    >
                      {v.rcT}
                    </span>
                    <p style={st.small}>{v.rcD}</p>
                  </div>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                        gap: "12px",
                        alignItems: "stretch",
                      }}
                    >
                      {(v.parts ?? []).map((x: Values, i0: number) => (
                        <div
                          key={i0}
                          style={{
                            border: "1px solid var(--ln)",
                            borderLeft: `4px solid ${x?.c}`,
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "4px",
                            minWidth: "0",
                          }}
                        >
                          <span style={st.tinyNote}>{x?.t}</span>
                          <strong style={{ fontSize: "15px" }}>{x?.s}</strong>
                          <span style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>{x?.d}</span>
                        </div>
                      ))}
                    </div>
                    <p style={st.smallMuted}>
                      If the two parts differ, the stricter one counts: {v.pdT}. A new version of the comparison ends both parts.
                    </p>
                  </div>
                  <div style={st.stack12min}>
                    {v.isL ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>The comparison RC-003, as R. Lindqvist</h4>
                        <label style={st.fieldLabel}>
                          Way of sharing
                          <select value={v.rt} onChange={v.setRt} id="rt1578" style={st.input}>
                            <option value="minimal">Minimal total</option>
                            <option value="customer">Calculated by the institution</option>
                            <option value="federated">Federated round</option>
                          </select>
                        </label>
                        <label style={st.fieldStack}>
                          {v.wyT}
                          <textarea
                            id="wy1578"
                            rows={2}
                            maxLength={2000}
                            value={v.wy}
                            onChange={v.setWy}
                            aria-invalid={v.inv?.err?.why}
                            aria-describedby="e-wy1578"
                            style={st.textarea}
                          />
                        </label>
                        {v.err?.why ? (
                          <p role="alert" id="e-wy1578" style={st.fieldError}>
                            {v.err?.why}
                          </p>
                        ) : null}
                        {v.wyN ? <p style={st.small}>Each way needs its own reason. Write one for this way.</p> : null}
                        {v.svW ? <p style={st.small}>Saving a new version ends the recorded decision.</p> : null}
                        <div style={st.row}>
                          {v.svM ? (
                            <button type="button" onClick={v.svGo} style={st.buttonPrimary}>
                              {v.svT}
                            </button>
                          ) : null}
                          {v.svL ? (
                            <button type="button" onClick={v.svGo} style={st.button}>
                              {v.svT}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                    {v.stL ? (
                      <div style={st.boxStrong}>
                        <p style={st.small}>{v.stT}</p>
                      </div>
                    ) : null}
                    {v.noC ? (
                      <div style={st.boxStrong}>
                        <p style={st.small}>Only R. Lindqvist prepares the comparison.</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.goL} style={st.button}>
                            Continue as R. Lindqvist (demo)
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.mOld ? (
                      <div style={st.boxStrong}>
                        <p style={st.small}>
                          The permissions were read more than 24 hours ago. Read them again in the first card, then decide.
                        </p>
                      </div>
                    ) : null}
                    {v.mine ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Your part, as {v.dMe}</h4>
                        <div id="gch1578" tabIndex={-1}>
                          <div role="group" aria-label="Your choice" style={st.wrap8}>
                            {(v.cho ?? []).map((o: Values, i0: number) => (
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
                        {v.err?.ch ? (
                          <p role="alert" id="e-ch_1578" style={st.fieldError}>
                            {v.err?.ch}
                          </p>
                        ) : null}
                        {v.choT ? <p style={st.small}>{v.choT}</p> : null}
                        <label style={st.fieldStack}>
                          Reason, kept with the decision
                          <textarea
                            id="rs1578"
                            rows={2}
                            maxLength={2000}
                            value={v.rs}
                            onChange={v.setRs}
                            aria-invalid={v.inv?.err?.rs}
                            aria-describedby="e-rs1578"
                            style={st.textarea}
                          />
                        </label>
                        {v.err?.rs ? (
                          <p role="alert" id="e-rs1578" style={st.fieldError}>
                            {v.err?.rs}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          {v.dM ? (
                            <button type="button" onClick={v.dcGo} style={st.buttonPrimary}>
                              Record my part (simulated)
                            </button>
                          ) : null}
                          {v.dL ? (
                            <button type="button" onClick={v.dcGo} style={st.button}>
                              Record my part (simulated)
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                    {v.notM ? (
                      <div style={st.boxStrong}>
                        <p style={st.small}>M. Haddad decides the risk part and A. Okafor the owner part.</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.goH} style={st.button}>
                            Decide as M. Haddad
                          </button>
                          <button type="button" onClick={v.goO} style={st.button}>
                            Decide as A. Okafor
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.mD ? (
                      <p id="md1578" tabIndex={-1} role="status" style={st.callout}>
                        {v.mD}
                      </p>
                    ) : null}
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
                <select value={v.who} onChange={v.setWho} id="who1578" style={st.input}>
                  <option value="L">R. Lindqvist, analyst</option>
                  <option value="H">M. Haddad, reviewer</option>
                  <option value="O">A. Okafor, treasurer and owner</option>
                  <option value="W">T. Weber, independent validator</option>
                  <option value="P">J. Park, read-only</option>
                </select>
              </label>
            </section>
            <div style={st.stack16min}>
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
                          <strong>Permissions, scope and history</strong>
                          <br />
                          permission.state, scope.version
                          <br />
                          <span style={st.muted}>
                            Fictional demo data. Fjord’s and Tidewater’s records are not known to GeFi. SCOPE-03 and permission records
                            exist nowhere in GeFi. The limit of 24 hours for a reading is a demo choice.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Source of Northwind’s figure</strong>
                          <br />
                          source.version
                          <br />
                          <span style={st.muted}>
                            DS-086 version 1, made-up month-end positions of 31 Oct 2026, saved 10 Nov 2026. Stress A, version 1 (demo).
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Fixed group, deliveries, refusals, held and used amounts</strong>
                          <br />
                          rounds, reservations, releases
                          <br />
                          <span style={st.muted}>
                            Server rules with tests on main, a81d26931, checked on 24 Dec 2026. No screen uses them and nothing is hosted.
                            The counter values 1.0 and 0.4 are demo values.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Total and receipt of the rehearsal</strong>
                          <br />
                          release.total, release.receipt
                          <br />
                          <span style={st.muted}>
                            Calculated on this page from made-up figures, rounded once to whole dollars. The receipt is a demo fingerprint
                            and no security function.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Three ways compared, tests of a withdrawal</strong>
                          <br />
                          None in the product
                          <br />
                          <span style={st.muted}>
                            #1948, on main since 25 Dec 2026, revision 10461a935, checked on 24 Dec 2026: tests and one
                            document. It allows a total of two with a warning. This page follows the owner’s rule: at least
                            three institutions in a combined result.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Budget PB-03</strong>
                          <br />
                          budget.total, budget.perRound
                          <br />
                          <span style={st.muted}>
                            Demo. Reviewed on 20 Nov 2026 by T. Weber for noise added to the total. Nothing adds that noise, so it is
                            reviewed but not in force. Differential privacy is not configured.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>One total for each month-end, evidence check, conditions, comparison, decision</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed by this board only.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Costs and lawful basis</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Nobody has measured, quoted or confirmed them. The issue comment of 23 Dec 2026 says the same, checked on 24 Dec
                            2026.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Whether federated work waits until buyers ask</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>Decided by the owner on 25 Dec 2026 (#1257, row 6): it waits for a group of institutions backed by a buyer. Counsel has not reviewed this.</span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
              {v.ok ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? <p style={st.smallMuted}>Nothing yet. Readings, comparisons and decisions are listed here.</p> : null}
                  <ul style={st.bulletList}>
                    {(v.log ?? []).map((l: Values, i0: number) => (
                      <li key={i0} className={css.num} style={st.anywhere}>
                        {l?.t}
                      </li>
                    ))}
                  </ul>
                </section>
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
            <h3 style={st.h18}>RC-003 version 1 saved, no decision yet</h3>
          </div>
          <p style={st.lead}>
            Simulated: R. Lindqvist saved the comparison. It says that the minimal total is enough once three institutions have a current
            permission. Next, M. Haddad and A. Okafor each decide. No round has started. This is an example. The button resets the demo and
            loads this step as M. Haddad.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Decide as M. Haddad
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
            <h3 style={st.h18}>No approved sharing use case</h3>
          </div>
          <p style={st.lead}>
            Nobody has approved a use case, and the hold stands. UC-03 is only a proposal. The comparison can be prepared, but sharing
            cannot start. The button resets the demo and shows what is still missing.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See what is missing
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
            <h3 style={st.h18}>Reading the permissions</h3>
          </div>
          <p style={st.lead}>
            Three permissions, scope version 1 and budget PB-03 are being read. No answer is shown before that is finished. This is an
            example. It changes nothing in the demo.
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
            <h3 style={st.h18}>Nothing to show</h3>
          </div>
          <p style={st.lead}>
            Your role, read-only, is not covered. This is an example. The button resets the demo and continues as J. Park.
          </p>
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
            <h3 style={st.h18}>The reading of the permissions is too old</h3>
          </div>
          <p style={st.lead}>
            They were last read on 13 Dec 2026, 08:00 UTC. That is 51 hours ago at the demo clock, and the limit is 24 hours. Another
            institution may have withdrawn since. This is an example. The button resets the demo and loads this old reading as M. Haddad.
            Read the permissions again there.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the old reading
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
            <h3 style={st.h18}>A test round cannot finish</h3>
          </div>
          <p style={st.lead}>
            In this test Tidewater withdraws after a second round has opened. The round does not go on with two, and 0.4 of the budget stays
            held. The October total is unchanged. A new round would need a third institution and version 2 of the scope. The button resets
            the demo and loads this test.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the test
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1578() {
  return <IssueScreen issue={1578} screen={Screen} context={Context} view={View} />;
}
