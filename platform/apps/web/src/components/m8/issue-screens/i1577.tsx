"use client";
// #1577 Hosted result vs imported receipt comparison
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1577.mjs";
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
          <Kpi label="Hosted result, closing cash" value={v.k1} note="RUN-2291, demo data" />
          <Kpi label="Receipt RCI-0012" value={v.k2} note="No field for an amount" />
          <Kpi label="Properties checked" value={v.k3} note={v.k3s} />
          <Kpi label="Receipt usable until" value={v.k4} note={v.k4s} />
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
              <p id="dn1577" tabIndex={-1} role="status" style={st.answer}>
                Your role, read-only, is not covered.
              </p>
              <p style={st.text}>To continue the review of this design, choose another person under Demo conditions.</p>
            </section>
          ) : null}
          {v.emp ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Is there a receipt to compare with RUN-2291?</h3>
                <span style={st.pill}>Empty example</span>
              </div>
              <p id="em1577" tabIndex={-1} role="status" style={st.answer}>
                No receipt has come in, so no comparison is made.
              </p>
              <p style={st.text}>
                RUN-2291 can be read on its own. Its closing cash is {v.k1}, demo data. Without a receipt, nothing is known about a
                calculation at Northwind. Nothing is counted as passed or failed.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.emGo} style={st.button}>
                  Go back to receipt RCI-0012
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is this receipt enough to rely on a result GeFi did not calculate?</h3>
                  <span style={st.pill}>Demo data, check proposed</span>
                </div>
                <p id="hd1577" tabIndex={-1} role="status" style={st.answerLarge}>
                  Not on its own.
                </p>
                <p style={st.text}>
                  Northwind signed the same input and output as RUN-2291. But nothing shows that the calculation ran there, or that the
                  input was complete. A receipt never counts as a GeFi calculation, and the route for such results is off.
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
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                    gap: "12px",
                    alignItems: "stretch",
                  }}
                >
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
                    <h4 style={st.h14}>What the receipt shows</h4>
                    <ul style={st.bulletList}>
                      <li>A key that GeFi has on file for Northwind signed it.</li>
                      <li>The content was not changed after signing.</li>
                      <li>Input and output have the same fingerprints as RUN-2291.</li>
                    </ul>
                  </div>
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
                    <h4 style={st.h14}>What it does not show</h4>
                    <ul style={st.bulletList}>
                      <li>That the calculation really ran, or where.</li>
                      <li>That the input was complete.</li>
                      <li>Any amount. A receipt has no field for one. The amount above is GeFi’s own.</li>
                    </ul>
                  </div>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Property by property, hosted result and receipt side by side</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("27%")}>
                          Property
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          Hosted RUN-2291
                        </th>
                        <th scope="col" style={st.columnHead("34%")}>
                          Receipt RCI-0012
                        </th>
                        <th scope="col" style={st.columnHead("15%")}>
                          Result
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.props ?? []).map((r: Values, i0: number) => (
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
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Property by property, hosted result and receipt side by side</div>
                    <ul style={st.plainList}>
                      {(v.props ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Hosted RUN-2291</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Receipt RCI-0012</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Result</dt>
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
                <p style={st.smallMuted}>
                  The input is the six assumptions of ASM-0007 v4. A software image is the packaged program. Hardware attestation means a
                  statement by the computer itself about what it ran.
                </p>
                <p style={st.smallMuted}>
                  A fingerprint is a short code that changes when the content changes. It can only be compared because GeFi already has
                  RUN-2291. For a calculation GeFi never did, there would be nothing to compare.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What does the signature say?</h3>
                  <span style={st.pill}>Proposed, demo signature</span>
                </div>
                <p id="sg1577" tabIndex={-1} role="status" style={st.answer}>
                  It says who signed, not whether the statement is true.
                </p>
                <p style={st.text}>
                  The time of signing is also Northwind’s own statement. No independent clock confirms it. On this page the signature is a
                  demo function that anyone could copy, so it protects nothing.
                </p>
                <h4 style={st.h14}>Three kinds of evidence, strongest first</h4>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                    gap: "12px",
                    alignItems: "stretch",
                  }}
                >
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
                    <h4 style={st.h14}>1. Hosted result</h4>
                    <p style={st.smallMuted}>
                      GeFi ran the calculation and stored its input and output. RUN-2291 stands for this here, but it is demo data.
                    </p>
                  </div>
                  <div
                    style={{
                      border: "1px solid var(--ln)",
                      borderTop: "4px solid var(--wa)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      minWidth: "0",
                    }}
                  >
                    <h4 style={st.h14}>2. Signed receipt</h4>
                    <p style={st.smallMuted}>
                      Someone else ran it and signed the fingerprints with a key GeFi had approved. <strong>RCI-0012 is here.</strong> It
                      never moves up.
                    </p>
                  </div>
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
                    <h4 style={st.h14}>3. Own statement</h4>
                    <p style={st.smallMuted}>Someone only states the result. Nothing shows who, or what was run. It supports nothing.</p>
                  </div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center" }}>
                  <div style={{ flex: "1 1 300px", minWidth: "0" }}>
                    <p style={st.smallMuted}>
                      RCI-0012 was signed while KH-3 was valid. A key that ends later does not harm it. A key that is withdrawn does.
                    </p>
                  </div>
                  <button type="button" id="ky1577" aria-expanded={v.kyP} onClick={v.kyF} style={st.choice}>
                    {v.kyT}
                  </button>
                </div>
                {v.kyO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Northwind’s signing keys, history revision 3</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("12%")}>
                              Key
                            </th>
                            <th scope="col" style={st.columnHead("36%")}>
                              Valid
                            </th>
                            <th scope="col" style={st.columnHead("32%")}>
                              State on 15 Dec 2026
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Approved by
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.keys ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.b}
                              </td>
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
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
                        <div style={st.strong14}>Northwind’s signing keys, history revision 3</div>
                        <ul style={st.plainList}>
                          {(v.keys ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Valid</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>State on 15 Dec 2026</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Approved by</dt>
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
                  <h3 style={st.h15}>What if the receipt ends, is withdrawn, changes or names another version?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <div role="group" aria-label="Example to test" style={st.wrap8}>
                  {(v.exs ?? []).map((o: Values, i0: number) => (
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
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <label style={st.fieldLabel}>
                      All 22 examples
                      <select value={v.ex} onChange={v.setEx} id="ex1577" style={st.input}>
                        <option value="same">Sent again, unchanged</option>
                        <option value="stale">Checked after 14 days</option>
                        <option value="expired">Checked after its end date</option>
                        <option value="wd">Key withdrawn later</option>
                        <option value="edited">Changed after signing</option>
                        <option value="version">Another version stated</option>
                        <option value="reused">Same number, other content</option>
                        <option value="unsigned">No signature</option>
                        <option value="lastFresh">Checked at the last usable moment</option>
                        <option value="early">Checked before the signing time</option>
                        <option value="output">Signed with another output</option>
                        <option value="input">Signed with another input</option>
                        <option value="image">Another software image</option>
                        <option value="ended">Signed with a key that had ended</option>
                        <option value="revoked">Signed with a withdrawn key</option>
                        <option value="waiting">Signed with a key not yet approved</option>
                        <option value="unknown">Signed with an unknown key</option>
                        <option value="operator">Another operator named</option>
                        <option value="scope">Made for another project</option>
                        <option value="origin">Origin missing</option>
                        <option value="ledger">A ledger row was added</option>
                        <option value="typed">A ledger line among the declared gaps</option>
                      </select>
                    </label>
                    <p style={st.text}>{v.exG}</p>
                    <p style={st.smallMuted}>
                      A test only. It changes nothing on record. T. Weber’s check of 10 Dec 2026 stays readable whatever comes later.
                    </p>
                    <div style={st.row}>
                      <button type="button" id="pr_1577" aria-expanded={v.pr_P} onClick={v.pr_F} style={st.choice}>
                        {v.pr_T}
                      </button>
                    </div>
                  </div>
                  <div style={st.boxStrong}>
                    <p
                      id="xh1577"
                      tabIndex={-1}
                      role="status"
                      style={{
                        margin: "0",
                        fontSize: "16px",
                        lineHeight: "1.5",
                        color: v.exC,
                        fontWeight: "600",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.exH}
                    </p>
                    <p style={st.text}>{v.exN}</p>
                    {v.exX ? <p style={st.small}>{v.exX}</p> : null}
                    <p style={st.smallMuted}>{v.exW}</p>
                    <p style={st.smallMuted}>Failure log: {v.exL}</p>
                  </div>
                </div>
                {v.pr_O ? (
                  <ul
                    aria-label="Each property in this example"
                    style={{
                      listStyle: "none",
                      margin: "0",
                      padding: "0",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                      gap: "6px 16px",
                    }}
                  >
                    {(v.steps ?? []).map((x: Values, i0: number) => (
                      <li key={i0} style={{ fontSize: "13px", lineHeight: "1.45", borderLeft: `3px solid ${x?.c}`, paddingLeft: "10px" }}>
                        {x?.n}: <strong style={{ color: x?.c }}>{x?.t}</strong>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Would another computer give the same result?</h3>
                  <span style={st.pill}>Rerun proposed, runs invented</span>
                </div>
                <p
                  id="ct1577"
                  tabIndex={-1}
                  role="status"
                  style={{ margin: "0", fontSize: "16px", lineHeight: "1.5", color: v.cC, fontWeight: "600", overflowWrap: "anywhere" }}
                >
                  {v.cT}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                    gap: "12px",
                    alignItems: "stretch",
                  }}
                >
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
                    <h4 style={st.h14}>Exact replay</h4>
                    <p style={st.smallMuted}>
                      The same calculation on the same approved version and type of computer. The result must be equal in every character.
                      If it is not, the replay has failed. Without the same environment it is blocked. GeFi can do this today for stored
                      cash runs. RUN-2291 is demo data, so it has no stored run to replay.
                    </p>
                  </div>
                  <div
                    style={{
                      border: "1px solid var(--ln)",
                      borderTop: "4px solid var(--wa)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      minWidth: "0",
                    }}
                  >
                    <h4 style={st.h14}>Rerun on another type of computer</h4>
                    <p style={st.smallMuted}>
                      The same version and input on x86-64 and on ARM. For exact replay these are two environments, so a rerun needs its own
                      rule. Cash must match to the cent and add up. The growth factor, revenue growth of {v.groT}% a month over 23 months,
                      may differ by 0.000000001. Plan WLD-0001 set this on 10 Dec 2026, 09:00 UTC, before any run.
                    </p>
                  </div>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Example of two runs
                    <select value={v.pr} onChange={v.setPr} id="pr1577" style={st.input}>
                      <option value="none">No runs, as today</option>
                      <option value="one">Only one type of computer</option>
                      <option value="within">Both agree</option>
                      <option value="cent">One cent apart</option>
                      <option value="number">Growth factor too far apart</option>
                      <option value="identity">Agree, but cash does not add up</option>
                      <option value="early">One run before the plan</option>
                      <option value="input">Another input</option>
                    </select>
                  </label>
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                    <p style={st.smallMuted}>The examples are invented. Choosing one keeps nothing.</p>
                    {v.cN ? <p style={st.small}>{v.cM}</p> : null}
                  </div>
                </div>
                {v.cY ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Invented runs of 16 Dec 2026, 10:00 and 10:20 UTC</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("20%")}>
                              Figure
                            </th>
                            <th scope="col" style={st.columnHead("20%", "right")}>
                              x86-64
                            </th>
                            <th scope="col" style={st.columnHead("20%", "right")}>
                              ARM
                            </th>
                            <th scope="col" style={st.columnHead("15%", "right")}>
                              Difference
                            </th>
                            <th scope="col" style={st.columnHead("14%")}>
                              Allowed
                            </th>
                            <th scope="col" style={st.columnHead("11%")}>
                              Result
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.cR ?? []).map((r: Values, i0: number) => (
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
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.f}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Invented runs of 16 Dec 2026, 10:00 and 10:20 UTC</div>
                        <ul style={st.plainList}>
                          {(v.cR ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>x86-64</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>ARM</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Difference</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Allowed</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.e}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Result</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.f}</span>
                                  </dd>
                                </div>
                              </dl>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <p style={st.tinyMutedText}>Closing cash of USD 1,196,312.88 is the USD 1,196,313 above, before rounding.</p>
                  </>
                ) : null}
                {v.kpY ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.kpGo} style={st.button}>
                      Keep this comparison (simulated)
                    </button>
                  </div>
                ) : null}
                {v.kpA ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center" }}>
                    <div style={{ flex: "1 1 300px", minWidth: "0" }}>
                      <p style={st.small}>Only T. Weber can keep a comparison.</p>
                    </div>
                    <button type="button" onClick={v.kpT} style={st.button}>
                      Continue as T. Weber (demo)
                    </button>
                  </div>
                ) : null}
                {v.kpD ? <p style={st.small}>Kept as comparison {v.kpN}.</p> : null}
                {v.kpS ? (
                  <p style={st.small}>
                    The decision is to {v.kpW}, so no comparison is added. {v.blC}
                  </p>
                ) : null}
                {v.mC ? (
                  <p id="mc1577" tabIndex={-1} role="status" style={st.callout}>
                    {v.mC}
                  </p>
                ) : null}
                {v.klY ? (
                  <div style={st.stack6min}>
                    <h4 style={st.h14}>{v.klT}</h4>
                    <ul style={st.plainListTight}>
                      {(v.kl ?? []).map((x: Values, i0: number) => (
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
                          <strong>{x?.t}.</strong> {x?.d}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </section>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What left Northwind?</h3>
                    <span style={st.pill}>Simulated check</span>
                  </div>
                  <p id="lv1577" tabIndex={-1} role="status" style={st.answer}>
                    {v.fT}
                  </p>
                  <p style={st.small}>{v.fS}</p>
                  <dl style={st.factList}>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>To</dt>
                      <dd className={css.num} style={st.factValue}>
                        GeFi, project PRJ-014
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Purpose</dt>
                      <dd className={css.num} style={st.factValue}>
                        Compare with RUN-2291
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Secrecy</dt>
                      <dd className={css.num} style={st.factValue}>
                        A fingerprint does not hide the content. Whoever guesses the few input figures can test the guess.
                      </dd>
                    </div>
                    <div style={st.factRow}>
                      <dt style={st.factLabel}>Undecided</dt>
                      <dd className={css.num} style={st.factValue}>
                        Where a receipt is stored, and how Northwind can take it back. How long is decided: the life of the project plus 90 days, or until a deletion request (owner, 23 Dec 2026, #1257; not reviewed by counsel). No receipt store is built.
                      </dd>
                    </div>
                  </dl>
                  <div style={st.row}>
                    <button type="button" id="fd1577" aria-expanded={v.fdP} onClick={v.fdF} style={st.choice}>
                      {v.fdT}
                    </button>
                    <button type="button" id="lg_1577" aria-expanded={v.lg_P} onClick={v.lg_F} style={st.choice}>
                      {v.lg_T}
                    </button>
                  </div>
                  {v.fdO ? (
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(v.fds ?? []).map((x: Values, i0: number) => (
                        <li key={i0} style={{ fontSize: "13px", lineHeight: "1.45" }}>
                          {x?.t} <span style={st.muted}>({x?.d})</span>: <span style={st.anywhere}>{x?.v}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {v.lg_O ? (
                    <div style={st.stack6min}>
                      <p style={st.small}>{v.lgT} The fourth is an example of a line that is not allowed.</p>
                      <ul style={st.plainListTight}>
                        {(v.lgs ?? []).map((x: Values, i0: number) => (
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
                            {x?.t}. <strong>{x?.s}</strong>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <label style={st.fieldLabel}>
                    Test a line in the free text “declared gaps”
                    <input type="text" id="gt1577" value={v.gt} onChange={v.setGt} style={st.input} />
                  </label>
                  <p
                    id="gr1577"
                    tabIndex={-1}
                    role="status"
                    style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: v.gC, fontWeight: "600", overflowWrap: "anywhere" }}
                  >
                    {v.gT}
                  </p>
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What should Northwind still answer?</h3>
                    <span style={st.pill}>Draft only, proposed</span>
                  </div>
                  <p id="rq1577" tabIndex={-1} role="status" style={st.answer}>
                    {v.rqT}
                  </p>
                  <p style={st.small}>{v.rqS}</p>
                  {v.rqE ? (
                    <>
                      <fieldset
                        style={{
                          border: "0",
                          margin: "0",
                          padding: "0",
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          minWidth: "0",
                        }}
                      >
                        <legend style={{ padding: "0", fontSize: "13px", fontWeight: "600" }}>Questions</legend>
                        <label
                          style={{
                            display: "flex",
                            gap: "10px",
                            alignItems: "center",
                            minHeight: "44px",
                            fontSize: "13px",
                            lineHeight: "1.45",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            id="pa1577"
                            checked={!!v.pa}
                            onChange={v.setPa}
                            aria-invalid={v.inv?.err?.qs}
                            aria-describedby="e-qs1577"
                            style={st.checkbox}
                          />
                          <span>A-01: Does the November 2026 bank statement behind opening cash cover every account?</span>
                        </label>
                        <label
                          style={{
                            display: "flex",
                            gap: "10px",
                            alignItems: "center",
                            minHeight: "44px",
                            fontSize: "13px",
                            lineHeight: "1.45",
                            cursor: "pointer",
                          }}
                        >
                          <input
                            type="checkbox"
                            id="pb1577"
                            checked={!!v.pb}
                            onChange={v.setPb}
                            aria-invalid={v.inv?.err?.qs}
                            aria-describedby="e-qs1577"
                            style={st.checkbox}
                          />
                          <span>
                            A-02: Were cancelled invoices left out of the November 2026 billing export behind first-month revenue?
                          </span>
                        </label>
                      </fieldset>
                      {v.err?.qs ? (
                        <p role="alert" id="e-qs1577" style={st.fieldError}>
                          {v.err?.qs}
                        </p>
                      ) : null}
                      <div>
                        <label style={st.fieldLabel}>
                          Reply by: <span style={st.lightMuted}>{v.dueW}</span>
                          <input
                            type="date"
                            id="du1577"
                            value={v.due}
                            onChange={v.setDue}
                            aria-invalid={v.inv?.err?.due}
                            aria-describedby="e-du1577"
                            style={st.input}
                          />
                        </label>
                      </div>
                      {v.err?.due ? (
                        <p role="alert" id="e-du1577" style={st.fieldError}>
                          {v.err?.due}
                        </p>
                      ) : null}
                      {v.late ? (
                        <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                          {v.late}
                        </p>
                      ) : null}
                      {v.diff ? <p style={st.small}>The form differs from the saved draft. Save it to keep the change.</p> : null}
                      {v.same ? <p style={st.small}>Saved, no changes.</p> : null}
                      <div style={st.row}>
                        {v.canS ? (
                          <>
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
                          </>
                        ) : null}
                        <button type="button" id="an1577" aria-expanded={v.anP} onClick={v.anF} style={st.choice}>
                          {v.anT}
                        </button>
                      </div>
                    </>
                  ) : null}
                  {v.rqR ? (
                    <p style={st.small}>
                      The decision is to stop, so {v.rqW}. {v.blR}
                    </p>
                  ) : null}
                  {v.rqA ? (
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(v.rqQ ?? []).map((x: Values, i0: number) => (
                        <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5" }}>
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {v.rqC ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center" }}>
                      <div style={{ flex: "1 1 300px", minWidth: "0" }}>
                        <p style={st.small}>Only T. Weber can edit this draft.</p>
                      </div>
                      <button type="button" onClick={v.rqG} style={st.button}>
                        Continue as T. Weber (demo)
                      </button>
                    </div>
                  ) : null}
                  {v.drY ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.drGo} style={st.button}>
                        Withdraw the draft
                      </button>
                    </div>
                  ) : null}
                  {v.mR ? (
                    <p id="mr1577" tabIndex={-1} role="status" style={st.callout}>
                      {v.mR}
                    </p>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="sn1577" style={st.buttonHeld}>
                      ⊘ Send to Northwind
                    </button>
                  </div>
                  <p id="sn1577" style={st.tinyMuted}>
                    Unavailable. This page only drafts. If it is ever sent, it would go to the Northwind systems team, with the questions
                    and nothing else. The draft stays inside GeFi until 31 Jan 2027, a demo choice.
                  </p>
                  {v.rqO ? (
                    <div style={st.row}>
                      <button type="button" id="an1577" aria-expanded={v.anP} onClick={v.anF} style={st.choice}>
                        {v.anT}
                      </button>
                    </div>
                  ) : null}
                  {v.anO ? (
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
                          If Northwind answered A-01
                          <select value={v.a1} onChange={v.setA1} id="a11577" style={st.input}>
                            <option value="">No answer</option>
                            <option value="yes">Yes</option>
                            <option value="no">No</option>
                            <option value="unknown">Not known</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          If Northwind answered A-02
                          <select value={v.a2} onChange={v.setA2} id="a21577" style={st.input}>
                            <option value="">No answer</option>
                            <option value="yes">Yes</option>
                            <option value="no">No</option>
                            <option value="unknown">Not known</option>
                          </select>
                        </label>
                      </div>
                      <p
                        id="at1577"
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
                        {v.aT}
                      </p>
                      <p style={st.tinyMutedText}>A test only. Nothing is kept.</p>
                    </>
                  ) : null}
                </section>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Should this work continue, narrow or stop?</h3>
                  <span style={st.pill}>Proposed, simulated here</span>
                </div>
                <p id="dq1577" tabIndex={-1} role="status" style={st.answer}>
                  {v.dqT}
                </p>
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
                    {v.mine ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Your part, as {v.dMe}</h4>
                        <div role="group" aria-describedby="e-ch1577" aria-label="Your choice" style={st.wrap8}>
                          {(v.cho ?? []).map((o: Values, i0: number) => (
                            <button
                              key={i0}
                              type="button"
                              id={o?.id}
                              aria-describedby="e-ch1577"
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
                        {v.err?.ch ? (
                          <p role="alert" id="e-ch1577" style={st.fieldError}>
                            {v.err?.ch}
                          </p>
                        ) : null}
                        {v.choT ? <p style={st.small}>{v.choT}</p> : null}
                        <label style={st.fieldStack}>
                          Reason, kept with the decision
                          <textarea
                            id="rs1577"
                            rows={2}
                            maxLength={2000}
                            value={v.rs}
                            onChange={v.setRs}
                            aria-invalid={v.inv?.err?.rs}
                            aria-describedby="e-rs1577"
                            style={st.textarea}
                          />
                        </label>
                        {v.err?.rs ? (
                          <p role="alert" id="e-rs1577" style={st.fieldError}>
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
                        <p style={st.small}>Only A. Okafor and the security owner decide, each for their own part.</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.goO} style={st.button}>
                            Decide as A. Okafor
                          </button>
                          <button type="button" onClick={v.goS} style={st.button}>
                            Decide as security owner
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.mD ? (
                      <p id="md1577" tabIndex={-1} role="status" style={st.callout}>
                        {v.mD}
                      </p>
                    ) : null}
                    <p style={st.smallMuted}>{v.dEv} If the two parts differ, the stricter one counts: stop, then narrow, then continue.</p>
                    <div style={st.row}>
                      <button type="button" id="hi1577" aria-expanded={v.hiP} onClick={v.hiF} style={st.choice}>
                        {v.hiT}
                      </button>
                      <button type="button" id="li1577" aria-expanded={v.liP} onClick={v.liF} style={st.choice}>
                        {v.liT}
                      </button>
                    </div>
                    {v.liO ? (
                      <ul style={st.bulletList}>
                        <li>A place to keep receipts, a key history and a way to approve or withdraw a key.</li>
                        <li>A freshness limit anybody has approved. The 14 days are a demo choice.</li>
                        <li>A named security owner and an approved list of software images.</li>
                        <li>Runs of one calculation on both types of computer.</li>
                        <li>A check of free text for names and ledger content. The simple search on this page does not do that.</li>
                        <li>Any way to show that software ran on a given computer, or that a source was complete.</li>
                      </ul>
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
                  </div>
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>The route for results from Northwind’s own systems is off</h4>
                    <p style={st.small}>No choice on this page switches it on. It stays off for {v.rtN}:</p>
                    <ul style={st.plainListTight}>
                      {(v.rtR ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{ fontSize: "13px", lineHeight: "1.5", borderLeft: "3px solid var(--bad)", paddingLeft: "10px" }}
                        >
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="rt1577" style={st.buttonHeld}>
                        ⊘ Switch the route on
                      </button>
                    </div>
                    <p id="rt1577" style={st.tinyMuted}>
                      Unavailable and outside the pilot. No route has been built, so nobody can switch it on.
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
                <select value={v.who} onChange={v.setWho} id="who1577" style={st.input}>
                  <option value="weber">T. Weber, independent validator</option>
                  <option value="okafor">A. Okafor, treasurer and owner</option>
                  <option value="security">Security owner (role)</option>
                  <option value="lindqvist">R. Lindqvist, analyst</option>
                  <option value="haddad">M. Haddad, reviewer</option>
                  <option value="park">J. Park, read-only</option>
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
                          <strong>Closing cash, inputs and growth factor of RUN-2291</strong>
                          <br />
                          closingCash, netCashFlow, revenueGrowthFactor
                          <br />
                          <span style={st.muted}>
                            Demo fixture on main, a81d26931, checked on 24 Dec 2026. Model MDL-0007 v1.3 with ASM-0007 v4. In use by 8 Dec
                            2026.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Receipt check, order of refusals, kinds of evidence, two types of computer</strong>
                          <br />
                          assurance, code, gaps, outcome, differences
                          <br />
                          <span style={st.muted}>
                            #2049 receipt check, on main since 25 Dec 2026, revision 7d663b376, checked on 24 Dec 2026.
                            Reference code with its own tests. It has no route, store or screen.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Cash must add up in each run</strong>
                          <br />
                          identity
                          <br />
                          <span style={st.muted}>
                            Proposed by this board only. The code in #2049 would pass two runs that share the same error.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Receipt, keys, fingerprints, times and the two runs</strong>
                          <br />
                          receiptId, keyId, issuedAt, expiresAt
                          <br />
                          <span style={st.muted}>
                            Fictional demo data. Real fingerprints have 64 characters. The ones here have 16 and are no security function.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Exact replay of stored cash runs</strong>
                          <br />
                          environmentDigest, replay
                          <br />
                          <span style={st.muted}>On main, a81d26931, checked on 24 Dec 2026.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Offline check of an evidence export</strong>
                          <br />
                          contentsSha256
                          <br />
                          <span style={st.muted}>
                            #1715, merged 22 Dec 2026, after the demo clock, checked on 24 Dec 2026. Its guide says that an archive a
                            customer controls can pass the same check as a hosted one.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Rebuild and rerun from a signed archive</strong>
                          <br />
                          None here
                          <br />
                          <span style={st.muted}>
                            #1947, on main since 25 Dec 2026, revision 315867a65, checked on 24 Dec 2026. Rehearsed once with a
                            throwaway key and invented inputs, on one type of computer only.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Who may do what, the draft request, the decision</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed by this board only. The owner answered data classes and first sources on 23 and 25 Dec 2026 (#1257). Counsel has not reviewed them.</span>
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
            <h3 style={st.h18}>Draft ER-0045 saved, not sent</h3>
          </div>
          <p style={st.lead}>
            Simulated: T. Weber saved a draft with two questions about the input behind RCI-0012. The reply date is 22 Dec 2026, while the
            receipt is still usable. Northwind has not received it. Next, A. Okafor and the security owner each decide: continue, narrow or
            stop. This is an example. The button resets the demo and loads this step as A. Okafor.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Decide as A. Okafor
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
            <h3 style={st.h18}>No receipt has come in</h3>
          </div>
          <p style={st.lead}>
            RUN-2291 can be read on its own. No comparison is made, and nothing counts as passed or failed. This is an example. The button
            resets the demo and shows the page without a receipt.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See RUN-2291 without a receipt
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
            <h3 style={st.h18}>Checking receipt RCI-0012</h3>
          </div>
          <p style={st.lead}>
            The signature is checked against key history revision 3. Then the fingerprints are compared with RUN-2291. No result is shown
            before the check has finished. This is an example. It changes nothing in the demo.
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
            <h3 style={st.h18}>The receipt is too old</h3>
          </div>
          <p style={st.lead}>
            Signed more than 14 days ago. This is how it would look on 23 Dec 2026, 10:00:01 UTC. Ask Northwind for a new receipt. This is
            an example. The button resets the demo and loads this test. The receipt on record stays accepted at the demo clock.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Test the receipt after 14 days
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
            <h3 style={st.h18}>A second receipt with the same number was refused</h3>
          </div>
          <p style={st.lead}>
            The number RCI-0012 came again with other content: the declared gap was missing. The second receipt is refused. The check of 10
            Dec 2026 by T. Weber stays on record. This is an example. The button resets the demo and loads this test.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See why it was refused
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1577() {
  return <IssueScreen issue={1577} screen={Screen} context={Context} view={View} />;
}
