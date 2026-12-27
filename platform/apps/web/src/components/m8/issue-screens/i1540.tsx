"use client";
// #1540 Provider and developer comparison with appeal path
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1540.mjs";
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
        <div style={st.tinyNote}>/marketplace (proposed: Data providers and Developers)</div>
        <h2 style={st.title}>Compare data feeds and builds</h2>
        <p style={st.intro}>
          {v.cmpT ? (
            <>Two feeds and two builds, on the same project, months and target. A rank appears only when both feeds agree.</>
          ) : null}
          {v.empT ? <>A comparison needs two data feeds with results for the same months and target. This project has one so far.</> : null}
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Blocks counted" value={v.kB} note={v.kBs} />
          <Kpi label="Rank" value={v.kR} note={v.kRs} />
          <Kpi label="Failed runs" value={v.kF} note={v.kFs} />
          <Kpi label="Appeal" value={v.kA} note={v.kAs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Which build does better on this feed?</h3>
              <span style={st.tinyLabel}>{v.stT}</span>
            </div>
            <div role="group" aria-label="Data feed" style={st.wrap8}>
              {(v.feeds ?? []).map((o: Values, i0: number) => (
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
            <p id="w1540" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.win}
            </p>
            <p style={st.text}>{v.winS}</p>
            {v.many ? (
              <div role="group" aria-label="Study shown" style={st.wrap8}>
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
            ) : null}
            <div aria-hidden="true" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {(v.iv ?? []).map((r: Values, i0: number) => (
                <div key={i0} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "13px" }}>{r?.n}</span>
                  <div
                    style={{
                      position: "relative",
                      height: "14px",
                      borderRadius: "7px",
                      background: "var(--bg)",
                      border: "1px solid var(--ln)",
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        top: "2px",
                        bottom: "2px",
                        left: r?.l,
                        width: r?.w,
                        borderRadius: "4px",
                        background: r?.c,
                      }}
                    />
                    <span
                      style={{ position: "absolute", top: "-3px", bottom: "-3px", left: r?.m, width: "3px", background: "var(--tx)" }}
                    />
                  </div>
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                <span style={{ flexShrink: 0 }}>USD 35,000</span>
                <span>Average error, lower is better</span>
                <span style={{ flexShrink: 0 }}>60,000</span>
              </div>
            </div>
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>Closing-cash error, same project, months and target</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("30%")}>
                      Feed and build
                    </th>
                    <th scope="col" style={st.columnHead("28%")}>
                      Average error (95% interval)
                    </th>
                    <th scope="col" style={st.columnHead("14%")}>
                      Failed runs
                    </th>
                    <th scope="col" style={st.columnHead("14%")}>
                      Average time
                    </th>
                    <th scope="col" style={st.columnHead("14%")}>
                      Total cost
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.cells ?? []).map((r: Values, i0: number) => (
                    <tr key={i0}>
                      <th scope="row" style={st.cellHead}>
                        {r?.n}
                      </th>
                      <td className={css.num} style={st.cell}>
                        {r?.e}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.f}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.t}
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
                <div style={st.strong14}>Closing-cash error, same project, months and target</div>
                <ul style={st.plainList}>
                  {(v.cells ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.n}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Average error (95% interval)</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.e}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Failed runs</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.f}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Average time</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.t}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Total cost</dt>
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
            <p style={st.small}>{v.same}</p>
            <p style={st.tinyMutedText}>
              Interval method: Student t over the counted blocks. The method, the minimum number of blocks and the success measure are demo values. The owner decided on 23 Dec 2026 that each study protocol fixes its limits, with a reason, before it runs (#1258).
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>{v.rkT}</h3>
              <span style={st.tinyLabel}>Proposed, not in the product</span>
            </div>
            <p style={st.text}>{v.rkP}</p>
            <ul style={st.plainList}>
              {(v.why ?? []).map((r: Values, i0: number) => (
                <li key={i0} style={{ borderLeft: "3px solid var(--wa)", paddingLeft: "10px", fontSize: "14px", lineHeight: "1.5" }}>
                  <strong>{r?.t}</strong> {r?.d}
                </li>
              ))}
            </ul>
            <div style={st.box}>
              <h4 style={st.h14}>Why averaging the two feeds misleads</h4>
              <p style={st.text}>{v.avg}</p>
            </div>
            <div style={st.box}>
              <h4 style={st.h14}>Why does it change?</h4>
              <p style={st.text}>
                Not established. One idea to test: DL-B delivers receivables 9 days late and revised them 3 times in the study window, and
                the two builds may handle that differently. The study shows that the result changes, not why.
              </p>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>The blocks behind it</h3>
              <span style={st.tinyLabel}>{v.stT}</span>
            </div>
            <p style={st.smallMuted}>
              One block is one month-end cutoff. It counts only if all four pairs finished. A block normally has four runs, one for each
              pair.
            </p>
            <div role="group" aria-label="Blocks to list" style={st.wrap8}>
              {(v.flt ?? []).map((o: Values, i0: number) => (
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
            <p
              id="bl1540"
              tabIndex={-1}
              role="status"
              style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)", fontWeight: "400", overflowWrap: "anywhere" }}
            >
              {v.blT}
            </p>
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>Error by block, USD</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("10%")}>
                      Block
                    </th>
                    <th scope="col" style={st.columnHead("15%")}>
                      Cutoff
                    </th>
                    <th scope="col" style={st.columnHead("17%")}>
                      NL-A, b13
                    </th>
                    <th scope="col" style={st.columnHead("17%")}>
                      NL-A, CR-ALT
                    </th>
                    <th scope="col" style={st.columnHead("17%")}>
                      DL-B, b13
                    </th>
                    <th scope="col" style={st.columnHead("17%")}>
                      DL-B, CR-ALT
                    </th>
                    <th scope="col" style={st.columnHead("7%")}>
                      Runs
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.blocks ?? []).map((r: Values, i0: number) => (
                    <tr key={i0}>
                      <th scope="row" style={st.cellHead}>
                        {r?.b}
                      </th>
                      <td className={css.num} style={st.cell}>
                        {r?.co}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.a1}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.a2}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.a3}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.a4}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.ru}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {v.narrow ? (
              <div style={st.stack8}>
                <div style={st.strong14}>Error by block, USD</div>
                <ul style={st.plainList}>
                  {(v.blocks ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.b}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Cutoff</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.co}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>NL-A, b13</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.a1}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>NL-A, CR-ALT</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.a2}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>DL-B, b13</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.a3}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>DL-B, CR-ALT</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.a4}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Runs</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.ru}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
          <div style={st.columns}>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What would withhold a rank?</h3>
                <span style={st.tinyLabel}>Simulated here</span>
              </div>
              <p style={st.smallMuted}>
                The first case is STY-0112. The others are made-up examples: two feeds that agree, then one thing changed.
              </p>
              <label style={st.fieldLabel}>
                Case
                <select value={v.tc} onChange={v.setTc} id="tc1540" style={st.input}>
                  <option value="flip">The feeds disagree (STY-0112)</option>
                  <option value="agree">Example: both feeds agree</option>
                  <option value="few">Example: minimum raised to 30 blocks</option>
                  <option value="cut">Example: B-05 used a different cutoff</option>
                  <option value="cls">Example: the builds answer different kinds of question</option>
                  <option value="cond">Example: one build ran in a different runtime</option>
                  <option value="mix">Example: two revisions of DL-B are mixed</option>
                </select>
              </label>
              <p id="tr1540" tabIndex={-1} role="status" style={st.answer}>
                {v.tcT}
              </p>
              <p style={st.text}>{v.tcP}</p>
              <p style={st.tinyMutedText}>Rules follow a draft still under review, not a decision by the owner.</p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Directory</h3>
                <span style={st.tinyLabel}>Proposed, not in the product</span>
              </div>
              <div role="group" aria-label="Directory" style={st.wrap8}>
                {(v.dirs ?? []).map((o: Values, i0: number) => (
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
              <ul style={st.plainList}>
                {(v.list ?? []).map((x: Values, i0: number) => (
                  <li key={i0} style={st.disclosure}>
                    <button type="button" id={x?.id} aria-expanded={x?.exp} onClick={x?.tog} style={st.disclosureButton}>
                      <span style={st.disclosureText}>
                        <span style={st.stackMin}>
                          <span style={st.strong14}>{x?.t}</span>
                          <span style={st.tinyMutedAny}>{x?.s}</span>
                        </span>
                        <span style={{ fontSize: "13px", fontWeight: "600", color: x?.col }}>{x?.r}</span>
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
                        style={{ flex: "none", transform: `rotate(${x?.rot})` }}
                      >
                        <path d="M4 7l5 5 5-5" />
                      </svg>
                    </button>
                    {x?.open ? (
                      <div style={st.disclosureBody}>
                        <dl style={st.factList}>
                          {(x?.d ?? []).map((d: Values, i2: number) => (
                            <div key={i2} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                        {x?.tg ? (
                          <div style={st.row}>
                            <button type="button" aria-pressed={x?.tgP} onClick={x?.tgF} style={st.choice}>
                              {x?.tgT}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
              {v.pMsg ? (
                <p id="pm1540" tabIndex={-1} role="status" style={st.callout}>
                  {v.pMsg}
                </p>
              ) : null}
              <p style={st.text}>
                Sponsored and self-declared status have no input to the study. A listing grants no right to the data or to run anything.
              </p>
            </section>
          </div>
          <div style={st.columns}>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Choose a pair for PRJ-014</h3>
                <span style={st.tinyLabel}>Proposed, not in the product</span>
              </div>
              <ul style={st.plainList}>
                {(v.pairs ?? []).map((r: Values, i0: number) => (
                  <li key={i0}>
                    <button
                      type="button"
                      aria-pressed={r?.on}
                      aria-disabled={r?.no}
                      onClick={r?.go}
                      style={{
                        width: "100%",
                        minHeight: "48px",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border: r?.bd,
                        background: r?.bg,
                        color: r?.fg,
                        font: "inherit",
                        fontSize: "14px",
                        textAlign: "left",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        gap: "2px",
                      }}
                    >
                      <strong>{r?.t}</strong>
                      <span style={{ fontSize: "13px", color: "var(--mu)" }}>{r?.w}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p
                id="pr1540"
                tabIndex={-1}
                role="status"
                style={{
                  margin: "0",
                  fontSize: "14px",
                  lineHeight: "1.5",
                  color: "var(--tx)",
                  fontWeight: "400",
                  overflowWrap: "anywhere",
                }}
              >
                {v.prT}
              </p>
              <div style={st.row}>
                <button type="button" aria-disabled="true" aria-describedby="u1540" style={st.buttonHeld}>
                  ⊘ Use this pair in a run
                </button>
              </div>
              <p id="u1540" style={st.tinyMuted}>
                Unavailable. Rights to the data and to run a build are granted elsewhere, by the project owner.
              </p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Appeal a result</h3>
                <span style={st.tinyLabel}>Simulated here</span>
              </div>
              {v.apNew ? (
                <>
                  <label style={st.fieldLabel}>
                    Blocks in dispute
                    <select
                      value={v.ab}
                      onChange={v.setAb}
                      id="ab1540"
                      aria-invalid={v.inv?.abE}
                      aria-describedby="e-ab1540"
                      style={st.input}
                    >
                      <option value="fail">B-30 and B-31 (failed runs)</option>
                      <option value="done">B-07 and B-19 (finished runs)</option>
                    </select>
                  </label>
                  {v.abE ? (
                    <p role="alert" id="e-ab1540" style={st.fieldError}>
                      {v.abE}
                    </p>
                  ) : null}
                  <label style={st.fieldStack}>
                    Why these blocks are wrong
                    <textarea
                      id="ag1540"
                      rows={2}
                      maxLength={2000}
                      value={v.ag}
                      onChange={v.setAg}
                      aria-invalid={v.inv?.agE}
                      aria-describedby="e-ag1540"
                      style={st.textarea}
                    />
                  </label>
                  {v.agE ? (
                    <p role="alert" id="e-ag1540" style={st.fieldError}>
                      {v.agE}
                    </p>
                  ) : null}
                  <label style={st.fieldLabel}>
                    Evidence (demo records)
                    <select
                      value={v.ev}
                      onChange={v.setEv}
                      id="ev1540"
                      aria-invalid={v.inv?.evE}
                      aria-describedby="e-ev1540"
                      style={st.input}
                    >
                      <option value="">Choose</option>
                      <option value="a">EV-0041, feed outage notice</option>
                      <option value="b">EV-0042, corrected month-end cash file</option>
                    </select>
                  </label>
                  {v.evE ? (
                    <p role="alert" id="e-ev1540" style={st.fieldError}>
                      {v.evE}
                    </p>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" onClick={v.file} style={st.buttonPrimary}>
                      File the appeal
                    </button>
                  </div>
                </>
              ) : null}
              {v.apOpen ? (
                <>
                  <p style={st.text}>{v.apT}</p>
                  {v.apOut ? (
                    <p
                      id="nr1540"
                      tabIndex={-1}
                      role="status"
                      style={{
                        margin: "0",
                        fontSize: "14px",
                        lineHeight: "1.5",
                        color: "var(--tx)",
                        fontWeight: "400",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.nrT}
                    </p>
                  ) : null}
                  {v.apDec ? (
                    <>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                          gap: "12px",
                          alignItems: "start",
                        }}
                      >
                        <div style={st.stack6min}>
                          {v.mvA ? (
                            <label style={st.fieldLabel}>
                              Who decides
                              <select
                                value={v.ad}
                                onChange={v.setAd}
                                id="ad1540"
                                aria-invalid={v.inv?.adE}
                                aria-describedby="e-ad1540"
                                style={st.input}
                              >
                                <option value="">Choose</option>
                                <option value="ks">K. Sato, maintains CR-ALT</option>
                                <option value="ar">A. Ribeiro, owns MDL-0007</option>
                                <option value="mh">M. Haddad, independent reviewer</option>
                                <option value="po">P. Osei, independent reviewer</option>
                              </select>
                            </label>
                          ) : null}
                          {v.mvB ? (
                            <label style={st.fieldLabel}>
                              Who decides
                              <select
                                value={v.ad}
                                onChange={v.setAd}
                                id="ad1540"
                                aria-invalid={v.inv?.adE}
                                aria-describedby="e-ad1540"
                                style={st.input}
                              >
                                <option value="">Choose</option>
                                <option value="ks">K. Sato, maintained CR-ALT at listing 1</option>
                                <option value="lm">L. Moreau, maintains CR-ALT at listing 2</option>
                                <option value="ar">A. Ribeiro, owns MDL-0007</option>
                                <option value="mh">M. Haddad, independent reviewer</option>
                                <option value="po">P. Osei, independent reviewer</option>
                              </select>
                            </label>
                          ) : null}
                          {v.adE ? (
                            <p role="alert" id="e-ad1540" style={st.fieldError}>
                              {v.adE}
                            </p>
                          ) : null}
                        </div>
                        <div style={st.stack6min}>
                          <label style={st.fieldLabel}>
                            Conflict of interest
                            <select
                              value={v.ac}
                              onChange={v.setAc}
                              id="ac1540"
                              aria-invalid={v.inv?.acE}
                              aria-describedby="e-ac1540"
                              style={st.input}
                            >
                              <option value="">Choose</option>
                              <option value="no">None</option>
                              <option value="yes">Declared: advised the DL-B provider</option>
                            </select>
                          </label>
                          {v.acE ? (
                            <p role="alert" id="e-ac1540" style={st.fieldError}>
                              {v.acE}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <label style={st.fieldStack}>
                        Reason for the decision
                        <textarea
                          id="ar1540"
                          rows={2}
                          maxLength={2000}
                          value={v.ar}
                          onChange={v.setAr}
                          aria-invalid={v.inv?.arE}
                          aria-describedby="e-ar1540"
                          style={st.textarea}
                        />
                      </label>
                      {v.arE ? (
                        <p role="alert" id="e-ar1540" style={st.fieldError}>
                          {v.arE}
                        </p>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" onClick={v.uph} style={st.buttonPrimary}>
                          Uphold (demo)
                        </button>
                        <button type="button" onClick={v.ref} style={st.button}>
                          Refuse (demo)
                        </button>
                      </div>
                    </>
                  ) : null}
                </>
              ) : null}
              {v.aMsg ? (
                <p id="ap1540" tabIndex={-1} role="status" style={st.callout}>
                  {v.aMsg}
                </p>
              ) : null}
              {v.apHas ? (
                <>
                  <h4 style={st.h14}>Appeal history</h4>
                  <ul style={st.plainListTight}>
                    {(v.hist ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                        <strong>{r?.h}</strong> {r?.t}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </section>
          </div>
          <ul style={st.plainList}>
            {(v.srcs ?? []).map((x: Values, i0: number) => (
              <li key={i0} style={st.disclosure}>
                <button type="button" id={x?.id} aria-expanded={x?.exp} onClick={x?.tog} style={st.disclosureButton}>
                  <span style={st.disclosureText}>
                    <span style={st.stackMin}>
                      <span style={st.strong14}>Where these figures come from</span>
                      <span style={st.tinyMutedAny}>Main values, their proposed field names and sources</span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: x?.col }}>{x?.r}</span>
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
                    style={{ flex: "none", transform: `rotate(${x?.rot})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
                {x?.open ? (
                  <div style={st.disclosureBody}>
                    {v.wide ? (
                      <table className={css.table} style={st.tableClip}>
                        <caption style={st.caption}>Proposed fields, not in the product yet</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("25%")}>
                              Shown here
                            </th>
                            <th scope="col" style={st.columnHead("22%")}>
                              Value
                            </th>
                            <th scope="col" style={st.columnHead("21%")}>
                              Proposed field name
                            </th>
                            <th scope="col" style={st.columnHead("32%")}>
                              Source
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.srcT ?? []).map((r: Values, i2: number) => (
                            <tr key={i2}>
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
                        <div style={st.strong14}>Proposed fields, not in the product yet</div>
                        <ul style={st.plainList}>
                          {(v.srcT ?? []).map((r: Values, i2: number) => (
                            <li key={i2} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Value</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Proposed field name</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Source</dt>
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
                ) : null}
              </li>
            ))}
          </ul>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" onClick={v.again} style={st.button}>
                Deliver B-01 again
              </button>
              <button type="button" onClick={v.bad} style={st.button}>
                Deliver B-01 with a different error
              </button>
            </div>
            {v.dMsg ? (
              <p id="d1540" tabIndex={-1} role="status" style={st.callout}>
                {v.dMsg}
              </p>
            ) : null}
            <div style={st.row}>
              <button type="button" aria-pressed={v.v3P} onClick={v.v3F} style={st.choice}>
                DL-B v3 released: {v.v3T}
              </button>
              <button type="button" onClick={v.mix} style={st.button}>
                Add v3 rows to this study
              </button>
              <button type="button" onClick={v.mnt} style={st.button}>
                CR-ALT changes maintainer
              </button>
            </div>
            {v.xMsg ? (
              <p id="x1540" tabIndex={-1} role="status" style={st.callout}>
                {v.xMsg}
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
            <h3 style={st.h18}>See which blocks did not count</h3>
          </div>
          <p style={st.lead}>
            33 blocks were planned. Four did not finish: two because of the feed, one because of the build and one for an unknown cause.
            That leaves 29.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Show the unfinished blocks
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
            <h3 style={st.h18}>Nothing to compare yet</h3>
          </div>
          <p style={st.lead}>
            This project is permitted to use only one data provider so far. A comparison opens when a second one has results for the same
            months and target.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              See an example comparison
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
            <h3 style={st.h18}>Loading the study</h3>
          </div>
          <p style={st.lead}>Results appear together, once all four pairs have loaded. No partial winner is shown.</p>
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
            <h3 style={st.h18}>You cannot open this study</h3>
          </div>
          <p style={st.lead}>
            Your access to this project does not include provider studies. No result is shown, and none is guessed. The project owner can
            grant access.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              Show it with access (demo)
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
            <h3 style={st.h18}>A newer version of DL-B exists</h3>
          </div>
          <p style={st.lead}>DL-B v3 came out after this study. The study keeps DL-B v2, and v3 has no result until it is studied.</p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Show DL-B v3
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
            <h3 style={st.h18}>The new study could not be calculated</h3>
          </div>
          <p style={st.lead}>
            A study is calculated as a whole or not at all, so no partial result is shown. The earlier study is still here.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open the earlier study
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1540() {
  return <IssueScreen issue={1540} screen={Screen} context={Context} view={View} />;
}
