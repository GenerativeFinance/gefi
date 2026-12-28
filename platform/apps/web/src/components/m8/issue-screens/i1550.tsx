"use client";
// #1550 Reconciled 13-week cash review by entity
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1550.mjs";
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
        <div style={st.tinyNote}>{v.hdP ? <>Atlas Runway Plan / </> : null}Scenario Studio / Cash review</div>
        <h2 style={st.title}>Cash review: 1 January to 4 April 2027</h2>
        <p style={st.intro}>
          13 weeks of each company’s spendable cash, day by day, in its own currency. The first week starts on Friday 1 January and ends on
          Sunday 10 January.
        </p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label="First shortfall" value={v.k1} note={v.k1s} />
          <Kpi label="US Operations needs" value={v.k2} note={v.k2s} />
          <Kpi label="Europe needs" value={v.k3} note={v.k3s} />
          <Kpi label="Lowest group total" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.den ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>You cannot open this cash review</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <p id="den1550" tabIndex={-1} role="status" style={st.answer}>
                J. Park can only read, and has no access to this review.
              </p>
              <p style={st.text}>
                No amounts, companies or shortfalls are shown. A group total would give away a company’s figure by subtraction, so it is
                hidden too. The list of actions is also hidden, because it can hold amounts.
              </p>
              <p style={st.text}>
                Ask A. Okafor, who owns the project. Access for one company at a time is proposed and does not exist today.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.undeny} style={st.button}>
                  Go back as R. Lindqvist
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which company runs short, on what day, and by how much?</h3>
                  <span style={st.pill}>Calculated here, demo data</span>
                </div>
                {v.late ? (
                  <div
                    id="late1550"
                    tabIndex={-1}
                    role="status"
                    style={{
                      border: "1px solid var(--wa)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      fontSize: "14px",
                      lineHeight: "1.5",
                    }}
                  >
                    <strong>Newer records exist.</strong>
                    <span>
                      One receipt recorded on 15 Dec 2026 is not in this forecast. The revised forecast stays exactly as it was on 14 Dec.
                      Including the receipt needs a third forecast beside the first two.
                    </span>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="f31550" style={st.buttonHeld}>
                        ⊘ Make a third forecast
                      </button>
                    </div>
                    <p id="f31550" style={st.tinyMuted}>
                      Unavailable. GeFi has no way to build a dated company forecast from new records. The original and revised forecasts
                      are kept.
                    </p>
                  </div>
                ) : null}
                <p id="hd1550" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <p style={st.text}>{v.hP}</p>
                  <label style={st.fieldLabel}>
                    Forecast used on this screen
                    <select value={v.rev} onChange={v.setRev} id="rev1550" style={st.input}>
                      <option value="2">Revised, 14 Dec 2026</option>
                      <option value="1">Original, 27 Nov 2026</option>
                    </select>
                  </label>
                </div>
                {v.dfO ? (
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
                    <strong style={{ fontSize: "14px" }}>{v.dfT}</strong>
                    <p style={st.smallMuted}>{v.dfC}</p>
                    {v.dfV ? <p style={st.smallMuted}>{v.dfS}</p> : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.dfG} style={st.button}>
                        {v.dfB}
                      </button>
                    </div>
                  </div>
                ) : null}
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Lowest point in the 13 weeks, each company in its own currency</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("23%")}>
                          Company
                        </th>
                        <th scope="col" style={st.columnHead("16%", "right")}>
                          Lowest spendable
                        </th>
                        <th scope="col" style={st.columnHead("12%", "right")}>
                          Minimum
                        </th>
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          Funding needed
                        </th>
                        <th scope="col" style={st.columnHead("9%")}>
                          When
                        </th>
                        <th scope="col" style={st.columnHead("26%")}>
                          Why
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cos ?? []).map((r: Values, i0: number) => (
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
                            <strong>{r?.d}</strong>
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
                    <div style={st.strong14}>Lowest point in the 13 weeks, each company in its own currency</div>
                    <ul style={st.plainList}>
                      {(v.cos ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Lowest spendable</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Minimum</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Funding needed</dt>
                              <dd className={css.num} style={st.factValue}>
                                <strong>{r?.d}</strong>
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>When</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Why</dt>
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
                {v.chO ? (
                  <>
                    <h4 style={st.h14}>Choices for A. Okafor to weigh, outside GeFi. None is recommended here.</h4>
                    <ul
                      style={{
                        margin: "0",
                        paddingLeft: "18px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        fontSize: "14px",
                        lineHeight: "1.5",
                      }}
                    >
                      {(v.chs ?? []).map((c: Values, i0: number) => (
                        <li key={i0}>
                          <strong>{c?.a}</strong> {c?.b}
                        </li>
                      ))}
                    </ul>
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
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>US Operations, 15 January</h3>
                    <span style={st.pill}>Calculated here, demo data</span>
                  </div>
                  <div role="group" aria-label="What the bank posts first" style={st.wrap8}>
                    {(v.ords ?? []).map((o: Values, i0: number) => (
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
                  <p id="us1550" tabIndex={-1} role="status" style={st.answer}>
                    {v.uT}
                  </p>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>The day, step by step, USD</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("48%")}>
                            Step
                          </th>
                          <th scope="col" style={st.columnHead("23%", "right")}>
                            Amount
                          </th>
                          <th scope="col" style={st.columnHead("29%", "right")}>
                            Spendable
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.ust ?? []).map((r: Values, i0: number) => (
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
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>The day, step by step, USD</div>
                      <ul style={st.plainList}>
                        {(v.ust ?? []).map((r: Values, i0: number) => (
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
                                <dt style={st.factLabel}>Spendable</dt>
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
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Funding before payroll, USD (test)
                      <input
                        type="text"
                        inputMode="decimal"
                        id="fund1550"
                        value={v.fund}
                        onChange={v.setFund}
                        aria-invalid={v.inv?.fundE}
                        aria-describedby="e-fund1550"
                        style={st.input}
                      />
                    </label>
                    <p id="fr1550" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.fT}
                    </p>
                  </div>
                  {v.fundE ? (
                    <p role="alert" id="e-fund1550" style={st.fieldError}>
                      {v.fundE}
                    </p>
                  ) : null}
                  <p style={st.smallMuted}>{v.uP}</p>
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.wiP} onClick={v.wiF} style={st.choice}>
                      If the parent sent the money: {v.wiT}
                    </button>
                  </div>
                  {v.wiO ? (
                    <>
                      {v.wiN ? (
                        <p style={st.smallMuted}>No funding is needed when the receipt comes first, so there is nothing to test.</p>
                      ) : null}
                      {v.wiY ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>{v.wiC}</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("55%")}>
                                    Arrives
                                  </th>
                                  <th scope="col" style={st.columnHead("45%", "right")}>
                                    Funding still needed
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.wi ?? []).map((r: Values, i0: number) => (
                                  <tr key={i0}>
                                    <th scope="row" style={st.cellHead}>
                                      {r?.a}
                                    </th>
                                    <td className={css.num} style={st.cellRight}>
                                      {r?.b}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : null}
                          {v.narrow ? (
                            <div style={st.stack8}>
                              <div style={st.strong14}>{v.wiC}</div>
                              <ul style={st.plainList}>
                                {(v.wi ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Funding still needed</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                    </dl>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                          <p style={st.smallMuted}>
                            Money arriving after payroll raises the later balance but does not remove the shortfall. The group total does
                            not change, because the money only moves between its own companies. This is a test, not a transfer.
                          </p>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Europe and its transfer from the parent</h3>
                    <span style={st.pill}>Proposed rule</span>
                  </div>
                  <p id="eu1550" tabIndex={-1} role="status" style={st.answer}>
                    {v.eT}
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
                      Transfer leaves the parent
                      <select
                        value={v.sent}
                        onChange={v.setSent}
                        id="sent1550"
                        aria-invalid={v.inv?.sentE}
                        aria-describedby="e-sent1550"
                        style={st.input}
                      >
                        <option value="2027-02-02">Tuesday 2 February</option>
                        <option value="2027-02-05">Friday 5 February</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      It arrives in Europe
                      <select
                        value={v.lands}
                        onChange={v.setLands}
                        id="lands1550"
                        aria-invalid={v.inv?.landsE}
                        aria-describedby="e-lands1550"
                        style={st.input}
                      >
                        <option value="2027-02-04">Thursday 4 February</option>
                        <option value="2027-02-07">Sunday 7 February</option>
                        <option value="2027-02-08">Monday 8 February</option>
                        <option value="2027-02-09">Tuesday 9 February</option>
                      </select>
                    </label>
                  </div>
                  {v.sentE ? (
                    <p role="alert" id="e-sent1550" style={st.fieldError}>
                      {v.sentE}
                    </p>
                  ) : null}
                  {v.landsE ? (
                    <p role="alert" id="e-lands1550" style={st.fieldError}>
                      {v.landsE}
                    </p>
                  ) : null}
                  {v.gN ? <p style={st.text}>{v.gW}</p> : null}
                  {v.gO ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>End of each day, converted to USD</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("25%")}>
                                Day
                              </th>
                              <th scope="col" style={st.columnHead("23%", "right")}>
                                Europe
                              </th>
                              <th scope="col" style={st.columnHead("23%", "right")}>
                                On its way
                              </th>
                              <th scope="col" style={st.columnHead("29%", "right")}>
                                Group total
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.tr ?? []).map((r: Values, i0: number) => (
                              <tr key={i0}>
                                <th scope="row" style={st.cellHead}>
                                  {r?.a}
                                </th>
                                <td className={css.num} style={st.cellRight}>
                                  {r?.d}
                                </td>
                                <td className={css.num} style={st.cellRight}>
                                  {r?.f}
                                </td>
                                <td className={css.num} style={st.cellRight}>
                                  <strong>{r?.g}</strong>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      {v.narrow ? (
                        <div style={st.stack8}>
                          <div style={st.strong14}>End of each day, converted to USD</div>
                          <ul style={st.plainList}>
                            {(v.tr ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Europe</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.d}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>On its way</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.f}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Group total</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      <strong>{r?.g}</strong>
                                    </dd>
                                  </div>
                                </dl>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      <p style={st.smallMuted}>{v.trP}</p>
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.icP} onClick={v.icF} style={st.choice}>
                          All companies, and the check: {v.icT}
                        </button>
                      </div>
                      {v.icO ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>The other companies, USD</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("25%")}>
                                    Day
                                  </th>
                                  <th scope="col" style={st.columnHead("27%", "right")}>
                                    Parent
                                  </th>
                                  <th scope="col" style={st.columnHead("27%", "right")}>
                                    US Operations
                                  </th>
                                  <th scope="col" style={st.columnHead("21%", "right")}>
                                    UK
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.tr ?? []).map((r: Values, i0: number) => (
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
                                      {r?.e}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : null}
                          {v.narrow ? (
                            <div style={st.stack8}>
                              <div style={st.strong14}>The other companies, USD</div>
                              <ul style={st.plainList}>
                                {(v.tr ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Parent</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>US Operations</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.c}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>UK</dt>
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
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>Payments between our companies so far, USD</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("17%")}>
                                    Day
                                  </th>
                                  <th scope="col" style={st.columnHead("21%", "right")}>
                                    Paid
                                  </th>
                                  <th scope="col" style={st.columnHead("21%", "right")}>
                                    Received
                                  </th>
                                  <th scope="col" style={st.columnHead("20%", "right")}>
                                    Still on its way
                                  </th>
                                  <th scope="col" style={st.columnHead("21%", "right")}>
                                    Currency effect
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.ic ?? []).map((r: Values, i0: number) => (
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
                              <div style={st.strong14}>Payments between our companies so far, USD</div>
                              <ul style={st.plainList}>
                                {(v.ic ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Paid</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Received</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.c}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Still on its way</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.d}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Currency effect</dt>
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
                            These payments cancel out except for the currency effect. Fee IC-07, GBP 1,000 or USD 1,250, went from the UK to
                            the parent on 3 February and left the group total unchanged.
                          </p>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </section>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>13 week-end balances</h3>
                  <span style={st.pill}>Calculated here; the group rule is an offline reference</span>
                </div>
                <div role="group" aria-label="Show" style={st.wrap8}>
                  {(v.views ?? []).map((o: Values, i0: number) => (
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
                <p id="wh1550" tabIndex={-1} role="status" style={st.answer}>
                  {v.wT}
                </p>
                {v.chartO ? (
                  <>
                    <div
                      role="img"
                      aria-label={v.chartAlt}
                      style={{ display: "grid", gridTemplateColumns: "74px minmax(0, 1fr)", gap: "6px 0" }}
                    >
                      <div style={{ position: "relative", height: "96px" }}>
                        {(v.ticks ?? []).map((t: Values, i0: number) => (
                          <span
                            key={i0}
                            style={{
                              position: "absolute",
                              right: "8px",
                              top: `calc(${t?.y}% - 8px)`,
                              fontSize: "12px",
                              lineHeight: "16px",
                              color: "var(--mu)",
                            }}
                          >
                            {t?.t}
                          </span>
                        ))}
                      </div>
                      <div
                        style={{
                          position: "relative",
                          height: "96px",
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          background: "var(--bg)",
                          overflow: "hidden",
                        }}
                      >
                        <svg
                          aria-hidden="true"
                          width="100%"
                          height="100%"
                          viewBox="0 0 100 100"
                          preserveAspectRatio="none"
                          fill="none"
                          style={{ display: "block" }}
                        >
                          <line
                            x1="0"
                            x2="100"
                            y1={v.zy}
                            y2={v.zy}
                            stroke="var(--control-border)"
                            strokeWidth="1"
                            vectorEffect="non-scaling-stroke"
                          />
                          {v.flO ? (
                            <line
                              x1="0"
                              x2="100"
                              y1={v.fy}
                              y2={v.fy}
                              stroke="var(--wa)"
                              strokeWidth="1.5"
                              strokeDasharray="5 4"
                              vectorEffect="non-scaling-stroke"
                            />
                          ) : null}
                          <polyline points={v.pA} stroke="var(--prit)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                        </svg>
                        {v.mkO ? (
                          <>
                            <span
                              aria-hidden="true"
                              style={{
                                position: "absolute",
                                left: `calc(${v.mx}% - 5px)`,
                                top: `calc(${v.my}% - 5px)`,
                                width: "10px",
                                height: "10px",
                                borderRadius: "99px",
                                background: "var(--bad)",
                              }}
                            />
                            <span
                              aria-hidden="true"
                              className={css.num}
                              style={{
                                position: "absolute",
                                left: `calc(${v.mx}% + 10px)`,
                                top: `calc(${v.my}% - 7px)`,
                                fontSize: "12px",
                                lineHeight: "16px",
                                fontWeight: "600",
                                color: "var(--tx)",
                              }}
                            >
                              {v.mt}
                            </span>
                          </>
                        ) : null}
                      </div>
                      <span />
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                        <span>1 Jan 2027</span>
                        <span>4 Apr 2027</span>
                      </div>
                    </div>
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                      <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                        <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                          <line x1="0" x2="34" y1="3" y2="3" stroke="var(--prit)" strokeWidth="3" strokeDasharray="0" />
                        </svg>
                        <span className={css.num}>{v.lgA}</span>
                      </li>
                      {v.flO ? (
                        <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                          <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                            <line x1="0" x2="34" y1="3" y2="3" stroke="var(--wa)" strokeWidth="3" strokeDasharray="5 4" />
                          </svg>
                          <span className={css.num}>{v.lgB}</span>
                        </li>
                      ) : null}
                    </ul>
                  </>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    EUR rate on 28 Feb 2027, in USD
                    <input
                      type="text"
                      inputMode="decimal"
                      id="rate1550"
                      value={v.rate}
                      onChange={v.setRate}
                      aria-invalid={v.inv?.rateE}
                      aria-describedby="e-rate1550"
                      style={st.input}
                    />
                  </label>
                  <p style={st.smallMuted}>{v.unit}</p>
                  <div role="group" aria-label="Weeks shown" style={st.wrap8}>
                    {(v.alls ?? []).map((o: Values, i0: number) => (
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
                {v.rateE ? (
                  <p role="alert" id="e-rate1550" style={st.fieldError}>
                    {v.rateE}
                  </p>
                ) : null}
                {v.vG ? (
                  <>
                    {v.gN ? <p style={st.text}>{v.gW}</p> : null}
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Group total and the companies below their minimum, USD</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("17%")}>
                              Week ending
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Original forecast
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Revised forecast
                            </th>
                            <th scope="col" style={st.columnHead("15%", "right")}>
                              On its way
                            </th>
                            <th scope="col" style={st.columnHead("32%")}>
                              Below their minimum during the week
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.wks ?? []).map((r: Values, i0: number) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Group total and the companies below their minimum, USD</div>
                        <ul style={st.plainList}>
                          {(v.wks ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Original forecast</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Revised forecast</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>On its way</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Below their minimum during the week</dt>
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
                {v.vE ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.wC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("17%")}>
                              Week ending
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Original forecast
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Revised forecast
                            </th>
                            <th scope="col" style={st.columnHead("20%", "right")}>
                              Lowest point in the week
                            </th>
                            <th scope="col" style={st.columnHead("27%")}>
                              Against its minimum
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.wks ?? []).map((r: Values, i0: number) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>{v.wC}</div>
                        <ul style={st.plainList}>
                          {(v.wks ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Original forecast</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Revised forecast</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Lowest point in the week</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Against its minimum</dt>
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
                <p style={st.smallMuted}>{v.wkP}</p>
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
                      <h3 style={st.h15}>Does it match the 24-month plan?</h3>
                      <span style={st.pill}>Calculated here</span>
                    </div>
                    <p id="pl1550" tabIndex={-1} role="status" style={st.answer}>
                      {v.pT}
                    </p>
                    {v.gN ? <p style={st.text}>{v.gW}</p> : null}
                    {v.gO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Group book cash on shared dates in 2027, USD</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("19%")}>
                                  Date
                                </th>
                                <th scope="col" style={st.columnHead("27%", "right")}>
                                  Plan
                                </th>
                                <th scope="col" style={st.columnHead("27%", "right")}>
                                  Original forecast
                                </th>
                                <th scope="col" style={st.columnHead("27%", "right")}>
                                  Revised forecast
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.pls ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.a}
                                  </th>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.b}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.c}
                                    <br />
                                    {r?.d}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.e}
                                    <br />
                                    {r?.f}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Group book cash on shared dates in 2027, USD</div>
                            <ul style={st.plainList}>
                              {(v.pls ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Plan</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Original forecast</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                        <br />
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Revised forecast</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.e}
                                        <br />
                                        {r?.f}
                                      </dd>
                                    </div>
                                  </dl>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        <p style={st.text}>{v.pP}</p>
                      </>
                    ) : null}
                    <p style={st.smallMuted}>
                      ** Month-end only, not a week-end. Book cash includes the USD 40,000 that US Operations cannot use. The plan has no
                      companies and no restricted cash. Demo payments were chosen to match it, so a match checks only the arithmetic.
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.moP} onClick={v.moF} style={st.choice}>
                        Months 4 to 24, plan only: {v.moT}
                      </button>
                    </div>
                    {v.moO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Plan month-ends with no dated payments behind them, USD</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("50%")}>
                                  Month
                                </th>
                                <th scope="col" style={st.columnHead("50%", "right")}>
                                  Book cash at month-end
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.mos ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.a}
                                  </th>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.b}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Plan month-ends with no dated payments behind them, USD</div>
                            <ul style={st.plainList}>
                              {(v.mos ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Book cash at month-end</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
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
                      <h3 style={st.h15}>Trace a payment or receipt</h3>
                      <span style={st.pill}>Demo data, not stored records</span>
                    </div>
                    <label style={st.fieldLabel}>
                      Week
                      <select value={v.wk} onChange={v.setWk} id="wk1550" style={st.input}>
                        <option value="2027-01-10">Week ending 10 January 2027</option>
                        <option value="2027-01-17">Week ending 17 January 2027</option>
                        <option value="2027-01-24">Week ending 24 January 2027</option>
                        <option value="2027-01-31">Week ending 31 January 2027</option>
                        <option value="2027-02-07">Week ending 7 February 2027</option>
                        <option value="2027-02-14">Week ending 14 February 2027</option>
                        <option value="2027-02-21">Week ending 21 February 2027</option>
                        <option value="2027-02-28">Week ending 28 February 2027</option>
                        <option value="2027-03-07">Week ending 7 March 2027</option>
                        <option value="2027-03-14">Week ending 14 March 2027</option>
                        <option value="2027-03-21">Week ending 21 March 2027</option>
                        <option value="2027-03-28">Week ending 28 March 2027</option>
                        <option value="2027-04-04">Week ending 4 April 2027</option>
                      </select>
                    </label>
                    <p
                      id="tw1550"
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
                      {v.twT}
                    </p>
                    <ul style={st.plainList}>
                      {(v.evs ?? []).map((r: Values, i0: number) => (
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
                    {v.evO ? (
                      <div style={st.box}>
                        <h4 style={st.h14}>Review {v.evN}</h4>
                        <p style={st.smallMuted}>{v.evP}</p>
                        <label style={st.fieldStack}>
                          {v.whyL}
                          <textarea
                            id="why1550"
                            rows={2}
                            maxLength={2000}
                            value={v.why}
                            onChange={v.setWhy}
                            aria-invalid={v.inv?.whyE}
                            aria-describedby="e-why1550"
                            style={st.textarea}
                          />
                        </label>
                        {v.whyE ? (
                          <p role="alert" id="e-why1550" style={st.fieldError}>
                            {v.whyE}
                          </p>
                        ) : null}
                        {v.anN ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.agr} style={st.buttonPrimary}>
                              Agree this row
                            </button>
                            <button type="button" onClick={v.qst} style={st.button}>
                              Question this row
                            </button>
                          </div>
                        ) : null}
                        {v.anY ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.ans} style={st.buttonPrimary}>
                              Answer this question
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {v.tM ? (
                      <p id="tm1550" tabIndex={-1} role="status" style={st.callout}>
                        {v.tM}
                      </p>
                    ) : null}
                    <p
                      id="tr1550"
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
                      {v.trN}
                    </p>
                    {v.nxO ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.nxG} style={st.button}>
                          {v.nxT}
                        </button>
                      </div>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>How accurate is this forecast?</h3>
                      <span style={st.pill}>Not assessed</span>
                    </div>
                    <p id="ac1550" tabIndex={-1} role="status" style={st.answer}>
                      Not assessed: these 13 weeks have not happened yet.
                    </p>
                    <p style={st.smallMuted}>
                      Both forecasts were made before the outcome and are kept, so they can be checked after 4 April 2027.
                    </p>
                    <p style={st.text}>
                      <strong>An earlier method failed.</strong> In a recorded study of 120 synthetic companies its 13-week shortfall error
                      was USD 9,339.56, against 6,868.98 from due dates. Its receipts and payments tests passed.
                    </p>
                    <p style={st.text}>
                      <strong>A new study is proposed and has not started.</strong> Nothing here may be used to claim better forecasts.
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.msP} onClick={v.msF} style={st.choice}>
                        Failed study: {v.msT}
                      </button>
                      <button type="button" aria-pressed={v.nwP} onClick={v.nwF} style={st.choice}>
                        What must be fixed first: {v.nwT}
                      </button>
                    </div>
                    {v.msO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Recorded study, 2,108 forecasts</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("36%")}>
                                  Measure
                                </th>
                                <th scope="col" style={st.columnHead("64%")}>
                                  Result
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.st ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.a}
                                  </th>
                                  <td className={css.num} style={st.cell}>
                                    {r?.b}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Recorded study, 2,108 forecasts</div>
                            <ul style={st.plainList}>
                              {(v.st ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Result</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                  </dl>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Recounted from the study’s stored results, not published</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("44%")}>
                                  Count
                                </th>
                                <th scope="col" style={st.columnHead("28%")}>
                                  Tested method
                                </th>
                                <th scope="col" style={st.columnHead("28%")}>
                                  Due dates
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.ms ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Recounted from the study’s stored results, not published</div>
                            <ul style={st.plainList}>
                              {(v.ms ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Tested method</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Due dates</dt>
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
                        <p style={st.smallMuted}>
                          The method caught more shortfalls but misjudged their size. If no shortfall happens, a miss rate is “Not
                          available”, never 0%.
                        </p>
                      </>
                    ) : null}
                    {v.nwO ? (
                      <ul style={st.bulletList}>
                        <li>New companies the method has never seen</li>
                        <li>The method to compare with due dates, and its payment schedule</li>
                        <li>Data on time, and the same data 24 hours late</li>
                        <li>Each horizon from 1 to 13 weeks, reported separately</li>
                        <li>Missed shortfalls, false alarms and the error in size</li>
                        <li>An agreed cost for each kind of mistake; none is defined yet</li>
                        <li>The uncertainty of each paired comparison</li>
                        <li>Then forecasts frozen first and checked against what happens</li>
                      </ul>
                    ) : null}
                  </section>
                </div>
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What was known, and when</h3>
                      <span style={st.pill}>Calculated here, demo data</span>
                    </div>
                    <label style={st.fieldLabel}>
                      Show records known on
                      <select value={v.cut} onChange={v.setCut} id="cut1550" style={st.input}>
                        <option value="2026-11-05">5 November 2026</option>
                        <option value="2026-11-27">27 November 2026</option>
                        <option value="2026-12-02">2 December 2026</option>
                        <option value="2026-12-04">4 December 2026</option>
                        <option value="2026-12-07">7 December 2026</option>
                        <option value="2026-12-10">10 December 2026</option>
                        <option value="2026-12-14">14 December 2026</option>
                      </select>
                    </label>
                    <p style={st.smallMuted}>
                      This date changes only the records on this card. Balances elsewhere come from the forecast chosen at the top.
                    </p>
                    <p id="iv1550" tabIndex={-1} role="status" style={st.answer}>
                      {v.iT}
                    </p>
                    <p style={st.text}>{v.iP}</p>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Invoice INV-204, USD 50,000, owed to the parent</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("16%")}>
                              Date
                            </th>
                            <th scope="col" style={st.columnHead("16%", "right")}>
                              Cash seen
                            </th>
                            <th scope="col" style={st.columnHead("15.5%", "right")}>
                              Written off
                            </th>
                            <th scope="col" style={st.columnHead("32%")}>
                              Expected
                            </th>
                            <th scope="col" style={st.columnHead("20.5%", "right")}>
                              Unresolved
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.iv ?? []).map((r: Values, i0: number) => (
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
                              <td className={css.num} style={st.cell}>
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
                        <div style={st.strong14}>Invoice INV-204, USD 50,000, owed to the parent</div>
                        <ul style={st.plainList}>
                          {(v.iv ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Cash seen</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Written off</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Expected</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.e}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Unresolved</dt>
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
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Payments, as known on that date</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("42%")}>
                              Payment
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              Approval
                            </th>
                            <th scope="col" style={st.columnHead("30%")}>
                              Seen at the bank
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.py ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                                <br />
                                {r?.t}
                              </th>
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
                        <div style={st.strong14}>Payments, as known on that date</div>
                        <ul style={st.plainList}>
                          {(v.py ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>
                                {r?.a}
                                <br />
                                {r?.t}
                              </div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Approval</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Seen at the bank</dt>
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
                    <p style={st.smallMuted}>Settled needs its own bank record; an approval is not enough.</p>
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Hand over for review</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p style={st.smallMuted}>
                      A kept version does not change, whatever is tried on this screen. Only R. Lindqvist can keep a new one. Questions and
                      answers stay with their version, and an open question also moves to the next. Versions stay in this page until you
                      leave.
                    </p>
                    <label style={st.fieldLabel}>
                      Note for the reviewer (optional)
                      <input type="text" id="note1550" value={v.note} onChange={v.setNote} style={st.input} />
                    </label>
                    <div style={st.row}>
                      <button type="button" onClick={v.keep} style={st.buttonPrimary}>
                        Keep this version in the page (demo)
                      </button>
                    </div>
                    {v.kM ? (
                      <p id="km1550" tabIndex={-1} role="status" style={st.callout}>
                        {v.kM}
                      </p>
                    ) : null}
                    {v.vsN ? <p style={st.smallMuted}>No version kept yet.</p> : null}
                    {v.vsY ? <h4 style={st.h14}>Versions kept, newest first</h4> : null}
                    <ul style={st.plainList}>
                      {(v.vers ?? []).map((v_0: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            border: "1px solid var(--ln)",
                            borderRadius: "8px",
                            padding: "12px",
                            fontSize: "13px",
                            lineHeight: "1.5",
                            display: "flex",
                            flexDirection: "column",
                            gap: "4px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <strong style={{ fontSize: "14px" }}>{v_0?.t}</strong>
                          <span>{v_0?.s}</span>
                          <span>{v_0?.c}</span>
                          <span>{v_0?.r}</span>
                          {(v_0?.qs ?? []).map((q: Values, i2: number) => (
                            <span key={i2}>
                              <strong>{q?.a}</strong> {q?.b}
                            </span>
                          ))}
                          <span style={st.muted}>{v_0?.d}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Not available in GeFi</h3>
                      <span style={st.pill}>Unavailable</span>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="h1550a" style={st.buttonHeld}>
                            ⊘ Release payroll
                          </button>
                        </div>
                        <p id="h1550a" style={st.tinyMuted}>
                          GeFi does not approve, release or settle payments.
                        </p>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="h1550b" style={st.buttonHeld}>
                            ⊘ Move money
                          </button>
                        </div>
                        <p id="h1550b" style={st.tinyMuted}>
                          Transfers between companies are arranged with the bank.
                        </p>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="h1550c" style={st.buttonHeld}>
                            ⊘ Draw funding
                          </button>
                        </div>
                        <p id="h1550c" style={st.tinyMuted}>
                          No lender is linked to GeFi.
                        </p>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="h1550d" style={st.buttonHeld}>
                            ⊘ Send or share
                          </button>
                        </div>
                        <p id="h1550d" style={st.tinyMuted}>
                          This kind of review cannot be stored or sent.
                        </p>
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            </>
          ) : null}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Viewing as
                  <select value={v.who} onChange={v.setWho} id="who1550" style={st.input}>
                    <option value="RL">R. Lindqvist, analyst, prepares</option>
                    <option value="MH">M. Haddad, reviewer</option>
                    <option value="AO">A. Okafor, treasurer and owner</option>
                    <option value="JP">J. Park, can only read</option>
                  </select>
                </label>
                {v.ok ? (
                  <>
                    <label style={st.checkRow}>
                      <input type="checkbox" checked={!!v.cent} onChange={v.setCent} style={st.checkbox} />
                      Raise the plan’s 28 February figure by USD 0.01
                    </label>
                    <label style={st.checkRow}>
                      <input type="checkbox" checked={!!v.late} onChange={v.setLate} style={st.checkbox} />A new receipt was recorded on 15
                      December
                    </label>
                  </>
                ) : null}
              </div>
            </section>
            {v.ok ? (
              <div style={st.stack16min}>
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
                          <strong>Funding needed, lowest balance, day close</strong>
                          <br />
                          need.minimumMinor, need.maximumMinor, closeMinor, floorMinor, restrictedCashMinor, bookCashMinor
                          <br />
                          <span style={st.muted}>
                            Calculated in this page with the rules of cash-order-gap-reference-1.0.0 (cash_order_gap.py, on main). It is a
                            synthetic reference with no screen.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Funding in place before payroll</strong>
                          <br />
                          bridgeMinor
                          <br />
                          <span style={st.muted}>Typed on this screen</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Group total, money on its way, currency effect</strong>
                          <br />
                          groupMinor, inTransitMinor, conversionMinor
                          <br />
                          <span style={st.muted}>
                            Rules of #1881 (group_cash.py, revision 43a39ed92), on main since 25 Dec 2026 as an offline
                            reference.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Opening balances, minimums, payments, receipts, rates</strong>
                          <br />
                          None proposed
                          <br />
                          <span style={st.muted}>
                            Demo data. The group opens at USD 5,400,000 to agree with the plan. The balances for 1 January 2027 are
                            estimates.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>24-month plan</strong>
                          <br />
                          Book cash at month-end
                          <br />
                          <span style={st.muted}>Demo model MDL-0007 v1.3, baseline run RUN-2291</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Invoice, promise, write-off, approval, settlement</strong>
                          <br />
                          receivable_at, payment_status
                          <br />
                          <span style={st.muted}>Demo records under the rules of cash_order_gap.py, on main</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Not assessed</strong>
                          <br />
                          status: unassessed
                          <br />
                          <span style={st.muted}>accuracy_basis in cash_order_gap.py, on main</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Failed study</strong>
                          <br />
                          GF-M49-FA, final attempt 1<br />
                          <span style={st.muted}>
                            GFM49-FORECAST-ACCURACY.md. Missed shortfalls and false alarms are recounted from its stored rows and are not
                            published there.
                          </span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? <p style={st.smallMuted}>Nothing yet. Kept versions, reviews and answers are listed here.</p> : null}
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
          </div>
        </div>
      ) : null}
      {v.noAcc ? (
        <div role="alert" id="noacc" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>{v.naH}</h3>
          </div>
          <p style={st.lead}>{v.naP}</p>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Version 1 is ready to review</h3>
          </div>
          <p style={st.lead}>
            R. Lindqvist kept the review in this page: US Operations needs USD 45,000 on 15 January and Europe needs EUR 60,000 on 8
            February. M. Haddad can now trace each entry. Nothing was sent, and a mockup cannot prove that anything was stored.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open version 1 as M. Haddad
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
            <h3 style={st.h18}>No forecast existed on 5 November 2026</h3>
          </div>
          <p style={st.lead}>
            The first forecast was made with information known on 27 November 2026, so there were no week-end balances on 5 November. Only
            the invoice and payment records known that day can be shown. The rest of the screen keeps the forecast chosen at the top.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              See what was known on 5 November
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
            <h3 style={st.h18}>Reconciling 13 weeks for 4 companies</h3>
          </div>
          <p style={st.lead}>
            Company balances, transfers between companies and dated exchange rates. No figure is shown until all of them are checked.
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
            <h3 style={st.h18}>You cannot open this cash review</h3>
          </div>
          <p style={st.lead}>
            You have no access to this cash review, so no amounts or companies are shown, not even a group total. Ask A. Okafor, who owns
            the project.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              See it as J. Park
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
            <h3 style={st.h18}>A newer receipt was recorded</h3>
          </div>
          <p style={st.lead}>
            One receipt was recorded on 15 December 2026, after the revised forecast of 14 December. The forecast is kept as it was. A third
            forecast would be needed to include the receipt, and GeFi cannot make one today.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the forecast with this warning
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
            <h3 style={st.h18}>An exchange rate is missing</h3>
          </div>
          <p style={st.lead}>
            There is no EUR rate for 28 February 2027, so every group figure is withheld. The company figures still stand. Enter the rate,
            1.08 in this demo, and the group figures return.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Enter the missing rate
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1550() {
  return <IssueScreen issue={1550} screen={Screen} context={Context} view={View} />;
}
