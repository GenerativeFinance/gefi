"use client";
// #1560 Project financing gap view with draft funding handoff
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1560.mjs";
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
        <div style={st.tinyNote}>/scenarios</div>
        <h2 style={st.title}>Project funding and payment gaps</h2>
        <p style={st.intro}>
          What PRJ-014 needs and by when, how much can be drawn, and why. In this demo, today is 15 Dec 2026. All data is fictional.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="First unpaid" value={v.k1} note={v.k1s} />
          <Kpi label="Needed, if borrowed" value={v.k2} note={v.k2s} />
          <Kpi label="Can be drawn" value={v.k3} note={v.k3s} />
          <Kpi label="Coverage ratio (DSCR)" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.see ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is the 31 Mar 2027 payment covered, and by what?</h3>
                  <span style={st.pill}>Calculated here; borrowing size is proposed</span>
                </div>
                <p id="out1560" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <p id="ver1560" tabIndex={-1} role="status" style={st.textStrong}>
                  Can borrowing cover it? {v.vT}
                </p>
                {v.hasV ? (
                  <ul style={st.plainList}>
                    {(v.why ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderLeft: "3px solid var(--wa)",
                          paddingLeft: "10px",
                          fontSize: "14px",
                          lineHeight: "1.5",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {r?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p style={st.text}>{v.nx}</p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>What could pay for it</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("24%")}>
                          Money
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Kind
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Amount, USD
                        </th>
                        <th scope="col" style={st.columnHead("36%")}>
                          Why
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.srcM ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>What could pay for it</div>
                    <ul style={st.plainList}>
                      {(v.srcM ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Kind</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Amount, USD</dt>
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
                <h4 style={st.h14}>Test the answer</h4>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Collateral certificate
                    <select value={v.cert} onChange={v.setCert} id="ce1560" style={st.input}>
                      <option value="23">CERT-23, last valid 30 Jun 2027</option>
                      <option value="22">CERT-22, last valid 30 Nov 2026</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Days until the money arrives, from 1 Mar 2027
                    <input
                      type="text"
                      inputMode="numeric"
                      id="dl1560"
                      value={v.dl}
                      onBlur={v.endTyped}
                      onChange={v.setDl}
                      aria-invalid={v.inv?.eDl}
                      aria-describedby="e-dl1560"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Test cash added before 31 Mar 2027, USD
                    <input
                      type="text"
                      inputMode="decimal"
                      id="xc1560"
                      value={v.xc}
                      onBlur={v.endTyped}
                      onChange={v.setXc}
                      aria-invalid={v.inv?.eXc}
                      aria-describedby="e-xc1560"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.eDl ? (
                  <p role="alert" id="e-dl1560" style={st.fieldError}>
                    {v.eDl}
                  </p>
                ) : null}
                {v.eXc ? (
                  <p role="alert" id="e-xc1560" style={st.fieldError}>
                    {v.eXc}
                  </p>
                ) : null}
                {v.lkA ? (
                  <p id="lkA1560" tabIndex={-1} role="status" style={st.callout}>
                    {v.lkA}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" onClick={v.goB} style={st.buttonPrimary}>
                    Preview the draft brief
                  </button>
                  <p style={st.smallMuted}>The tests above store, borrow and pay nothing.</p>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Why the ratio can pass while a payment is missed</h3>
                  <span style={st.pill}>Calculated here from demo terms</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.box}>
                    <h4 style={st.h14}>1. Unpaid first</h4>
                    <p id="un1560" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.uT}
                    </p>
                    <p style={st.smallMuted}>{v.uP}</p>
                  </div>
                  <div style={st.box}>
                    <h4 style={st.h14}>2. Then the ratio</h4>
                    <p id="ra1560" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.rT}
                    </p>
                    <p style={st.smallMuted}>{v.rP}</p>
                  </div>
                  <div style={st.box}>
                    <h4 style={st.h14}>3. Distributions to owners</h4>
                    <p id="di1560" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.dT}
                    </p>
                    <p style={st.smallMuted}>{v.dP}</p>
                  </div>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Cash that comes in by 31 Mar 2027, USD
                    <input
                      type="text"
                      inputMode="decimal"
                      id="ci1560"
                      value={v.ci}
                      onBlur={v.endTyped}
                      onChange={v.setCi}
                      aria-invalid={v.inv?.eCi}
                      aria-describedby="e-ci1560"
                      style={st.input}
                    />
                  </label>
                  <label style={st.checkRow}>
                    <input type="checkbox" checked={!!v.rv} onChange={v.setRv} style={st.checkbox} />
                    The terms also require a 5,000.00 reserve
                  </label>
                </div>
                {v.eCi ? (
                  <p role="alert" id="e-ci1560" style={st.fieldError}>
                    {v.eCi}
                  </p>
                ) : null}
                {v.lkB ? (
                  <p id="lkB1560" tabIndex={-1} role="status" style={st.callout}>
                    {v.lkB}
                  </p>
                ) : null}
                {v.gOk ? (
                  <>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.odP} onClick={v.odF} style={st.choice}>
                        Show the order of payment: {v.odT}
                      </button>
                      <button type="button" aria-pressed={v.ocP} onClick={v.ocF} style={st.choice}>
                        Show the one-cent tests: {v.ocT}
                      </button>
                    </div>
                    {v.odO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Order of payment on 31 Mar 2027{v.tn}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("40%")}>
                                  Paid in this order
                                </th>
                                <th scope="col" style={st.columnHead("20%", "right")}>
                                  Due, USD
                                </th>
                                <th scope="col" style={st.columnHead("20%", "right")}>
                                  Paid, USD
                                </th>
                                <th scope="col" style={st.columnHead("20%", "right")}>
                                  Unpaid, USD
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.ords ?? []).map((r: Values, i0: number) => (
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
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Order of payment on 31 Mar 2027{v.tn}</div>
                            <ul style={st.plainList}>
                              {(v.ords ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Due, USD</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Paid, USD</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Unpaid, USD</dt>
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
                    {v.ocO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Test cash added, and what changes</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("20%")}>
                                  Test cash, USD
                                </th>
                                <th scope="col" style={st.columnHead("16%", "right")}>
                                  Unpaid
                                </th>
                                <th scope="col" style={st.columnHead("18%", "right")}>
                                  Reserve still missing
                                </th>
                                <th scope="col" style={st.columnHead("18%", "right")}>
                                  Paid to owners
                                </th>
                                <th scope="col" style={st.columnHead("28%")}>
                                  Result
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.cents ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Test cash added, and what changes</div>
                            <ul style={st.plainList}>
                              {(v.cents ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Unpaid</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Reserve still missing</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Paid to owners</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Result</dt>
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
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>How much FAC-03 can lend</h3>
                  <span style={st.pill}>Calculated here from demo terms</span>
                </div>
                <p id="can1560" tabIndex={-1} role="status" style={st.answer}>
                  {v.cT}
                </p>
                {v.hasC ? (
                  <ul style={st.plainList}>
                    {(v.cwhy ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderLeft: "3px solid var(--wa)",
                          paddingLeft: "10px",
                          fontSize: "14px",
                          lineHeight: "1.5",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {r?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  {v.fOk ? (
                    <div style={st.stack12min}>
                      <div role="img" aria-label={v.stepAlt} style={st.stack8}>
                        {(v.bars ?? []).map((b: Values, i0: number) => (
                          <div
                            key={i0}
                            aria-hidden="true"
                            style={{
                              display: "grid",
                              gridTemplateColumns: "minmax(0, 1fr) auto",
                              gap: "2px 12px",
                              fontSize: "13px",
                              lineHeight: "1.4",
                            }}
                          >
                            <span>{b?.t}</span>
                            <span className={css.num} style={{ fontWeight: "600" }}>
                              {b?.v}
                            </span>
                            <span
                              style={{
                                gridColumn: "1 / -1",
                                height: "12px",
                                borderRadius: "3px",
                                background: "var(--s2)",
                                overflow: "hidden",
                              }}
                            >
                              <span style={{ display: "block", height: "12px", width: b?.w, background: b?.c, borderRadius: "3px" }} />
                            </span>
                          </div>
                        ))}
                      </div>
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.stP} onClick={v.stF} style={st.choice}>
                          Show the steps as a table: {v.stT}
                        </button>
                      </div>
                    </div>
                  ) : null}
                  <div style={st.stack8min}>
                    <label style={st.fieldLabel}>
                      Amount requested, USD
                      <input
                        type="text"
                        inputMode="decimal"
                        id="ask1560"
                        value={v.ask}
                        onChange={v.setAsk}
                        aria-invalid={v.inv?.eAsk}
                        aria-describedby="e-ask1560"
                        style={st.input}
                      />
                    </label>
                    {v.eAsk ? (
                      <p role="alert" id="e-ask1560" style={st.fieldError}>
                        {v.eAsk}
                      </p>
                    ) : null}
                    <p style={st.smallMuted}>{v.cP}</p>
                    <label style={st.fieldLabel}>
                      Collateral value, USD
                      <input
                        type="text"
                        inputMode="decimal"
                        id="col1560"
                        value={v.colv}
                        onBlur={v.endTyped}
                        onChange={v.setCol}
                        aria-invalid={v.inv?.eCol}
                        aria-describedby="e-col1560"
                        style={st.input}
                      />
                    </label>
                    {v.eCol ? (
                      <p role="alert" id="e-col1560" style={st.fieldError}>
                        {v.eCol}
                      </p>
                    ) : null}
                    <label style={st.checkRow}>
                      <input type="checkbox" checked={!!v.cond} onChange={v.setCond} style={st.checkbox} />
                      Draw conditions CND-03 are confirmed
                    </label>
                    <label style={st.checkRow}>
                      <input type="checkbox" checked={!!v.pl} onChange={v.setPl} style={st.checkbox} />
                      Pledge COL-9 to a second loan, FAC-05, as well
                    </label>
                    {v.lkC ? (
                      <p id="lkC1560" tabIndex={-1} role="status" style={st.callout}>
                        {v.lkC}
                      </p>
                    ) : null}
                  </div>
                </div>
                {v.fOk && v.stO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Borrowing base, USD</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("40%")}>
                              Step
                            </th>
                            <th scope="col" style={st.columnHead("36%")}>
                              How
                            </th>
                            <th scope="col" style={st.columnHead("24%", "right")}>
                              Amount
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.steps ?? []).map((r: Values, i0: number) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Borrowing base, USD</div>
                        <ul style={st.plainList}>
                          {(v.steps ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>How</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Amount</dt>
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
                <p style={st.smallMuted}>
                  Senior fees do not change what can be drawn. The pledge check covers only the loans on this page, not pledges held
                  elsewhere.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Terms of each loan</h3>
                  <span style={st.pill}>Demo terms, not stored</span>
                </div>
                <ul style={st.plainList}>
                  {(v.loans ?? []).map((v_0: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button type="button" id={v_0?.id} aria-expanded={v_0?.exp} onClick={v_0?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{v_0?.t}</span>
                            <span style={st.tinyMutedAny}>{v_0?.s}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: v_0?.col }}>{v_0?.r}</span>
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
                          style={{ flex: "none", transform: `rotate(${v_0?.rot})` }}
                        >
                          <path d="M4 7l5 5 5-5" />
                        </svg>
                      </button>
                      {v_0?.open ? (
                        <div style={st.disclosureBody}>
                          <dl style={st.factList}>
                            {(v_0?.d ?? []).map((d: Values, i2: number) => (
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
                <h4 style={st.h14}>Does repaying TL-07 make money available?</h4>
                <div role="group" aria-label="Point in the repayment history" style={st.wrap8}>
                  {(v.tls ?? []).map((o: Values, i0: number) => (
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
                <p id="tl1560" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.tlT}
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Smallest amount that covers every payment</h3>
                  <span style={st.pill}>Sizing is proposed, not in the product</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "10px",
                    alignItems: "start",
                  }}
                >
                  <div role="group" aria-label="Schedule" style={st.wrap8}>
                    {(v.schs ?? []).map((o: Values, i0: number) => (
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
                  <div role="group" aria-label="Kind of money" style={st.wrap8}>
                    {(v.hows ?? []).map((o: Values, i0: number) => (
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
                <p style={st.smallMuted}>{v.szP}</p>
                <p id="sz1560" tabIndex={-1} role="status" style={st.answer}>
                  {v.szT}
                </p>
                {v.szV ? (
                  <ul style={st.plainList}>
                    {(v.szW ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderLeft: "3px solid var(--wa)",
                          paddingLeft: "10px",
                          fontSize: "14px",
                          lineHeight: "1.5",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {r?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {v.szO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Test at the smallest amount and one cent below</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("40%")}>
                              Test
                            </th>
                            <th scope="col" style={st.columnHead("30%", "right")}>
                              Smallest amount
                            </th>
                            <th scope="col" style={st.columnHead("30%", "right")}>
                              One cent less
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.szR ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Test at the smallest amount and one cent below</div>
                        <ul style={st.plainList}>
                          {(v.szR ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Smallest amount</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>One cent less</dt>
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
                {v.lOk ? (
                  <>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.lvP} onClick={v.lvF} style={st.choice}>
                        Show every dated movement: {v.lvT}
                      </button>
                    </div>
                    {v.lvO ? (
                      <>
                        {v.szO ? (
                          <div role="group" aria-label="Balance shown" style={st.wrap8}>
                            {(v.lws ?? []).map((o: Values, i0: number) => (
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
                            <caption style={st.caption}>{v.lvC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("22%")}>
                                  Date
                                </th>
                                <th scope="col" style={st.columnHead("34%")}>
                                  Movement
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  In or out, USD
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  Balance, USD
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.led ?? []).map((r: Values, i0: number) => (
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
                                    {r?.d}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>{v.lvC}</div>
                            <ul style={st.plainList}>
                              {(v.led ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Movement</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>In or out, USD</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Balance, USD</dt>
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
                  </>
                ) : null}
                <h4 style={st.h14}>Two test schedules beside the March payment</h4>
                <p style={st.smallMuted}>They are alternatives, so never add them together.</p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div role="img" aria-label={v.gapAlt} style={st.stack8}>
                    <div
                      aria-hidden="true"
                      style={{ display: "flex", flexWrap: "wrap", gap: "4px 20px", fontSize: "12px", color: "var(--mu)" }}
                    >
                      <span style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
                        <span style={{ width: "16px", height: "12px", borderRadius: "2px", background: "var(--prit)" }} />
                        One gap, still open
                      </span>
                      <span style={{ display: "inline-flex", gap: "8px", alignItems: "center" }}>
                        <span
                          style={{
                            width: "16px",
                            height: "12px",
                            borderRadius: "2px",
                            boxSizing: "border-box",
                            border: "2px solid var(--wa)",
                            background: "transparent",
                          }}
                        />
                        Growing gap
                      </span>
                    </div>
                    <div aria-hidden="true" style={{ display: "flex", gap: "14px" }}>
                      {(v.gaps ?? []).map((x: Values, i0: number) => (
                        <div key={i0} style={{ flex: "1 1 0", minWidth: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                          <span style={{ fontSize: "12px", lineHeight: "16px", color: "var(--mu)" }}>{x?.m}</span>
                          <div
                            style={{
                              borderTop: "2px solid var(--mu)",
                              height: "150px",
                              display: "flex",
                              gap: "6px",
                              alignItems: "flex-start",
                            }}
                          >
                            <span
                              style={{
                                flex: "1 1 0",
                                minWidth: "0",
                                display: "flex",
                                flexDirection: "column",
                                gap: "4px",
                                alignItems: "center",
                              }}
                            >
                              <span
                                style={{
                                  width: "100%",
                                  maxWidth: "56px",
                                  height: x?.ah,
                                  background: "var(--prit)",
                                  borderRadius: "0 0 3px 3px",
                                }}
                              />
                              <span className={css.num} style={{ fontSize: "12px", lineHeight: "16px" }}>
                                {x?.a}
                              </span>
                            </span>
                            <span
                              style={{
                                flex: "1 1 0",
                                minWidth: "0",
                                display: "flex",
                                flexDirection: "column",
                                gap: "4px",
                                alignItems: "center",
                              }}
                            >
                              <span
                                style={{
                                  width: "100%",
                                  maxWidth: "56px",
                                  height: x?.bh,
                                  boxSizing: "border-box",
                                  border: "2px solid var(--wa)",
                                  borderTop: "0",
                                  background: "transparent",
                                  borderRadius: "0 0 3px 3px",
                                }}
                              />
                              <span className={css.num} style={{ fontSize: "12px", lineHeight: "16px" }}>
                                {x?.b}
                              </span>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <span aria-hidden="true" style={st.tinyNote}>
                      The line is zero cash. Bars show how far below zero cash is at each month end, in thousands of USD.
                    </span>
                  </div>
                  <div style={st.stack12min}>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Gap at each month end, USD</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("34%")}>
                              Month end
                            </th>
                            <th scope="col" style={st.columnHead("33%", "right")}>
                              One gap, still open
                            </th>
                            <th scope="col" style={st.columnHead("33%", "right")}>
                              Growing gap
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.gapT ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Gap at each month end, USD</div>
                        <ul style={st.plainList}>
                          {(v.gapT ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>One gap, still open</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Growing gap</dt>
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
                  </div>
                </div>
                <p style={st.small}>{v.gapP}</p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Draft funding brief</h3>
                  <span style={st.pill}>Proposed, not in the product</span>
                </div>
                <p id="br1560" tabIndex={-1} role="status" style={st.answer}>
                  {v.bT}
                </p>
                <p
                  id="bs1560"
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
                  {v.bS}
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.prep} style={st.buttonPrimary}>
                    Prepare this draft
                  </button>
                  <button type="button" aria-pressed={v.boP} onClick={v.boF} style={st.choice}>
                    Show the preview: {v.boT}
                  </button>
                  <p style={st.smallMuted}>You are {v.whoN}. Change the person under Demo conditions.</p>
                </div>
                {v.anS ? (
                  <>
                    <label style={st.fieldLabel}>
                      Answer to the review by M. Haddad
                      <input
                        type="text"
                        id="an1560"
                        value={v.an}
                        onChange={v.setAn}
                        aria-invalid={v.inv?.rEan}
                        aria-describedby="e-an1560"
                        style={st.input}
                      />
                    </label>
                    {v.rEan ? (
                      <p role="alert" id="e-an1560" style={st.fieldError}>
                        {v.rEan}
                      </p>
                    ) : null}
                  </>
                ) : null}
                {v.bm ? (
                  <p id="bm1560" tabIndex={-1} role="status" style={st.callout}>
                    {v.bm}
                  </p>
                ) : null}
                {v.bo ? (
                  <div style={st.box}>
                    <h4 style={st.h14}>Preview, from the figures above</h4>
                    <dl style={st.factList}>
                      {(v.brf ?? []).map((d: Values, i0: number) => (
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
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.stack12min}>
                        <h4 style={st.h14}>Not resolved</h4>
                        <ul style={st.plainList}>
                          {(v.unr ?? []).map((r: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                borderLeft: "3px solid var(--wa)",
                                paddingLeft: "10px",
                                fontSize: "14px",
                                lineHeight: "1.5",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {r?.t}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div style={st.stack12min}>
                        <h4 style={st.h14}>Assumptions</h4>
                        <ul style={st.bulletList}>
                          {(v.asm ?? []).map((r: Values, i0: number) => (
                            <li key={i0}>{r?.t}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    <h4 style={st.h14}>Evidence IDs</h4>
                    <p style={st.smallMuted}>{v.evd}</p>
                    <label style={st.checkRow}>
                      <input type="checkbox" checked={!!v.opp} onChange={v.setOpp} style={st.checkbox} />
                      List opportunity OPP-0019, indicative 150,000.00
                    </label>
                    {v.lkD ? (
                      <p id="lkD1560" tabIndex={-1} role="status" style={st.callout}>
                        {v.lkD}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {v.hasB ? (
                  <div style={st.box}>
                    <h4 style={st.h14}>Review by M. Haddad</h4>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Review result
                        <select
                          value={v.rvw}
                          onChange={v.setRvw}
                          id="rw1560"
                          aria-invalid={v.inv?.rErw}
                          aria-describedby="e-rw1560"
                          style={st.input}
                        >
                          <option value="">Not decided</option>
                          <option value="ok">Figures agree with the evidence</option>
                          <option value="no">Changes needed</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        Reason for the review
                        <input
                          type="text"
                          id="rn1560"
                          value={v.rsn}
                          onChange={v.setRsn}
                          aria-invalid={v.inv?.rErn}
                          aria-describedby="e-rn1560"
                          style={st.input}
                        />
                      </label>
                      <div style={st.row}>
                        <button type="button" onClick={v.revGo} style={st.button}>
                          Record the review
                        </button>
                      </div>
                    </div>
                    {v.rErw ? (
                      <p role="alert" id="e-rw1560" style={st.fieldError}>
                        {v.rErw}
                      </p>
                    ) : null}
                    {v.rErn ? (
                      <p role="alert" id="e-rn1560" style={st.fieldError}>
                        {v.rErn}
                      </p>
                    ) : null}
                    <p style={st.smallMuted}>A review covers one version. It approves no borrowing.</p>
                  </div>
                ) : null}
                {v.hasH ? (
                  <>
                    <h4 style={st.h14}>History of the draft</h4>
                    <ul style={st.bulletList}>
                      {(v.hist ?? []).map((r: Values, i0: number) => (
                        <li key={i0} className={css.num} style={st.anywhere}>
                          {r?.t}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Not available here</h3>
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
                      <button type="button" aria-disabled="true" aria-describedby="hr1560" style={st.buttonHeld}>
                        ⊘ Request a draw
                      </button>
                    </div>
                    <p id="hr1560" style={st.tinyMuted}>
                      Unavailable. Borrowing is not part of the pilot.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="hd1560" style={st.buttonHeld}>
                        ⊘ Pay a distribution
                      </button>
                    </div>
                    <p id="hd1560" style={st.tinyMuted}>
                      Unavailable. This page only calculates.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="hf1560" style={st.buttonHeld}>
                        ⊘ Open in the funding page
                      </button>
                    </div>
                    <p id="hf1560" style={st.tinyMuted}>
                      Unavailable. That page takes only bounty and sponsorship briefs today. Passing it a financing brief is proposed.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="hl1560" style={st.buttonHeld}>
                        ⊘ Send to a lender
                      </button>
                    </div>
                    <p id="hl1560" style={st.tinyMuted}>
                      Unavailable. Sending is not part of the pilot.
                    </p>
                  </div>
                </div>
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
                        <strong>Cash in 125,000.00, senior fees 35,000.00, debt payment 100,000.00</strong>
                        <br />
                        requirement.cashIn, requirement.seniorFees, requirement.debtPayment
                        <br />
                        <span style={st.muted}>
                          Demo terms. The amounts match issue #1560 and a repository test. The dates are chosen for this demo. Distributions
                          are limited to 125,000.00 in the same terms.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Test cash added</strong>
                        <br />
                        None
                        <br />
                        <span style={st.muted}>
                          Typed on this page to test the answer. No evidence supports it, so the draft brief never counts it.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Unpaid, paid in order, coverage ratio, distributions on hold</strong>
                        <br />
                        period.unpaid, period.ratio, period.distribution
                        <br />
                        <span style={st.muted}>
                          Calculated here with the same rules as project-finance-1.0.0 on the main branch. LLCR, the loan life ratio, is not
                          shown.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Collateral 800,000.00, lending rate 70%, reserve 60,000.00, drawn 400,000.00</strong>
                        <br />
                        facility.collateralValue, facility.advanceRate, facility.reserve, facility.drawn
                        <br />
                        <span style={st.muted}>Demo terms from issue #1560 and a repository test.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Can be drawn, short of the request</strong>
                        <br />
                        facility.available, facility.shortfall
                        <br />
                        <span style={st.muted}>
                          Calculated here with the same rules as project-draw-availability-1.0.0 on the main branch. It takes certificates
                          and evidence IDs as genuine and does not check them.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Largest gap, first date below zero</strong>
                        <br />
                        schedule.largestGap, schedule.firstUnpaid
                        <br />
                        <span style={st.muted}>
                          Calculated here. The main branch gives the same peaks: project-funding-gap-reference-1.0.0.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Smallest amount with fee, interest and delay; ratio after interest</strong>
                        <br />
                        requirement.leastDraw, requirement.ratioAfterDraw
                        <br />
                        <span style={st.muted}>
                          Proposed in pull request #1865, version project-funding-requirement-1.0.0. Open, not merged.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Draft brief</strong>
                        <br />
                        brief.*
                        <br />
                        <span style={st.muted}>
                          Proposed in pull request #1865. It returns data only. Preparing and reviewing on this page are part of this
                          design.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>CERT-23 dates, repayment left on TL-07, all people</strong>
                        <br />
                        None
                        <br />
                        <span style={st.muted}>Fictional, chosen for this demo.</span>
                      </li>
                    </ul>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {v.park ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Loan terms are not open to J. Park</h3>
              </div>
              <p id="x1560" tabIndex={-1} role="status" style={st.answer}>
                J. Park can open the project but not its loan terms.
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                No amount, ratio, date or limit is shown, because each one reveals the terms. A. Okafor, the owner, grants access. This
                access rule is part of the demo, not the product. To continue, choose another person under Demo conditions.
              </p>
            </section>
          ) : null}
          {v.noT ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>No loan terms recorded</h3>
              </div>
              <p id="nt1560" tabIndex={-1} role="status" style={st.answer}>
                Not calculated: there are no loan terms.
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                Without terms, what is due and what can be drawn are both unknown. That is not the same as zero.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.addT} style={st.buttonPrimary}>
                  Add the demo loan terms
                </button>
              </div>
              {v.nm ? (
                <p id="nm1560" tabIndex={-1} role="status" style={st.callout}>
                  {v.nm}
                </p>
              ) : null}
            </section>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <label style={st.fieldLabel}>
                Acting as
                <select value={v.who} onChange={v.setWho} id="who1560" style={st.input}>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="AO">A. Okafor, treasurer and owner</option>
                  <option value="JP">J. Park, read-only</option>
                </select>
              </label>
              {v.canN ? (
                <label style={st.checkRow}>
                  <input type="checkbox" checked={!!v.none} onChange={v.setNone} style={st.checkbox} />
                  Show the page with no loan terms
                </label>
              ) : null}
            </div>
            <p style={st.smallMuted}>
              In this demo only R. Lindqvist and A. Okafor change the entries the draft rests on and prepare it, and only M. Haddad reviews
              it. The amount requested is not in the draft, so M. Haddad can change it too. J. Park has no access to loan terms.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you did in this demo</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.noP ? (
              <>
                {v.logNone ? <p style={st.smallMuted}>Nothing yet. Each action is listed here.</p> : null}
                <ul style={st.bulletList}>
                  {(v.log ?? []).map((l: Values, i0: number) => (
                    <li key={i0} className={css.num} style={st.anywhere}>
                      {l?.t}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {v.park ? <p style={st.smallMuted}>Not shown. The list can reveal the loan terms.</p> : null}
          </section>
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
            <h3 style={st.h18}>Version 1 of the draft brief is prepared</h3>
          </div>
          <p style={st.lead}>
            It asks for 10,000.00 in cash, or 10,353.54 borrowed on FAC-03, by 31 Mar 2027. It lists what is not resolved. It stays on this
            page: it is not saved, not passed to the funding page and not sent. M. Haddad reviews it next.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the draft brief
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
            <h3 style={st.h18}>No loan terms recorded</h3>
          </div>
          <p style={st.lead}>
            PRJ-014 has no loan terms, so nothing is calculated. What is due and what can be drawn are unknown, which is not the same as
            zero.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page without loan terms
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
            <h3 style={st.h18}>Working out the schedule</h3>
          </div>
          <p style={st.lead}>
            Applying the loan limits, the arrival date, the fee, the interest and the ratio test. This state is for the demo; the sum itself
            is instant.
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
            <h3 style={st.h18}>Loan terms are not open to J. Park</h3>
          </div>
          <p style={st.lead}>
            No amount, ratio or limit is shown to J. Park, because each one reveals the loan terms. A. Okafor grants access. This rule is
            part of the demo, not the product.
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimary}>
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
            <h3 style={st.h18}>The certificate has expired</h3>
          </div>
          <p style={st.lead}>
            CERT-22 was last valid on 30 Nov 2026. What FAC-03 can lend falls from 100,000.00 to 0.00 until a current certificate is
            supplied. The gap of 10,000.00 on 31 Mar 2027 stays open.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the page with CERT-22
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
            <h3 style={st.h18}>A current certificate is in place</h3>
          </div>
          <p style={st.lead}>
            CERT-23 is valid from 1 Dec 2026 to 30 Jun 2027, so FAC-03 can lend up to 100,000.00 again. The 10,000.00 on 31 Mar 2027 is
            still unpaid until money arrives.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the amount with CERT-23
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1560() {
  return <IssueScreen issue={1560} screen={Screen} context={Context} view={View} />;
}
