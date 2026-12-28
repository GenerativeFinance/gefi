"use client";
// #1537 Source permission decision for a dataset version
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1537.mjs";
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
        <div style={st.tinyNote}>/workspace/datasets</div>
        <h2 style={st.title}>What may this data be used for?</h2>
        <p style={st.intro}>Choose a version, a purpose and a reader. Demo terms, and nothing is sent.</p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label="Answer for the chosen use" value={v.k1} note={v.k1s} />
          <Kpi label="Term that decides" value={v.k2} note={v.k2s} />
          <Kpi label="Last day of the terms" value={v.k3} note={v.k3s} />
          <Kpi label="Main uses the terms permit" value={v.k4} note={v.k4s} />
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
              <p id="dn1537" tabIndex={-1} role="status" style={st.answer}>
                Your role, read-only, is not covered.
              </p>
              <p style={st.text}>There is nothing here for you to see. To continue, choose another person under Demo conditions.</p>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>May this version be used for this purpose and this reader?</h3>
                  <span style={st.pill}>Calculated here with a proposed rule</span>
                </div>
                <p id="hd1537" tabIndex={-1} role="status" style={st.answerLarge}>
                  <span style={{ color: v.hC }}>{v.hA}</span> {v.hT}
                </p>
                <p
                  id="hw1537"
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
                  {v.hP}
                </p>
                {v.fltT ? (
                  <div
                    id="ft1537"
                    tabIndex={-1}
                    role="alert"
                    style={{
                      border: "1px solid var(--bad)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      fontSize: "14px",
                      lineHeight: "1.5",
                      overflowWrap: "anywhere",
                    }}
                  >
                    <span>{v.fltT}</span>
                    <div style={st.row}>
                      {v.tryM ? (
                        <button type="button" onClick={v.tryGo} style={st.buttonPrimary}>
                          Try again
                        </button>
                      ) : null}
                      {v.tryP ? (
                        <button type="button" onClick={v.tryGo} style={st.button}>
                          Try again
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div
                    style={{
                      border: "1px solid var(--control-border)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      minWidth: "0",
                    }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Dataset version
                        <select value={v.v} onChange={v.setV} id="v1537" style={st.input}>
                          <option value="">Choose a version</option>
                          <option value="ds31">DS-031 v3, synthetic demo ledger</option>
                          <option value="ds52">DS-052 v1, Northwind demo cash records</option>
                          <option value="ds5283">DS-052 v1 with DS-083 v1, two organisations</option>
                          <option value="ds83">DS-083 v1, partner payment timing</option>
                          <option value="ds832">DS-083 v2, a version without terms</option>
                          <option value="ds84">DS-084 v1, old payment history</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        Reader
                        <select value={v.r} onChange={v.setR} id="r1537" style={st.input}>
                          <option value="in">Nobody outside, used inside GeFi</option>
                          <option value="Board">The board, as an export file</option>
                          <option value="S-Brandt">S. Brandt, Harbour Advisory (demo)</option>
                        </select>
                      </label>
                    </div>
                    {v.hasV ? (
                      <div style={st.stack8min}>
                        <h4 style={st.h14}>What is used</h4>
                        <div role="group" aria-label="What is used" style={st.wrap8}>
                          {(v.whs ?? []).map((o: Values, i0: number) => (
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
                    ) : null}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Purpose
                        <select value={v.pu} onChange={v.setPu} id="pu1537" style={st.input}>
                          <option value="synthetic_evaluation">Synthetic evaluation</option>
                          <option value="board_reporting">Board reporting</option>
                          <option value="committee_due_diligence">Committee due diligence</option>
                          <option value="entry_suggestion">Entry suggestion</option>
                          <option value="marketing">Marketing</option>
                        </select>
                      </label>
                      {v.isIn ? (
                        <label style={st.fieldLabel}>
                          What is done inside
                          <select value={v.op} onChange={v.setOp} id="op1537" style={st.input}>
                            <option value="historical_replay">Test a model on past data</option>
                            <option value="compute">Calculate</option>
                            <option value="derived_statistics">Make totals</option>
                            <option value="cache">Keep a temporary copy</option>
                            <option value="store">Store</option>
                            <option value="ingest">Bring in</option>
                            <option value="ai_inference">Let the assistant read it</option>
                            <option value="ai_training">Train a model</option>
                          </select>
                        </label>
                      ) : null}
                    </div>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.mcP} onClick={v.mcF} style={st.choice}>
                        {v.mcT}
                      </button>
                    </div>
                    {v.mcL ? <p style={st.small}>{v.mcL}</p> : null}
                    {v.mcO ? (
                      <>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Person who does the work
                            <select value={v.pe} onChange={v.setPe} id="pe1537" style={st.input}>
                              <option value="R-Lindqvist">R. Lindqvist, analyst</option>
                              <option value="M-Haddad">M. Haddad, reviewer</option>
                              <option value="A-Okafor">A. Okafor, treasurer and owner</option>
                              <option value="T-Weber">T. Weber, independent validator</option>
                              <option value="J-Park">J. Park, read-only</option>
                              <option value="Outside-person">Somebody outside the project</option>
                            </select>
                          </label>
                          <label style={st.fieldLabel}>
                            Project
                            <select value={v.pr} onChange={v.setPr} id="pr1537" style={st.input}>
                              <option value="PRJ-014">PRJ-014, Atlas Runway Plan</option>
                              <option value="PRJ-019">PRJ-019, control project</option>
                            </select>
                          </label>
                          <label style={st.fieldLabel}>
                            Place of use
                            <select value={v.pl} onChange={v.setPl} id="pl1537" style={st.input}>
                              <option value="US">United States</option>
                              <option value="NO">Norway</option>
                              <option value="CA">Canada</option>
                            </select>
                          </label>
                          <label style={st.fieldLabel}>
                            Day of use<span style={st.lightMuted}>{v.dayW}</span>
                            <input
                              type="date"
                              id="day1537"
                              value={v.day}
                              onChange={v.setDay}
                              aria-invalid={v.inv?.eDay}
                              aria-describedby="e-day1537"
                              style={st.input}
                            />
                          </label>
                        </div>
                        {v.eDay ? (
                          <p role="alert" id="e-day1537" style={st.fieldError}>
                            {v.eDay}
                          </p>
                        ) : null}
                        <p style={st.tinyMutedText}>
                          GeFi’s proposed rule receives the person and the project but does not check them. This page checks both first, as
                          an addition proposed here.
                        </p>
                      </>
                    ) : null}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <h4 style={st.h14}>The decision behind this answer</h4>
                    <dl style={st.factList}>
                      {(v.slip ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {v.drecO ? (
                      <dl style={st.factList}>
                        {(v.slip2 ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    <p style={st.small}>{v.keptT}</p>
                    {v.rckO ? (
                      <>
                        {v.aK?.no ? (
                          <>
                            <p style={st.small}>{v.aK?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.aK?.sw} style={st.button}>
                                {v.aK?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.aK?.yes ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.rckGo} style={st.buttonPrimary}>
                              Ask again (simulated)
                            </button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {v.mA ? (
                      <p id="ma1537" tabIndex={-1} role="status" style={st.callout}>
                        {v.mA}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.drecP} onClick={v.drecF} style={st.choice}>
                        {v.drecT}
                      </button>
                    </div>
                    <p style={st.text}>
                      <strong>Next:</strong> {v.nxT}
                    </p>
                    <div style={st.row}>
                      {v.shT ? (
                        <button type="button" onClick={v.shGo} style={st.button}>
                          Show the permitted total (DS-052, S. Brandt)
                        </button>
                      ) : null}
                      {v.drM ? (
                        <button type="button" onClick={v.drGo} style={st.buttonPrimary}>
                          Draft a change request
                        </button>
                      ) : null}
                      {v.drB ? (
                        <button type="button" onClick={v.drGo} style={st.button}>
                          Draft a change request
                        </button>
                      ) : null}
                      <button type="button" aria-disabled="true" aria-describedby="hx1537" style={st.buttonHeld}>
                        ⊘ Export to the board
                      </button>
                    </div>
                    <p id="hx1537" style={st.tinyMuted}>
                      Export is unavailable. No screen or job makes this file.
                    </p>
                    {v.drS ? (
                      <>
                        {v.aD?.no ? (
                          <>
                            <p style={st.small}>{v.aD?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.aD?.sw} style={st.button}>
                                {v.aD?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.aD?.yes ? <></> : null}
                      </>
                    ) : null}
                    {v.mD ? (
                      <p id="md1537" tabIndex={-1} role="status" style={st.callout}>
                        {v.mD}
                      </p>
                    ) : null}
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What is the difference between allowed and refused?</h3>
                  <span style={st.pill}>Calculated here with a proposed rule</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: "12px",
                    alignItems: "stretch",
                  }}
                >
                  {(v.tri ?? []).map((x: Values, i0: number) => (
                    <div
                      key={i0}
                      style={{
                        border: "1px solid var(--ln)",
                        borderTop: `4px solid ${x?.c}`,
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                        minWidth: "0",
                      }}
                    >
                      <h4 style={st.h14}>{x?.t}</h4>
                      <span
                        className={css.num}
                        style={{ fontSize: "18px", lineHeight: "1.5", fontWeight: "600", color: x?.c, overflowWrap: "anywhere" }}
                      >
                        {x?.a}
                      </span>
                      <p style={st.small}>{x?.w}</p>
                      <p style={st.smallMuted}>
                        {x?.d1}
                        <br />
                        {x?.d2}
                        <br />
                        {x?.d3}
                      </p>
                      <div style={{ marginTop: "auto" }}>
                        <button type="button" onClick={x?.go} aria-label={x?.al} style={st.button}>
                          Open this question
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <p style={st.small}>{v.triN}</p>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.sfP} onClick={v.sfF} style={st.choice}>
                    {v.sfT}
                  </button>
                  <button type="button" aria-pressed={v.alP} onClick={v.alF} style={st.choice}>
                    {v.alT}
                  </button>
                  <button type="button" aria-pressed={v.rtP} onClick={v.rtF} style={st.choice}>
                    {v.rtT}
                  </button>
                </div>
                {v.sfO ? (
                  <div style={st.box}>
                    <h4 style={st.h14}>If the DS-052 total were shared: what the terms and this demo fix</h4>
                    <dl style={st.factList}>
                      {(v.sfD ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="hs1537" style={st.buttonHeld}>
                        ⊘ Send to S. Brandt
                      </button>
                    </div>
                    <p id="hs1537" style={st.tinyMuted}>
                      Unavailable. No link, file or message is made. Finished board #1553 says the terms, the identity of S. Brandt and the
                      permission to share outside are not checked and not approved by anyone. The approval of A. Okafor for this share is
                      missing too.
                    </p>
                  </div>
                ) : null}
                {v.alO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>All {v.alN} questions with a decision number</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("13%")}>
                              Decision
                            </th>
                            <th scope="col" style={st.columnHead("34%")}>
                              Question
                            </th>
                            <th scope="col" style={st.columnHead("21%")}>
                              Answer
                            </th>
                            <th scope="col" style={st.columnHead("14%")}>
                              Term
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              Terms decided by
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
                        <div style={st.strong14}>All {v.alN} questions with a decision number</div>
                        <ul style={st.plainList}>
                          {(v.all ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Question</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Answer</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Term</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Terms decided by</dt>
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
                {v.rtO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Four sets of demo terms</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("23%")}>
                              Source
                            </th>
                            <th scope="col" style={st.columnHead("17%")}>
                              Terms
                            </th>
                            <th scope="col" style={st.columnHead("17%")}>
                              Last day
                            </th>
                            <th scope="col" style={st.columnHead("9%")}>
                              Places
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              Decided by
                            </th>
                            <th scope="col" style={st.columnHead("16%")}>
                              When they end
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.trm ?? []).map((r: Values, i0: number) => (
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
                              <td className={css.num} style={st.cell}>
                                {r?.e}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.f}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Four sets of demo terms</div>
                        <ul style={st.plainList}>
                          {(v.trm ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Terms</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Last day</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Places</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Decided by</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.e}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>When they end</dt>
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
                    <p style={st.small}>
                      A. Okafor decides the terms of the Northwind sources, but cannot change the terms of Fjord Data Cooperative (demo).
                      “Last day” means the terms stop at 00:00 UTC the next day.
                    </p>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Ten separate rights. One never implies another</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("28%")}>
                              Right
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              DS-031 v3
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              DS-052 v1
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              DS-083 v1
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              DS-084 v1
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.rts ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Ten separate rights. One never implies another</div>
                        <ul style={st.plainList}>
                          {(v.rts ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>DS-031 v3</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>DS-052 v1</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>DS-083 v1</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>DS-084 v1</dt>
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
                    <p style={st.small}>{v.rtN}</p>
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which source columns does each result come from, and why does hiding a name not help?</h3>
                  <span style={st.pill}>Calculated here with a proposed rule</span>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Every source behind a result has to say yes</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("19%")}>
                          Result
                        </th>
                        <th scope="col" style={st.columnHead("31%")}>
                          Source columns
                        </th>
                        <th scope="col" style={st.columnHead("19%")}>
                          How it is made
                        </th>
                        <th scope="col" style={st.columnHead("31%")}>
                          May it go outside?
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.res ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Every source behind a result has to say yes</div>
                    <ul style={st.plainList}>
                      {(v.res ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Source columns</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>How it is made</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>May it go outside?</dt>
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
                <div style={st.columns}>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>The question chosen above</h4>
                    <ul style={st.plainList}>
                      {(v.path ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                            borderLeft: `3px solid ${x?.c}`,
                          }}
                        >
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                    <p style={st.small}>{v.pathN}</p>
                  </div>
                  <div
                    style={{
                      border: "1px solid var(--control-border)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      minWidth: "0",
                    }}
                  >
                    <h4 style={st.h14}>The board file with names hidden</h4>
                    <p id="mk1537" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.mkT}
                    </p>
                    <p style={st.small}>
                      Hiding a name still sends the lines out. The invoice number and the amount are lines too, and the terms refuse passing
                      them on.
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.mqP} onClick={v.mqF} style={st.choice}>
                        {v.mqT}
                      </button>
                    </div>
                    {v.mqO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>DS-031 v3, column by column</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("34%")}>
                                  Column
                                </th>
                                <th scope="col" style={st.columnHead("30%")}>
                                  As lines
                                </th>
                                <th scope="col" style={st.columnHead("36%")}>
                                  With names hidden
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.msk ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>DS-031 v3, column by column</div>
                            <ul style={st.plainList}>
                              {(v.msk ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>As lines</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>With names hidden</dt>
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
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What if the terms change after the work has started?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="rv1537" tabIndex={-1} role="status" style={st.answer}>
                  {v.rvT}
                </p>
                <div style={st.columns}>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>15 Dec 2026, UTC</h4>
                    <ol style={st.plainList}>
                      {(v.tl ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                            borderLeft: `3px solid ${x?.c}`,
                          }}
                        >
                          <strong className={css.num}>{x?.a}</strong> {x?.b}
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div
                    style={{
                      border: "1px solid var(--control-border)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      minWidth: "0",
                    }}
                  >
                    {v.rvA ? (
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
                            <label style={st.fieldLabel}>
                              What revision 2 of the DS-052 terms does
                              <select value={v.rk} onChange={v.setRk} id="rk1537" style={st.input}>
                                <option value="withdraw">Withdraws reporting outside</option>
                                <option value="end">Ends every right</option>
                                <option value="widen">Adds Canada as a place</option>
                              </select>
                            </label>
                            <div style={st.row}>
                              <button type="button" onClick={v.rvGo} style={st.buttonPrimary}>
                                Record revision 2 (simulated)
                              </button>
                            </div>
                          </>
                        ) : null}
                      </>
                    ) : null}
                    {v.rvB ? (
                      <>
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
                            <button type="button" onClick={v.ckGo} style={st.buttonPrimary}>
                              Ask both permissions again (simulated)
                            </button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {v.rvN ? <p style={st.small}>{v.rvN}</p> : null}
                    {v.mR ? (
                      <p id="mr1537" tabIndex={-1} role="status" style={st.callout}>
                        {v.mR}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.cxP} onClick={v.cxF} style={st.choice}>
                        {v.cxT}
                      </button>
                      <button type="button" aria-pressed={v.vhP} onClick={v.vhF} style={st.choice}>
                        {v.vhT}
                      </button>
                    </div>
                  </div>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.itC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("30%")}>
                          Test item
                        </th>
                        <th scope="col" style={st.columnHead("18%")}>
                          Decision
                        </th>
                        <th scope="col" style={st.columnHead("22%")}>
                          Now
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          What happens to it
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.its ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>{v.itC}</div>
                    <ul style={st.plainList}>
                      {(v.its ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Decision</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Now</dt>
                              <dd className={css.num} style={st.factValue}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What happens to it</dt>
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
                {v.vhO ? (
                  <ul style={st.plainListTight}>
                    {(v.vh ?? []).map((r: Values, i0: number) => (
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
                ) : null}
                {v.cxO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Test: each change to the DS-052 terms, asked again at 12:00 UTC</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("27%")}>
                              Change
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Three outside items
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Reading inside
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              Action
                            </th>
                            <th scope="col" style={st.columnHead("15%")}>
                              Fingerprint kept
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.cxs ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Test: each change to the DS-052 terms, asked again at 12:00 UTC</div>
                        <ul style={st.plainList}>
                          {(v.cxs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Three outside items</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Reading inside</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Action</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Fingerprint kept</dt>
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
                    <p style={st.smallMuted}>{v.cxN}</p>
                    <p style={st.smallMuted}>
                      Known gap in the proposed rule: it keeps no memory. If terms are withdrawn and later restored, it would accept the
                      first permission again. This page adds a stop: after an answer of no, only a new question can give a yes. GeFi has no
                      waiting deliveries to outsiders and no restricted links today, and nothing in it stops or deletes them.
                    </p>
                  </>
                ) : null}
              </section>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What happens when access has ended?</h3>
                    <span style={st.pill}>Test on demo data</span>
                  </div>
                  <p id="en1537" tabIndex={-1} role="status" style={st.answer}>
                    {v.enT}
                  </p>
                  <ul style={st.plainList}>
                    {(v.ens ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          fontSize: "13px",
                          lineHeight: "1.5",
                          paddingLeft: "10px",
                          overflowWrap: "anywhere",
                          borderLeft: `3px solid ${x?.c}`,
                        }}
                      >
                        <strong className={css.num}>{x?.a}</strong> {x?.b}
                      </li>
                    ))}
                  </ul>
                  <p style={st.small}>{v.enP}</p>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hd21537" style={st.buttonHeld}>
                      ⊘ Delete the saved result
                    </button>
                  </div>
                  <p id="hd21537" style={st.tinyMuted}>
                    Unavailable. Nothing in GeFi carries out a hold or a deletion of this kind. It is planned under #1253.
                  </p>
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What if two organisations disagree?</h3>
                    <span style={st.pill}>Calculated here</span>
                  </div>
                  <p id="pa1537" tabIndex={-1} role="status" style={st.answer}>
                    {v.paT}
                  </p>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Cash after late payment, DEC-0915 and DEC-0918</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("34%")}>
                            Source
                          </th>
                          <th scope="col" style={st.columnHead("33%")}>
                            To S. Brandt
                          </th>
                          <th scope="col" style={st.columnHead("33%")}>
                            Calculated inside
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.par ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th scope="row" style={st.cellHead}>
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cell}>
                              <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                            </td>
                            <td className={css.num} style={st.cell}>
                              <span style={{ fontWeight: "600", color: r?.col2 }}>{r?.c}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>Cash after late payment, DEC-0915 and DEC-0918</div>
                      <ul style={st.plainList}>
                        {(v.par ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>To S. Brandt</dt>
                                <dd className={css.num} style={st.factValue}>
                                  <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Calculated inside</dt>
                                <dd className={css.num} style={st.factValue}>
                                  <span style={{ fontWeight: "600", color: r?.col2 }}>{r?.c}</span>
                                </dd>
                              </div>
                            </dl>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <p style={st.small}>{v.paP}</p>
                  <label style={st.checkRow}>
                    <input type="checkbox" checked={!!v.cf} onChange={v.setCf} style={st.checkbox} />
                    Test: Fjord’s own copy of the terms names Norway only
                  </label>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hf1537" style={st.buttonHeld}>
                      ⊘ Ask Fjord Data Cooperative (demo)
                    </button>
                  </div>
                  <p id="hf1537" style={st.tinyMuted}>
                    Unavailable. No message leaves GeFi.
                  </p>
                </section>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Would a page, an interface, a job and an export give the same answer?</h3>
                  <span style={st.pill}>Proposed, not in the product</span>
                </div>
                <p id="ca1537" tabIndex={-1} role="status" style={st.answer}>
                  {v.caT}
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
                    Question
                    <select value={v.cq} onChange={v.setCq} id="cq1537" style={st.input}>
                      <option value="backtest">DEC-0911, test on past data</option>
                      <option value="board_rows">DEC-0912, lines for the board</option>
                      <option value="total">DEC-0913, total for S. Brandt</option>
                      <option value="ended">DEC-0914, data with ended access</option>
                      <option value="partner">DEC-0915, total from two organisations</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Test a fault
                    <select value={v.cz} onChange={v.setCz} id="cz1537" style={st.input}>
                      <option value="">No fault</option>
                      <option value="export_no_recipient">The export leaves out the reader</option>
                      <option value="job_old_time">The job uses its start time, 10:30</option>
                    </select>
                  </label>
                </div>
                {v.czN ? <p style={st.small}>{v.czN}</p> : null}
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.caC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("25%")}>
                          Who asks
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Answer
                        </th>
                        <th scope="col" style={st.columnHead("36%")}>
                          Reason
                        </th>
                        <th scope="col" style={st.columnHead("23%")}>
                          Demo fingerprint
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cal ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>{v.caC}</div>
                    <ul style={st.plainList}>
                      {(v.cal ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Answer</dt>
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
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Demo fingerprint</dt>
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
                <p style={st.small}>
                  {v.caP} <strong>Proposed, and nothing calls it yet.</strong> Calculated here four times with one rule. In GeFi today no
                  interface, screen, job or export calls this rule. Agreement is a goal, not a result.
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
                <select value={v.who} onChange={v.setWho} id="who1537" style={st.input}>
                  <option value="rl">R. Lindqvist, analyst, asks the questions</option>
                  <option value="mh">M. Haddad, reviewer</option>
                  <option value="ao">A. Okafor, treasurer and owner, decides the Northwind terms</option>
                  <option value="jp">J. Park, read-only</option>
                </select>
              </label>
              {v.ok ? (
                <label style={st.fieldLabel}>
                  Fault in the DS-052 terms
                  <select value={v.fa} onChange={v.setFa} id="fa1537" style={st.input}>
                    <option value="">No fault</option>
                    <option value="unreadable">The record cannot be read</option>
                    <option value="removed">The record is gone</option>
                  </select>
                </label>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.ok ? (
                <>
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
                            <strong>Answer, reasons, terms in force, asking again, hold or delete, whether the fingerprint is kept</strong>
                            <br />
                            outcome, reasons, sources, reviewOwner, amended, action
                            <br />
                            <span style={st.muted}>
                              Proposed: open pull request #1850, revision e09a95e84, checked on 24 Dec 2026. Offline: no route, storage,
                              job, screen or export calls it. This page calculates with a copy of its rule.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>
                              Check of person and project, decision numbers, versions, clause numbers, asking again after a stop, the four
                              ways to ask
                            </strong>
                            <br />
                            None yet
                            <br />
                            <span style={st.muted}>
                              Proposed on this page only. The rule in #1850 returns a source, a revision, a reason and who decides.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Terms, dates, places, rights</strong>
                            <br />
                            sourceId, sourceVersion, revision, recordedAt, effectiveFrom, effectiveUntil, territories, grants
                            <br />
                            <span style={st.muted}>
                              Demo data, not a real agreement. The right to use DS-031 is a demo assumption on finished board #1546. The
                              open decision there is about data the outside adapter makes from DS-031, not about Northwind’s own totals,
                              which finished board #1554 uses inside.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>What GeFi has today</strong>
                            <br />
                            evaluateUse, currentDatasetUse
                            <br />
                            <span style={st.muted}>
                              On main: a versioned dataset policy with uses, outputs, dates and an action for existing results. It has no
                              reader, role, purpose, place or clause. Several places ask it, each with its own fixed question.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Data classes and first sources</strong>
                            <br />
                            None yet
                            <br />
                            <span style={st.muted}>
                              #1257 data classes, first sources and licence routing. The owner answered all six rows on 23 and 25 Dec 2026, later than the clock of this demo. Counsel has not reviewed the answers.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Demo fingerprint</strong>
                            <br />
                            None yet
                            <br />
                            <span style={st.muted}>
                              A short label that changes with the content, the time asked included. It is not a security seal.
                            </span>
                          </li>
                        </ul>
                      </>
                    ) : null}
                  </div>
                </>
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
            <h3 style={st.h18}>DEC-0911: the test inside is permitted</h3>
          </div>
          <p style={st.lead}>
            DS-031 v3 may be used to test a model on past data, for synthetic evaluation. The last day is 31 Mar 2027. Next, R. Lindqvist
            can look at the runs of PRJ-014. This page starts nothing, and no decision number is attached to a run in GeFi today. This is an
            example: the button resets the demo and opens it as R. Lindqvist.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open DEC-0911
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
            <h3 style={st.h18}>Choose a dataset version</h3>
          </div>
          <p style={st.lead}>
            No version is chosen, so there is no answer and nothing is allowed. Choose a version to see what its terms say. This is an
            example: the button resets the demo and clears the version, as R. Lindqvist.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              Go to the version field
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
            <h3 style={st.h18}>Checking the terms</h3>
          </div>
          <p style={st.lead}>
            Person, organisation, project, purpose, use, version, reader, place and time are being checked. No answer is shown yet, and
            nothing is allowed until there is one. This is an example, and the demo keeps its state.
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
            Your role, read-only, is not covered. There is nothing here for you to see. This is what J. Park sees on every tab. The button
            resets the demo and switches the viewer to J. Park.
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
            <h3 style={st.h18}>The terms changed after this decision</h3>
          </div>
          <p style={st.lead}>
            DEC-0913 version 1 was permitted at 10:20 UTC. At 11:30 UTC A. Okafor withdrew reporting outside (simulated). Version 1 may no
            longer be used. When R. Lindqvist asks again, version 2 is refused. Version 1 stays readable. This is an example: the button
            resets the demo and opens it as R. Lindqvist.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Open the changed terms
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
            <h3 style={st.h18}>The terms cannot be read</h3>
          </div>
          <p style={st.lead}>
            The DS-052 terms cannot be read, so every use is refused, also of other sources. Your choices, DS-031 v3 and the board, are
            kept. “Try again” loads readable terms. The answer for the board is still no after that, because of the terms themselves. This
            is an example: the button resets the demo and opens it as R. Lindqvist.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open the question and try again
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1537() {
  return <IssueScreen issue={1537} screen={Screen} context={Context} view={View} />;
}
