"use client";
// #1551 Multi-party review decision with conditions and dissent
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1551.mjs";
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
        <div style={st.tinyNote}>Reviews / Submitted record</div>
        <h2 style={st.title}>Committee review of the downside plan RUN-2292</h2>
        <p style={st.intro}>
          Whether the result may be used, who decided what, and on which exact version. In this demo, today is 15 Dec 2026. All data is
          fictional.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Approvals" value={v.k1} note={v.k1s} />
          <Kpi label="Condition" value={v.k2} note={v.k2s} />
          <Kpi label="Dissent" value={v.k3} note={v.k3s} />
          <Kpi label="Cash, end of Dec 2028" value={v.k4} note="RUN-2292, downside plan. Leaves the bridge out" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>May RUN-2292 be used in a report, funding submission or export now?</h3>
              <span style={st.pill}>Demo record and simulated entries</span>
            </div>
            <p id="out1551" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.hT}
            </p>
            <p style={st.smallMuted}>{v.hD}</p>
            <ul style={st.plainList}>
              {(v.why ?? []).map((r: Values, i0: number) => (
                <li
                  key={i0}
                  style={{
                    borderLeft: `3px solid ${r?.c}`,
                    paddingLeft: "10px",
                    fontSize: "14px",
                    lineHeight: "1.5",
                    overflowWrap: "anywhere",
                  }}
                >
                  <strong>{r?.h}</strong> {r?.t}
                </li>
              ))}
            </ul>
            <p style={st.text}>{v.nx}</p>
            <h4 style={st.h14}>Date of the next entry</h4>
            <div role="group" aria-label="Date of the next entry" style={st.wrap8}>
              {(v.days ?? []).map((o: Values, i0: number) => (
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
            <p style={st.smallMuted}>A later date is a simulation. The answer, the condition and new entries all use it.</p>
            {v.dy ? (
              <p id="dy1551" tabIndex={-1} role="status" style={st.callout}>
                {v.dy}
              </p>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Who decided what, on which version</h3>
              <span style={st.pill}>Demo record and simulated entries</span>
            </div>
            {v.hasV ? (
              <div role="group" aria-label="Review shown" style={st.wrap8}>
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
            ) : null}
            <p style={st.smallMuted}>{v.vT}</p>
            <p id="hi1551" tabIndex={-1} role="status" style={st.textStrong}>
              {v.hiT}
            </p>
            {v.wide ? (
              <table className={css.table} style={st.table}>
                <caption style={st.caption}>{v.hC}</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("17%")}>
                      When
                    </th>
                    <th scope="col" style={st.columnHead("16%")}>
                      Who
                    </th>
                    <th scope="col" style={st.columnHead("38%")}>
                      What they did
                    </th>
                    <th scope="col" style={st.columnHead("10%")}>
                      Version
                    </th>
                    <th scope="col" style={st.columnHead("19%")}>
                      Result
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.hist ?? []).map((r: Values, i0: number) => (
                    <tr key={i0}>
                      <th scope="row" style={st.cellHead}>
                        {r?.a}
                      </th>
                      <td className={css.num} style={st.cell}>
                        {r?.b}
                        <span style={{ display: "block", fontWeight: "400", fontSize: "12px", color: "var(--mu)" }}>{r?.b2}</span>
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
                <div style={st.strong14}>{v.hC}</div>
                <ul style={st.plainList}>
                  {(v.hist ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.a}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Who</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.b}
                            <span style={{ display: "block", fontWeight: "400", fontSize: "12px", color: "var(--mu)" }}>{r?.b2}</span>
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>What they did</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.c}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Version</dt>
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
            <h4 style={st.h14}>{v.pC}</h4>
            <ul
              style={{
                listStyle: "none",
                margin: "0",
                padding: "0",
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))",
                gap: "10px 16px",
              }}
            >
              {(v.people ?? []).map((r: Values, i0: number) => (
                <li
                  key={i0}
                  style={{
                    borderLeft: `3px solid ${r?.k}`,
                    paddingLeft: "10px",
                    fontSize: "13px",
                    lineHeight: "1.5",
                    overflowWrap: "anywhere",
                  }}
                >
                  <strong>{r?.a}.</strong> {r?.d}
                  <span style={{ display: "block", fontWeight: "400", fontSize: "12px", color: "var(--mu)" }}>{r?.b}</span>
                </li>
              ))}
            </ul>
            <p style={st.smallMuted}>
              REV-0131 is the committee review, requested by R. Lindqvist. It is separate from review packet 1 in the team inbox, where A.
              Okafor asked for the review and N. Varga is a reviewer.
            </p>
            <p style={st.tinyMutedText}>
              The policy, POL-REV r3 (demo), and the conditions are kept beside the demo fingerprint, not inside it. The fingerprint is a
              label, not a security feature.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Record a decision</h3>
              <span style={st.pill}>Simulated here</span>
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
                  Acting as (demo only)
                  <select value={v.who} onChange={v.setWho} id="who1551" style={st.input}>
                    <option value="osei">K. Osei, independent reviewer</option>
                    <option value="okafor">A. Okafor, treasurer and owner, chair</option>
                    <option value="weber">T. Weber, independent validator</option>
                    <option value="haddad">M. Haddad, reviewer, excluded here</option>
                    <option value="lindqvist">R. Lindqvist, analyst, prepared it</option>
                    <option value="varga">N. Varga, independent reviewer</option>
                    <option value="park">J. Park, read-only</option>
                  </select>
                </label>
                <p
                  id="can1551"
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
                  {v.can}
                </p>
                <p style={st.smallMuted}>Also used for receipts, access and new reviews below. Entries are dated {v.dT}.</p>
              </div>
              <div style={st.stack12min}>
                <label style={st.fieldLabel}>
                  Decision
                  <select
                    value={v.dec}
                    onChange={v.setDec}
                    id="de1551"
                    aria-invalid={v.inv?.err?.de}
                    aria-describedby="e-de1551"
                    style={st.input}
                  >
                    <option value="">Choose a decision</option>
                    <option value="approve">Approve</option>
                    <option value="approve_with_conditions">Approve with a condition</option>
                    <option value="request_changes">Ask for changes</option>
                    <option value="reject">Reject</option>
                  </select>
                </label>
                {v.err?.de ? (
                  <p role="alert" id="e-de1551" style={st.fieldError}>
                    {v.err?.de}
                  </p>
                ) : null}
                {v.isC ? (
                  <>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Bridge amount, USD
                        <input
                          type="text"
                          inputMode="decimal"
                          id="cA1551"
                          value={v.cA}
                          onChange={v.setCA}
                          aria-invalid={v.inv?.err?.cA}
                          aria-describedby="e-cA1551"
                          style={st.input}
                        />
                      </label>
                      <label style={st.fieldLabel}>
                        Must close by
                        <input
                          type="text"
                          id="cD1551"
                          value={v.cD}
                          onChange={v.setCD}
                          aria-invalid={v.inv?.err?.cD}
                          aria-describedby="e-cD1551"
                          style={st.input}
                        />
                      </label>
                    </div>
                    {v.err?.cA ? (
                      <p role="alert" id="e-cA1551" style={st.fieldError}>
                        {v.err?.cA}
                      </p>
                    ) : null}
                    {v.err?.cD ? (
                      <p role="alert" id="e-cD1551" style={st.fieldError}>
                        {v.err?.cD}
                      </p>
                    ) : null}
                  </>
                ) : null}
                <label style={st.fieldStack}>
                  Reason
                  <textarea
                    id="wy1551"
                    rows={2}
                    maxLength={2000}
                    value={v.why2}
                    onChange={v.setWhy}
                    aria-invalid={v.inv?.err?.wy}
                    aria-describedby="e-wy1551"
                    style={st.textarea}
                  />
                </label>
                {v.err?.wy ? (
                  <p role="alert" id="e-wy1551" style={st.fieldError}>
                    {v.err?.wy}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" onClick={v.decideGo} style={st.buttonPrimary}>
                    Record the decision
                  </button>
                  {v.mine ? (
                    <button type="button" onClick={v.backGo} style={st.button}>
                      Take my decision back
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            {v.dc ? (
              <p id="dc1551" tabIndex={-1} role="status" style={st.callout}>
                {v.dc}
              </p>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Has the bridge closed for the right amount, on time?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <ul style={st.plainList}>
              {(v.cds ?? []).map((r: Values, i0: number) => (
                <li
                  key={i0}
                  style={{
                    borderLeft: `3px solid ${r?.c}`,
                    paddingLeft: "10px",
                    fontSize: "14px",
                    lineHeight: "1.5",
                    overflowWrap: "anywhere",
                  }}
                >
                  <strong>
                    {r?.t}. {r?.w}.
                  </strong>{" "}
                  {r?.s}
                </li>
              ))}
            </ul>
            {v.noC ? <p style={st.text}>{v.noCT}</p> : null}
            {v.g3 ? (
              <p style={st.smallMuted}>
                A second receipt with the exact amount would read as met without a new decision by the person who set the condition. Whether
                that is enough is an owner decision.
              </p>
            ) : null}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.stack12min}>
                {v.many ? (
                  <div role="group" aria-label="Condition" style={st.wrap8}>
                    {(v.cps ?? []).map((o: Values, i0: number) => (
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
                {v.hasX ? (
                  <>
                    <h4 style={st.h14}>Fill in an example</h4>
                    <div role="group" aria-label="Example receipt" style={st.wrap8}>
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
                  </>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Bridge closed on
                    <input
                      type="text"
                      id="rD1551"
                      value={v.rD}
                      onChange={v.setRD}
                      aria-invalid={v.inv?.err?.rD}
                      aria-describedby="e-rD1551"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Amount received
                    <input
                      type="text"
                      inputMode="decimal"
                      id="rA1551"
                      value={v.rA}
                      onChange={v.setRA}
                      aria-invalid={v.inv?.err?.rA}
                      aria-describedby="e-rA1551"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Currency
                    <select value={v.rC} onChange={v.setRC} id="rC1551" style={st.input}>
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                    </select>
                  </label>
                </div>
                {v.err?.rD ? (
                  <p role="alert" id="e-rD1551" style={st.fieldError}>
                    {v.err?.rD}
                  </p>
                ) : null}
                {v.err?.rA ? (
                  <p role="alert" id="e-rA1551" style={st.fieldError}>
                    {v.err?.rA}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" onClick={v.rcGo} style={st.buttonPrimary}>
                    Record a bridge receipt
                  </button>
                </div>
                {v.rc ? (
                  <p id="rc1551" tabIndex={-1} role="status" style={st.callout}>
                    {v.rc}
                  </p>
                ) : null}
                <p style={st.smallMuted}>
                  Nobody declares the condition met. It is worked out from the receipt: exact amount, same currency, closed in time. A
                  receipt here is typed, not checked with a bank.
                </p>
              </div>
              <div style={st.stack12min}>
                <h4 style={st.h14}>What a receipt leads to</h4>
                <ul style={st.plainList}>
                  {(v.cp ?? []).map((r: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        borderLeft: `3px solid ${r?.k}`,
                        paddingLeft: "10px",
                        fontSize: "13px",
                        lineHeight: "1.5",
                        overflowWrap: "anywhere",
                      }}
                    >
                      <strong>{r?.a}.</strong> {r?.b}. {r?.c}.
                    </li>
                  ))}
                </ul>
                <p style={st.tinyMutedText}>
                  Tested on a copy of REV-0131, with an approval by K. Osei added, so only the condition decides.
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
              <p style={st.small}>{v.wiL}</p>
              <div style={st.row}>
                <button type="button" aria-pressed={v.wiP} onClick={v.wiF} style={st.choice}>
                  Show the what-if table: {v.wiT}
                </button>
              </div>
            </div>
            {v.wiO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>What-if, outside the model. Interest and repayment are left out</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("30%")}>
                          Bridge
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          First month-end below zero
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          Full months before it
                        </th>
                        <th scope="col" style={st.columnHead("22%", "right")}>
                          Cash, end of Dec 2028
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.wi ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>What-if, outside the model. Interest and repayment are left out</div>
                    <ul style={st.plainList}>
                      {(v.wi ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>First month-end below zero</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Full months before it</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Cash, end of Dec 2028</dt>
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
              <h3 style={st.h15}>What would travel with the result</h3>
              <span style={st.pill}>Proposed, not in the product</span>
            </div>
            <p id="tr1551" tabIndex={-1} role="status" style={st.answer}>
              {v.trT}
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.stack12min}>
                <h4 style={st.h14}>Carried by all three</h4>
                <dl style={st.factList}>
                  {(v.trv ?? []).map((d: Values, i0: number) => (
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
                <h4 style={st.h14}>Where it would go</h4>
                <ul style={st.plainList}>
                  {(v.tgs ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                      <strong>
                        {r?.a}: {r?.b}.
                      </strong>{" "}
                      {r?.c}
                    </li>
                  ))}
                </ul>
                <p style={st.smallMuted}>
                  The review covers the board cash section only. Whether that is enough for the committee memo RPT-0042 or for a funding
                  submission is an owner decision.
                </p>
              </div>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hs1551" style={st.buttonHeld}>
                    ⊘ Send the report
                  </button>
                </div>
                <p id="hs1551" style={st.tinyMuted}>
                  Unavailable. No sending in the pilot.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hf1551" style={st.buttonHeld}>
                    ⊘ Submit for funding
                  </button>
                </div>
                <p id="hf1551" style={st.tinyMuted}>
                  Unavailable. No submitting in the pilot.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hx1551" style={st.buttonHeld}>
                    ⊘ Export the record
                  </button>
                </div>
                <p id="hx1551" style={st.tinyMuted}>
                  Unavailable. This is a preview only.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hp1551" style={st.buttonHeld}>
                    ⊘ Share the pack
                  </button>
                </div>
                <p id="hp1551" style={st.tinyMuted}>
                  Unavailable. No sharing in the pilot.
                </p>
              </div>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>End access, or hand a place to someone else</h3>
              <span style={st.pill}>Simulated here</span>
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
                  Reviewer
                  <select value={v.tgt} onChange={v.setTgt} id="tg1551" style={st.input}>
                    <option value="osei">K. Osei</option>
                    <option value="weber">T. Weber</option>
                    <option value="haddad">M. Haddad</option>
                    <option value="varga">N. Varga</option>
                    <option value="lindqvist">R. Lindqvist</option>
                  </select>
                </label>
                <div style={st.row}>
                  <button type="button" onClick={v.revGo} style={st.button}>
                    End their access
                  </button>
                </div>
                <p style={st.smallMuted}>They can no longer decide. Past decisions keep their name and date.</p>
              </div>
              <div style={st.stack12min}>
                <label style={st.fieldLabel}>
                  Hand their undecided place to
                  <select value={v.to} onChange={v.setTo} id="to1551" style={st.input}>
                    <option value="varga">N. Varga, independent reviewer</option>
                    <option value="osei">K. Osei, independent reviewer</option>
                    <option value="weber">T. Weber, independent validator</option>
                    <option value="park">J. Park, read-only</option>
                  </select>
                </label>
                <p style={st.small}>{v.mvT}</p>
                <div style={st.row}>
                  <button type="button" onClick={v.movGo} style={st.button}>
                    Hand over the place
                  </button>
                </div>
                <p style={st.smallMuted}>Only a place without a decision can move. No signature is copied.</p>
              </div>
            </div>
            {v.ac ? (
              <p id="ac1551" tabIndex={-1} role="status" style={st.callout}>
                {v.ac}
              </p>
            ) : null}
            <h4 style={st.h14}>An approver loses access later. Does the approval still count?</h4>
            <div role="group" aria-label="Rule for an approval after access ends" style={st.wrap8}>
              {(v.cnts ?? []).map((o: Values, i0: number) => (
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
              id="ct1551"
              tabIndex={-1}
              role="status"
              style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--tx)", fontWeight: "400", overflowWrap: "anywhere" }}
            >
              {v.cntT}
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="ha" style={st.buttonHeld}>
                    ⊘ Give access back
                  </button>
                </div>
                <p id="ha" style={st.tinyMuted}>
                  Unavailable. The owner grants access in project administration, never from a review.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.owP} onClick={v.owF} style={st.choice}>
                    Show the open owner decisions: {v.owT}
                  </button>
                </div>
                <p style={st.tinyMutedText}>Which rule applies is one of them.</p>
              </div>
            </div>
            {v.owO ? (
              <ul style={st.bulletList}>
                <li>Is an approval of the board cash section enough for memo RPT-0042 or a funding submission?</li>
                <li>Does an approval still count after the approver’s access ends?</li>
                <li>
                  Who confirms a bridge receipt? Today any active reviewer could record one, including the person who set the condition.
                </li>
                <li>What is a material change? No definition exists, so every review here needs the same two approvals.</li>
                <li>Does dissent block use, or only travel? POL-REV r3 lets it travel, even when it is a rejection.</li>
                <li>How long are decisions and refused attempts kept?</li>
                <li>May the chair both approve and administer the review? A. Okafor does both here.</li>
              </ul>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Has the submission changed since it was reviewed?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <p id="cm1551" tabIndex={-1} role="status" style={st.textStrong}>
              {v.cmT}
            </p>
            {v.cmH ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.cmC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("16%")}>
                          Item
                        </th>
                        <th scope="col" style={st.columnHead("34%")}>
                          Submitted, revision 1
                        </th>
                        <th scope="col" style={st.columnHead("34%")}>
                          {v.cur}
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Compared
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
                    <div style={st.strong14}>{v.cmC}</div>
                    <ul style={st.plainList}>
                      {(v.cmp ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Submitted, revision 1</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>{v.cur}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Compared</dt>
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
            {v.noW && v.noR2 ? (
              <p style={st.smallMuted}>Once the submission has changed, A. Okafor can open REV-0132 to replace REV-0131. {v.plT}</p>
            ) : null}
            {v.noW ? (
              <div style={st.row}>
                {v.t1 ? (
                  <button type="button" onClick={v.termGo} style={st.button}>
                    Attach the USD 600,000 term sheet
                  </button>
                ) : null}
                {v.noR2 ? (
                  <button type="button" onClick={v.openGo} style={st.button}>
                    Open REV-0132 to replace REV-0131
                  </button>
                ) : null}
                <button type="button" onClick={v.wdGo} style={st.button}>
                  Withdraw the submission
                </button>
              </div>
            ) : null}
            <div style={st.row}>
              <button type="button" aria-pressed={v.caP} onClick={v.caF} style={st.choice}>
                Show every item compared: {v.caT}
              </button>
              <p style={st.smallMuted}>Only R. Lindqvist can change or withdraw the submission.</p>
            </div>
            {v.rp ? (
              <p id="rp1551" tabIndex={-1} role="status" style={st.callout}>
                {v.rp}
              </p>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Do the awkward cases end as they should?</h3>
              <span style={st.pill}>Test on a copy</span>
            </div>
            <p id="aw1551" tabIndex={-1} role="status" style={st.textStrong}>
              {v.awT}
            </p>
            <div role="group" aria-label="Case to open" style={st.wrap8}>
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
            {v.csO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>History lines added on a copy of REV-0131, times in UTC</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("14%")}>
                          When
                        </th>
                        <th scope="col" style={st.columnHead("12%")}>
                          Who
                        </th>
                        <th scope="col" style={st.columnHead("21%")}>
                          What arrives
                        </th>
                        <th scope="col" style={st.columnHead("10%")}>
                          Version
                        </th>
                        <th scope="col" style={st.columnHead("17%")}>
                          Expected
                        </th>
                        <th scope="col" style={st.columnHead("15%")}>
                          Result
                        </th>
                        <th scope="col" style={st.columnHead("11%")}>
                          Compared
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.csL ?? []).map((r: Values, i0: number) => (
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
                            {r?.v}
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
                    <div style={st.strong14}>History lines added on a copy of REV-0131, times in UTC</div>
                    <ul style={st.plainList}>
                      {(v.csL ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Who</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What arrives</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Version</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.v}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Expected</dt>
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
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Compared</dt>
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
                <p
                  id="cs1551"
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
                  {v.csT}
                </p>
              </>
            ) : null}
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
                    <strong>Cash −1,446,713, first month-end below zero, full months</strong>
                    <br />
                    run.closingCash, run.months
                    <br />
                    <span style={st.muted}>
                      Calculated here from the six inputs of ASM-0007 v4 with 2% monthly revenue growth, as in RUN-2292.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Approvals, dissent, condition, may it be used</strong>
                    <br />
                    review.approvals, review.dissent, review.conditions, review.allowed
                    <br />
                    <span style={st.muted}>
                      Worked out here with the rules proposed in pull request #1861, checked on 23 Dec 2026. Open, not merged, not stored,
                      no screen for a review. Its 32 tests pass. The rules on this page gave the same results in 21,000 random steps.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Exact version</strong>
                    <br />
                    review.submission.fingerprint
                    <br />
                    <span style={st.muted}>
                      A demo label made from the run, the assumptions, the evidence, the attachments, the list of required attachments, the
                      scope, who prepared it and the revision number.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Reviewer place and access at the time</strong>
                    <br />
                    review.places
                    <br />
                    <span style={st.muted}>Demo record. Places GR-01 to GR-06, access until 1 Apr 2027.</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Stored reviews today</strong>
                    <br />
                    None
                    <br />
                    <span style={st.muted}>
                      The main branch can store only approve and reject, and every named reviewer must approve. It has no condition,
                      dissent, conflict, handover or replacement.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>What travels to a report, a submission or an export</strong>
                    <br />
                    result.review, result.dissent, result.conditions
                    <br />
                    <span style={st.muted}>
                      Proposed here. The report code in #1861 checks that use is allowed, but copies neither the dissent nor the condition.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>
                      Refusing a hand-over to a read-only person or to anyone whose access ended, keeping an earlier condition visible, and
                      showing a withdrawal before a changed submission
                    </strong>
                    <br />
                    None
                    <br />
                    <span style={st.muted}>Extra rules proposed for this page. They are not in #1861.</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>All people, dates, amounts and attachments</strong>
                    <br />
                    None
                    <br />
                    <span style={st.muted}>Fictional, chosen for this demo.</span>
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
            {v.logNone ? (
              <p style={st.smallMuted}>
                Nothing yet. Recorded entries, refusals and changes to the submission are listed here. Looking around is not.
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
            <h3 style={st.h18}>K. Osei approved. The result still may not be used</h3>
          </div>
          <p style={st.lead}>
            Both approvals are in, from A. Okafor and K. Osei. The bridge of USD 750,000 has not closed, so condition CND-01 is open. The
            next step is a bridge receipt for exactly that amount, closed by 31 Jan 2027. T. Weber’s request for changes stays attached.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              See the review after both approvals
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
            <h3 style={st.h18}>Submitted, and nobody has decided yet</h3>
          </div>
          <p style={st.lead}>
            RUN-2292 was submitted for review on 14 Dec 2026, 08:30 UTC. There are 0 of 2 approvals, no condition and no dissent. A. Okafor
            and T. Weber can decide. The result may not be used.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the review before any decision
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
            <h3 style={st.h18}>Loading the review</h3>
          </div>
          <p style={st.lead}>
            Fetching the decisions, the exact version and who may decide now. No answer, figure or button is shown until all three are
            checked.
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
            <h3 style={st.h18}>J. Park cannot decide on this review</h3>
          </div>
          <p style={st.lead}>
            J. Park can read this review but holds no reviewer place, so cannot decide, record a receipt or change who reviews. A. Okafor
            assigns reviewers. No figures are shown on this tab.
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimaryBase}>
              See the review as J. Park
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
            <h3 style={st.h18}>The submission changed after it was reviewed</h3>
          </div>
          <p style={st.lead}>
            The bridge term sheet now says USD 600,000 instead of USD 750,000. REV-0131 covers the earlier revision, so its approval does
            not cover this one. A. Okafor can open REV-0132, which copies no decision.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Compare the two revisions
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
            <h3 style={st.h18}>Two reviewers decided in the same minute</h3>
          </div>
          <p style={st.lead}>
            On 14 Dec 2026 at 10:00 UTC, T. Weber asked for changes and A. Okafor approved with a condition. Both decisions were kept, and
            neither replaced the other.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open the history
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1551() {
  return <IssueScreen issue={1551} screen={Screen} context={Context} view={View} />;
}
