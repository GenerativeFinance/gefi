"use client";
// #1571 Redacted application package and approval
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1571.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdQ ? <> · PRJ-023</> : null}</span>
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
      {v.is?.primary && v.see ? (
        <div style={st.kpiGrid}>
          <Kpi label="Amount requested" value={v.k1} note={v.k1s} />
          <Kpi label="Match (co-financing), the project’s own share" value={v.k2} note={v.k2s} />
          <Kpi label="Required documents" value={v.k3} note={v.k3s} />
          <Kpi label="Review" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.gone ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing to show here</h3>
              </div>
              <p id="den1571" tabIndex={-1} role="status" style={st.answer}>
                There is nothing to show here for {v.denW}.
              </p>
              <p style={st.text}>
                {v.denR}A. Okafor, the project owner, decides who has access. To continue, choose another person under Demo conditions.
              </p>
            </section>
          ) : null}
          {v.nc ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>No saved call yet</h3>
                <span style={st.pill}>Test view</span>
              </div>
              <p id="nc1571" tabIndex={-1} role="status" style={st.answer}>
                There is no application, because no call is saved in the shortlist.
              </p>
              <p style={st.text}>
                Test view of PRJ-023 without its shortlist entry. In the demo, SHL-0003 does hold the call NTC-0912, and application
                APP-0021 uses it.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.backG} style={st.buttonPrimary}>
                  Show APP-0021 with its saved call
                </button>
              </div>
            </section>
          ) : null}
          {v.see ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is this exact package ready to submit by hand, outside GeFi?</h3>
                  <span style={st.pill}>{v.clk}</span>
                </div>
                <p
                  id="hd1571"
                  tabIndex={-1}
                  role="status"
                  style={{
                    margin: "0",
                    fontSize: "19px",
                    lineHeight: "1.5",
                    color: "var(--tx)",
                    fontWeight: "600",
                    overflowWrap: "anywhere",
                  }}
                >
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <h4 style={st.h14}>What still has to happen, in order</h4>
                <ol style={st.plainListTight}>
                  {(v.td ?? []).map((x: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                        padding: "7px 12px",
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "8px 14px",
                        alignItems: "center",
                      }}
                    >
                      <span
                        className={css.num}
                        style={{ flex: "1 1 340px", minWidth: "0", fontSize: "13px", lineHeight: "1.45", overflowWrap: "anywhere" }}
                      >
                        <strong style={{ fontSize: "14px" }}>
                          {x?.n}. {x?.t}
                        </strong>{" "}
                        <span style={st.muted}>{x?.w}</span>
                        <br />
                        {x?.d}
                      </span>
                      {x?.m ? (
                        <button type="button" onClick={x?.go} style={st.buttonPrimary}>
                          {x?.b}
                        </button>
                      ) : null}
                      {x?.l ? (
                        <button type="button" onClick={x?.go} style={st.button}>
                          {x?.b}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ol>
                {v.mL ? (
                  <p id="mL1571" tabIndex={-1} role="status" style={st.callout}>
                    {v.mL}
                  </p>
                ) : null}
                {v.wL ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.swL} style={st.button}>
                      {v.wL}
                    </button>
                  </div>
                ) : null}
                <p style={st.tinyMutedText}>
                  POL-FUND r3 (demo) does not allow drafting or exporting an application outside this demo. Everything here is a simulation.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>The saved call, turned into a checklist</h3>
                  <span style={st.pill}>Calculated here, proposed rules</span>
                </div>
                <div style={st.columns}>
                  <div style={st.stack12min}>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>What the notice asks for, notice revision {v.nR}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("18%")}>
                              Point
                            </th>
                            <th scope="col" style={st.columnHead("34%")}>
                              The notice
                            </th>
                            <th scope="col" style={st.columnHead("31%")}>
                              This application
                            </th>
                            <th scope="col" style={st.columnHead("17%")}>
                              Result
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.rqs ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>What the notice asks for, notice revision {v.nR}</div>
                        <ul style={st.plainList}>
                          {(v.rqs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>The notice</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>This application</dt>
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
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.amP} onClick={v.amF} style={st.choice}>
                        {v.amS}
                      </button>
                    </div>
                    {v.amO ? (
                      <div style={st.box}>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Amount requested (USD)
                            <input
                              type="text"
                              inputMode="decimal"
                              id="rq1571"
                              value={v.rq}
                              onChange={v.setRq}
                              aria-invalid={v.inv?.err?.rq}
                              aria-describedby="e-rq1571"
                              style={st.input}
                            />
                          </label>
                          <label style={st.fieldLabel}>
                            Match (USD)
                            <input
                              type="text"
                              inputMode="decimal"
                              id="mt1571"
                              value={v.mt}
                              onChange={v.setMt}
                              aria-invalid={v.inv?.err?.mt}
                              aria-describedby="e-mt1571"
                              style={st.input}
                            />
                          </label>
                          {v.ntA ? (
                            <label style={st.fieldLabel}>
                              Check against
                              <select value={v.nt} onChange={v.setNt} id="nt1571" style={st.input}>
                                <option value="3">Notice revision 3</option>
                                <option value="4">Notice revision 4 (simulated, not known yet)</option>
                              </select>
                            </label>
                          ) : null}
                          {v.ntB ? (
                            <label style={st.fieldLabel}>
                              Check against
                              <select value={v.nt} onChange={v.setNt} id="nt1571" style={st.input}>
                                <option value="4">Notice revision 4 (simulated)</option>
                                <option value="3">Notice revision 3 (replaced)</option>
                              </select>
                            </label>
                          ) : null}
                        </div>
                        {v.err?.rq ? (
                          <p role="alert" id="e-rq1571" style={st.fieldError}>
                            {v.err?.rq}
                          </p>
                        ) : null}
                        {v.err?.mt ? (
                          <p role="alert" id="e-mt1571" style={st.fieldError}>
                            {v.err?.mt}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.tryA} style={st.button}>
                            Check, save nothing
                          </button>
                          <button type="button" onClick={v.saveA} style={st.button}>
                            Save in the draft
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.mA ? (
                      <p id="mA1571" tabIndex={-1} role="status" style={st.callout}>
                        {v.mA}
                      </p>
                    ) : null}
                    {v.wA ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.swA} style={st.button}>
                          {v.wA}
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <div style={st.stack12min}>
                    <h4 style={st.h14}>What this application rests on</h4>
                    <dl style={st.factList}>
                      {(v.pin ?? []).map((d: Values, i0: number) => (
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
                  <h3 style={st.h15}>What the application says</h3>
                  <span style={st.pill}>Calculated here, proposed rules</span>
                </div>
                <div style={st.row}>
                  <div role="group" aria-label="Which view" style={st.wrap8}>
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
                {v.inn ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>
                          <span id="vw1571" tabIndex={-1} style={{ fontSize: "14px" }}>
                            {v.vwT}
                          </span>
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("30%")}>
                              Budget line
                            </th>
                            <th scope="col" style={st.columnHead("11%", "right")}>
                              USD
                            </th>
                            <th scope="col" style={st.columnHead("31%")}>
                              Source
                            </th>
                            <th scope="col" style={st.columnHead("13%")}>
                              Owner
                            </th>
                            <th scope="col" style={st.columnHead("15%")}>
                              The funder sees
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.bl ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cellRight}>
                                {r?.b}
                              </td>
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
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
                        <div style={st.strong14}>
                          <span id="vw1571" tabIndex={-1} style={{ fontSize: "14px" }}>
                            {v.vwT}
                          </span>
                        </div>
                        <ul style={st.plainList}>
                          {(v.bl ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>USD</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Source</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Owner</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>The funder sees</dt>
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
                {v.fun ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>
                          <span id="vw1571" tabIndex={-1} style={{ fontSize: "14px" }}>
                            {v.vwT}
                          </span>
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("45%")}>
                              Budget line
                            </th>
                            <th scope="col" style={st.columnHead("20%", "right")}>
                              USD
                            </th>
                            <th scope="col" style={st.columnHead("35%")}>
                              Paid from
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.fb ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cellRight}>
                                {r?.b}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.c}
                                {r?.n ? (
                                  <>
                                    <br />
                                    <span style={{ fontWeight: "600", color: "var(--wa)" }}>{r?.n}</span>
                                  </>
                                ) : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>
                          <span id="vw1571" tabIndex={-1} style={{ fontSize: "14px" }}>
                            {v.vwT}
                          </span>
                        </div>
                        <ul style={st.plainList}>
                          {(v.fb ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>USD</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Paid from</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                    {r?.n ? (
                                      <>
                                        <br />
                                        <span style={{ fontWeight: "600", color: "var(--wa)" }}>{r?.n}</span>
                                      </>
                                    ) : null}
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
                  <span style={{ fontWeight: "600", color: v.smC }}>{v.smA}</span> <span style={st.muted}>{v.sm}</span>
                  {v.inn ? (
                    <>
                      {" "}
                      <span style={st.muted}>{v.mgT}</span>
                    </>
                  ) : null}
                </p>
                <h4 style={st.h14}>Documents</h4>
                {v.inn ? (
                  <ul
                    style={{
                      listStyle: "none",
                      margin: "0",
                      padding: "0",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 270px), 1fr))",
                      gap: "6px",
                    }}
                  >
                    {(v.ds ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          padding: "8px 12px",
                          fontSize: "13px",
                          lineHeight: "1.45",
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <strong>{x?.a}</strong>
                        <span style={{ fontWeight: "600", color: x?.col }}>{x?.b}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {v.fun ? (
                  <ul
                    style={{
                      listStyle: "none",
                      margin: "0",
                      padding: "0",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 270px), 1fr))",
                      gap: "6px",
                    }}
                  >
                    {(v.fd ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          padding: "8px 12px",
                          fontSize: "13px",
                          lineHeight: "1.45",
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {x?.t}
                        {x?.n ? <span style={{ fontWeight: "600", color: "var(--wa)" }}>{x?.n}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {v.inn ? (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center" }}>
                      <span style={{ flex: "1 1 300px", minWidth: "0", fontSize: "13px", lineHeight: "1.5" }}>{v.csS}</span>
                      <button type="button" aria-pressed={v.csP} onClick={v.csF} style={st.choice}>
                        {v.csB}
                      </button>
                    </div>
                    {v.csO && true ? (
                      <ul
                        style={{
                          listStyle: "none",
                          margin: "0",
                          padding: "0",
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 270px), 1fr))",
                          gap: "6px",
                        }}
                      >
                        {(v.cs ?? []).map((x: Values, i0: number) => (
                          <li
                            key={i0}
                            style={{
                              border: "1px solid var(--ln)",
                              borderRadius: "8px",
                              padding: "8px 12px",
                              fontSize: "13px",
                              lineHeight: "1.45",
                              display: "flex",
                              flexDirection: "column",
                              gap: "2px",
                              overflowWrap: "anywhere",
                            }}
                          >
                            <span>{x?.a}</span>
                            <span style={st.muted}>{x?.b}</span>
                            <span style={{ fontWeight: "600", color: x?.col }}>{x?.c}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </>
                ) : null}
                {v.fun ? (
                  <>
                    <h4 style={st.h14}>Statements</h4>
                    <p style={st.smallMuted}>{v.fS}</p>
                    <ul style={st.plainListTight}>
                      {(v.fc ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            border: "1px solid var(--ln)",
                            borderRadius: "8px",
                            padding: "9px 12px",
                            fontSize: "13px",
                            lineHeight: "1.45",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {x?.t}
                          {x?.n ? <span style={{ fontWeight: "600", color: "var(--wa)" }}>{x?.n}</span> : null}
                        </li>
                      ))}
                    </ul>
                    {v.why_ ? <p style={st.tinyMutedText}>“Not cleared yet” is a note for you. The funder never reads it.</p> : null}
                  </>
                ) : null}
              </section>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Independent review of this exact content</h3>
                      <span style={st.pill}>Demo, proposed</span>
                    </div>
                    <p
                      id="rh1571"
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
                      {v.rh}
                    </p>
                    {v.hasD ? (
                      <dl style={st.factList}>
                        {(v.dcs ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    {v.noD ? <p style={st.smallMuted}>Changes to the draft never carry an earlier approval over.</p> : null}
                    {v.form ? (
                      <div style={st.stack12min}>
                        <div style={st.row}>
                          <button type="button" onClick={v.seeF} style={st.button}>
                            Open what the funder reads
                          </button>
                        </div>
                        <p style={st.smallMuted}>{v.seenT}</p>
                        <div id="dh1571" tabIndex={-1} style={st.stack8}>
                          <span style={{ fontSize: "13px", fontWeight: "600" }}>Decision</span>
                          <div role="group" aria-label="Decision" style={st.wrap8}>
                            {(v.dcp ?? []).map((o: Values, i0: number) => (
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
                        {v.err?.dc ? (
                          <p role="alert" id="e-dc1571" style={st.fieldError}>
                            {v.err?.dc}
                          </p>
                        ) : null}
                        <label style={st.fieldStack}>
                          Reason, at least 10 characters
                          <textarea
                            id="rs1571"
                            rows={2}
                            maxLength={2000}
                            value={v.rs}
                            onChange={v.setRs}
                            aria-invalid={v.inv?.err?.rs}
                            aria-describedby="e-rs1571"
                            style={st.textarea}
                          />
                        </label>
                        {v.err?.rs ? (
                          <p role="alert" id="e-rs1571" style={st.fieldError}>
                            {v.err?.rs}
                          </p>
                        ) : null}
                        {v.cnY ? (
                          <div id="cl1571" tabIndex={-1}>
                            <label style={st.checkRow}>
                              <input type="checkbox" checked={!!v.cnV} onChange={v.setCn} style={st.checkbox} />
                              <span>Condition CND-08: {v.cnT}</span>
                            </label>
                          </div>
                        ) : null}
                        {v.err?.cn ? (
                          <p role="alert" id="e-cn1571" style={st.fieldError}>
                            {v.err?.cn}
                          </p>
                        ) : null}
                        {v.cnO ? (
                          <>
                            <label style={st.fieldLabel}>
                              <span>Condition is due on {v.dueW}</span>
                              <input
                                type="date"
                                id="du1571"
                                value={v.due}
                                onChange={v.setDue}
                                aria-invalid={v.inv?.err?.due}
                                aria-describedby="e-du1571"
                                style={st.input}
                              />
                            </label>
                            {v.err?.due ? (
                              <p role="alert" id="e-du1571" style={st.fieldError}>
                                {v.err?.due}
                              </p>
                            ) : null}
                          </>
                        ) : null}
                        {v.cnM ? <p style={st.small}>QST-0011 is answered, so condition CND-08 is recorded as met.</p> : null}
                        <p style={st.smallMuted}>
                          T. Weber, independent validator, read only the funder’s view (simulated) and disagrees on one point: “Three months
                          between the survey and the maps is short.” This stays with an approval and never goes in the file.
                        </p>
                        <div style={st.row}>
                          <button type="button" onClick={v.decide} style={st.buttonPrimary}>
                            Record the decision
                          </button>
                          <button type="button" onClick={v.demoT} style={st.button}>
                            Use the demo text
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.mR ? (
                      <p id="mR1571" tabIndex={-1} role="status" style={st.callout}>
                        {v.mR}
                      </p>
                    ) : null}
                    {v.wR ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.swR} style={st.button}>
                          {v.wR}
                        </button>
                      </div>
                    ) : null}
                    <p style={st.tinyMutedText}>
                      The preparer never decides on their own work. A later change to an amount, the notice, a document, a right to share or
                      the reader needs a new review, also when the funder cannot see it.
                    </p>
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Revisions and decisions, kept</h3>
                      <span style={st.pill}>Demo data and simulated steps</span>
                    </div>
                    <ul style={st.plainListTight}>
                      {(v.past ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.disclosure}>
                          <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                            <span style={st.disclosureText}>
                              <span style={st.stackMin}>
                                <span style={st.strong14}>{r?.t}</span>
                                <span style={st.tinyMutedAny}>{r?.s}</span>
                              </span>
                              <span style={{ fontSize: "13px", fontWeight: "600", color: r?.col }}>{r?.r}</span>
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
                            <strong>Amounts, budget lines, notice, calculation, reader</strong>
                            <br />
                            requested, match, budget, notice, gap, audience
                            <br />
                            <span style={st.muted}>
                              Demo data. Rules from funding-workflow.ts in open pull request #1896, revision 6bab03412, checked on 24 Dec
                              2026. Not on main.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>What the funder reads, exact approval, conditions, dissent, checks at the file, offline check</strong>
                            <br />
                            previewApplication, packageDigest, decision, conditions, dissent
                            <br />
                            <span style={st.muted}>Same pull request. Calculated on this page.</span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Stored revisions and decisions</strong>
                            <br />
                            funding_records
                            <br />
                            <span style={st.muted}>
                              Proposed in open pull request #1986, revision 99eea88a7, checked on 24 Dec 2026. No page uses it. Here
                              everything lives in this page only.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Right to share the data of the runs behind the funding gap</strong>
                            <br />
                            unshareableSources
                            <br />
                            <span style={st.muted}>
                              Same pull request #1986: without it nothing is approved or exported. The right “Cash totals for a funder” is
                              demo data of this page.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>
                              Minimum and match of the notice, source and owner of a budget line, hidden content, search for confidential
                              prices, a hidden change ends the approval, overdue condition, opening the funder’s view first
                            </strong>
                            <br />
                            None yet
                            <br />
                            <span style={st.muted}>
                              Proposed on this page only. #1896 lets these cases through. The search finds exact names and amounts in
                              digits; a person reads the rest.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Cash need and first day below the reserve</strong>
                            <br />
                            needed, firstBreach
                            <br />
                            <span style={st.muted}>project_funding_gap.py on main, an offline reference (#1732)</span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Permitted costs</strong>
                            <br />
                            None yet
                            <br />
                            <span style={st.muted}>The demo notice does not state them. This page says so and stops nothing for it.</span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Demo fingerprint</strong>
                            <br />
                            None yet
                            <br />
                            <span style={st.muted}>Calculated here to show that content changed. It is not a security seal.</span>
                          </li>
                        </ul>
                      </>
                    ) : null}
                  </div>
                </div>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Make the file</h3>
                    <span style={st.pill}>Simulated, proposed</span>
                  </div>
                  <p
                    id="fh1571"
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
                    {v.stT}
                  </p>
                  <ul style={st.plainListTight}>
                    {(v.chks ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderTop: "1px solid var(--ln)",
                          paddingTop: "6px",
                          fontSize: "13px",
                          lineHeight: "1.45",
                          display: "flex",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          gap: "0 12px",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <strong>{x?.a}</strong>
                        <span style={{ fontWeight: "600", color: x?.col }}>{x?.s}</span>
                        {x?.bd ? <span style={{ flex: "1 1 100%", color: "var(--mu)" }}>{x?.bd}</span> : null}
                        {x?.bl ? <span style={{ flex: "1 1 100%", color: "var(--mu)", fontSize: "12px" }}>{x?.bl}</span> : null}
                      </li>
                    ))}
                  </ul>
                  {v.mkM ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.make} style={st.buttonPrimary}>
                        Make the file (simulated)
                      </button>
                    </div>
                  ) : null}
                  {v.mkP ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.make} style={st.button}>
                        Make the file (simulated)
                      </button>
                    </div>
                  ) : null}
                  {v.mF ? (
                    <p id="mF1571" tabIndex={-1} role="status" style={st.callout}>
                      {v.mF}
                    </p>
                  ) : null}
                  {v.wF ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.swF} style={st.button}>
                        {v.wF}
                      </button>
                    </div>
                  ) : null}
                  {v.hasF ? (
                    <div style={st.box}>
                      <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                        <span style={{ fontSize: "16px", fontWeight: "600", color: v.flC }}>{v.fl}</span>
                      </p>
                      <dl style={st.factList}>
                        {(v.flD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <label style={st.fieldLabel}>
                        Check the file offline
                        <select value={v.vf} onChange={v.setVf} id="vf1571" style={st.input}>
                          <option value="same">The file as it was made</option>
                          <option value="cent">One amount changed by one cent</option>
                          <option value="space">One extra space</option>
                          <option value="cut">Cut off after 200 characters</option>
                          <option value="old">Compared with revision 2</option>
                        </select>
                      </label>
                      <p style={st.smallMuted}>
                        <span style={{ fontWeight: "600", color: v.vfC }} role="status">
                          {v.vfT}
                        </span>
                      </p>
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.ftP} onClick={v.ftF} style={st.choice}>
                          {v.ftS}
                        </button>
                      </div>
                      {v.ftO ? (
                        <div
                          tabIndex={0}
                          role="region"
                          aria-label="File text"
                          className={css.num}
                          style={{
                            border: "1px solid var(--ln)",
                            borderRadius: "8px",
                            background: "var(--bg)",
                            padding: "10px",
                            maxHeight: "220px",
                            overflow: "auto",
                            fontSize: "12px",
                            lineHeight: "1.5",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.flX}
                        </div>
                      ) : null}
                      <p style={st.tinyMutedText}>
                        The file carries demo fingerprints of internal sources, no names or amounts of them. The owner still has to decide
                        whether a funder may get these.
                      </p>
                    </div>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hs1571" style={st.buttonHeld}>
                      ⊘ Submit to the funder
                    </button>
                    <button type="button" aria-disabled="true" aria-describedby="hs1571" style={st.buttonHeld}>
                      ⊘ Mark as submitted
                    </button>
                  </div>
                  <p id="hs1571" style={st.tinyMuted}>
                    Both are unavailable. A person submits on the funder’s own site and records it later, with the funder’s receipt. GeFi
                    never sends the file, contacts the funder or shares it outside.
                  </p>
                </section>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Later events that matter for this package</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  {v.lkY ? (
                    <>
                      <p style={st.smallMuted}>A test: nothing is changed. Each event adds to the ones above.</p>
                      <ul style={st.plainListTight}>
                        {(v.lk ?? []).map((x: Values, i0: number) => (
                          <li
                            key={i0}
                            style={{
                              border: "1px solid var(--ln)",
                              borderRadius: "8px",
                              padding: "9px 12px",
                              fontSize: "13px",
                              lineHeight: "1.45",
                              display: "flex",
                              flexDirection: "column",
                              gap: "2px",
                              overflowWrap: "anywhere",
                            }}
                          >
                            <span>
                              <strong>{x?.a}.</strong> {x?.b}
                            </span>
                            <span style={{ fontWeight: "600", color: x?.col }}>{x?.c}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  {v.lkN ? <p style={st.smallMuted}>No later event in this demo matters for this package.</p> : null}
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Refusal tests</h3>
                    <span style={st.pill}>Test, changes nothing</span>
                  </div>
                  <p style={st.smallMuted}>
                    Each test starts from one example: revision 3, approved by M. Haddad, condition met. It never touches your draft.
                  </p>
                  <label style={st.fieldLabel}>
                    What if
                    <select value={v.ts} onChange={v.setTs} id="ts1571" style={st.input}>
                      <option value="none">No change</option>
                      <option value="aud">Another audience</option>
                      <option value="mil">A milestone date moves by one day</option>
                      <option value="per">A statement may no longer be shared</option>
                      <option value="ver">A new version of a document</option>
                      <option value="let">The letter becomes confidential</option>
                      <option value="two">Both confidential prices are shown</option>
                      <option value="hid">The hidden split becomes 7,000 + 3,000</option>
                      <option value="one">Only one line stays confidential</option>
                      <option value="req">The request is one cent higher</option>
                      <option value="mat">The match line is one cent lower</option>
                      <option value="mbo">Match and match line are one cent lower</option>
                      <option value="pri">A statement names the price 6,500</option>
                      <option value="pop">A statement says 16,500 people</option>
                      <option value="rec">The notice cannot be checked again</option>
                      <option value="clo">The notice has closed</option>
                      <option value="run">RUN-2341 is no longer approved</option>
                      <option value="use">RUN-2341 was reviewed for board cash use only</option>
                      <option value="sha">The right to share the data of RUN-2341 ends</option>
                      <option value="cal">The cash calculation changed</option>
                      <option value="wri">Writing the file fails</option>
                      <option value="had">M. Haddad tries to make the file</option>
                      <option value="par">J. Park tries to make the file</option>
                      <option value="cei">The maximum falls to 55,000</option>
                      <option value="cop">The condition is open, last second of 8 Jan 2027</option>
                      <option value="cov">The condition is open on 9 Jan 2027</option>
                      <option value="r1">Last second of M. Haddad’s right, 31 Jan 2027</option>
                      <option value="r2">M. Haddad’s right ends after approving, 1 Feb 2027</option>
                      <option value="r3">M. Haddad decides after the right ended, 1 Feb 2027</option>
                      <option value="d1">One second before the deadline, K. Osei approved</option>
                      <option value="d2">At the deadline, K. Osei approved</option>
                    </select>
                  </label>
                  <p
                    id="tr1571"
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
                    <span style={{ fontWeight: "600", color: v.tsC }}>{v.tsT}</span>
                  </p>
                  {v.tsW ? <p style={st.small}>{v.tsW}</p> : null}
                  <p style={st.tinyMutedText}>{v.tsF}</p>
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.taP} onClick={v.taF} style={st.choice}>
                      {v.taS}
                    </button>
                  </div>
                  {v.taO ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>Every test: {v.taN}</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("34%")}>
                                Test
                              </th>
                              <th scope="col" style={st.columnHead("46%")}>
                                What happened
                              </th>
                              <th scope="col" style={st.columnHead("20%")}>
                                Result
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
                                  {r?.b}
                                </td>
                                <td className={css.num} style={st.cell}>
                                  <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      {v.narrow ? (
                        <div style={st.stack8}>
                          <div style={st.strong14}>Every test: {v.taN}</div>
                          <ul style={st.plainList}>
                            {(v.all ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>What happened</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Result</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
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
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>This grant does not close the payroll gap</h3>
                  <span style={st.pill}>Test date</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <p style={st.smallMuted}>
                    CALC-0118: USD 45,000.00 {v.gN}. A request is not cash and counts as 0. {v.gP}
                  </p>
                  <div style={st.stack8min}>
                    <label style={st.fieldLabel}>
                      If the grant were paid on
                      <input
                        type="date"
                        id="gd1571"
                        value={v.gd}
                        onChange={v.setGd}
                        aria-invalid={v.inv?.gdE}
                        aria-describedby="e-gd1571"
                        style={st.input}
                      />
                    </label>
                    {v.gdE ? (
                      <p role="alert" id="e-gd1571" style={st.fieldError}>
                        {v.gdE}
                      </p>
                    ) : null}
                    <p id="gp1571" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.gT}
                    </p>
                  </div>
                </div>
              </section>
            </>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1571" style={st.input}>
                  <option value="lindqvist">R. Lindqvist, analyst, prepares</option>
                  <option value="haddad">M. Haddad, reviewer</option>
                  <option value="okafor">A. Okafor, treasurer and owner</option>
                  <option value="osei">K. Osei, independent reviewer</option>
                  <option value="park">J. Park, read-only</option>
                </select>
              </label>
              {v.see ? (
                <label style={st.fieldLabel}>
                  Something is wrong when the file is made
                  <select value={v.ff} onChange={v.setFf} id="ff1571" style={st.input}>
                    <option value="">Nothing</option>
                    <option value="notice">The notice cannot be read, once</option>
                    <option value="write">Writing the file fails, once</option>
                    <option value="closed">The notice has closed</option>
                    <option value="run">RUN-2341 is no longer approved</option>
                    <option value="board">RUN-2341 was reviewed for board cash use only</option>
                    <option value="share">The data of RUN-2341 may no longer be shared</option>
                    <option value="calc">The cash calculation changed</option>
                  </select>
                </label>
              ) : null}
            </div>
            {v.see ? (
              <>
                {v.ckY ? (
                  <>
                    <p style={st.smallMuted}>Move the demo clock forward. Reset demo goes back to 15 Dec 2026.</p>
                    <div role="group" aria-label="Move the demo clock" style={st.wrap8}>
                      {(v.cks ?? []).map((o: Values, i0: number) => (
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
                  </>
                ) : null}
                {v.ckN ? <p style={st.smallMuted}>The clock is at its last moment. Reset demo goes back to 15 Dec 2026.</p> : null}
                {v.mD ? (
                  <p id="mD1571" tabIndex={-1} role="status" style={st.callout}>
                    {v.mD}
                  </p>
                ) : null}
              </>
            ) : null}
          </section>
          {v.see ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What you did in this demo</h3>
                <button type="button" onClick={v.reset} style={st.button}>
                  Reset demo
                </button>
              </div>
              {v.logNone ? <p style={st.smallMuted}>Nothing yet. Changes and decisions made on this page are listed here.</p> : null}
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
      ) : null}
      {v.isG ? (
        <section style={st.panel}>
          <div style={st.rowBetween}>
            <h3 style={st.h15}>Nothing to show here</h3>
          </div>
          <p style={st.text}>
            There is nothing to show here for {v.denW}. This person has no access. {v.denR}A. Okafor, the project owner, decides who has
            access.
          </p>
        </section>
      ) : null}
      {v.isA?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>The file of revision 3 is ready for manual submission</h3>
          </div>
          <p style={st.lead}>
            Simulated. M. Haddad approved this exact content, A. Okafor confirmed the match, and every check was repeated when the file was
            made. A person now submits it on the funder’s own site. GeFi sends nothing and records no submission.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              See the finished package
            </button>
          </div>
        </div>
      ) : null}
      {v.isA?.empty ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ○
            </span>
            <h3 style={st.h18}>No saved call yet</h3>
          </div>
          <p style={st.lead}>
            An application starts from a call saved in the shortlist. Without one there is no budget and no checklist. This is a test view:
            the demo shortlist does hold one call.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page without a saved call
            </button>
          </div>
        </div>
      ) : null}
      {v.isA?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Preparing what the funder reads</h3>
          </div>
          <p style={st.lead}>
            Confidential lines are being merged, and statements and documents are being checked. The funder’s view stays blank until every
            check is done. This state is for the demo; the check itself is instant.
          </p>
          <div aria-hidden="true" style={st.skeleton92} />
          <div aria-hidden="true" style={st.skeleton76} />
          <div aria-hidden="true" style={st.skeleton84} />
          <div aria-hidden="true" style={st.skeleton60} />
        </div>
      ) : null}
      {v.isA?.denied ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>There is nothing to show here</h3>
          </div>
          <p style={st.lead}>
            J. Park, read-only, was not given access to this application. A read-only member can see a grant application only if access to
            it is given separately. A. Okafor, the project owner, decides who has access. No back end checks this rule yet.
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimaryBase}>
              See the page as J. Park
            </button>
          </div>
        </div>
      ) : null}
      {v.isA?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>The notice changed after the approval</h3>
          </div>
          <p style={st.lead}>
            Simulated. Notice revision 4 lowers the maximum to USD 55,000.00. The approved request is USD 60,000.00, so the approval of
            revision 3 does not count and its file must not be submitted. R. Lindqvist lowers the request, then M. Haddad reviews again.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See what has to change
            </button>
          </div>
        </div>
      ) : null}
      {v.isA?.recovery ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ↺
            </span>
            <h3 style={st.h18}>No file was made</h3>
          </div>
          <p style={st.lead}>
            Simulated. The notice could not be checked again when the file was made. Revision 3 and its approval are unchanged. R. Lindqvist
            or A. Okafor can try again.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Go to the failed attempt
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1571() {
  return <IssueScreen issue={1571} screen={Screen} context={Context} view={View} />;
}
