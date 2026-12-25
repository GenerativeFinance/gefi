"use client";
// #1563 Fund review with waterfall and valuation roll-forward
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1563.mjs";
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
        <div style={st.tinyNote}>/reports</div>
        <h2 style={st.title}>Fund review: who receives what</h2>
        <p style={st.intro}>
          See how each payout is shared, whether ownership, value and rates agree, and what still blocks a draft report.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Received and shared out" value={v.kA} note={v.kAs} />
          <Kpi label="Still planned, not received" value={v.kB} note={v.kBs} />
          <Kpi label="Checks that agree" value={v.kC} note={v.kCs} />
          <Kpi label="Value left after payouts" value={v.kD} note={v.kDs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Who receives what, and do the records agree?</h3>
              <span style={st.pill}>Demo records, amounts simulated here</span>
            </div>
            <p id="hd1563" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.hT}
            </p>
            <p style={st.text}>{v.hP}</p>
            {v.hasP ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Fund FND-02 (demo), payouts under agreement v3 as of 30 Nov 2026, USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("28%")}>
                          Who
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          Received 15 Oct 2026
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          Planned 15 Jan 2027
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          Planned 15 Apr 2027
                        </th>
                        <th scope="col" style={st.columnHead("18%", "right")}>
                          All three
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.who_ ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.n}
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.a}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.c}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.t}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>Fund FND-02 (demo), payouts under agreement v3 as of 30 Nov 2026, USD</div>
                    <ul style={st.plainList}>
                      {(v.who_ ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.n}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Received 15 Oct 2026</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.a}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Planned 15 Jan 2027</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Planned 15 Apr 2027</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>All three</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.t}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p style={st.smallMuted}>{v.tN}</p>
              </>
            ) : null}
            <h4 style={st.h14}>Trace FND-02 from share events to value</h4>
            <ol
              aria-label="Trace"
              style={{
                listStyle: "none",
                margin: "0",
                padding: "0",
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                gap: "8px",
              }}
            >
              {(v.trace ?? []).map((r: Values, i0: number) => (
                <li key={i0} style={{ display: "flex" }}>
                  <button
                    type="button"
                    onClick={r?.go}
                    style={{
                      width: "100%",
                      minHeight: "60px",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: "1px solid var(--control-border)",
                      background: "transparent",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "13px",
                      textAlign: "left",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                    }}
                  >
                    <strong>{r?.n}</strong>
                    <span style={{ color: "var(--mu)", overflowWrap: "anywhere" }}>{r?.v}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What must agree before a draft report?</h3>
              <span style={st.pill}>Proposed, simulated here</span>
            </div>
            <p
              id="g1563"
              tabIndex={-1}
              role="status"
              style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", color: "var(--tx)", fontWeight: "600", overflowWrap: "anywhere" }}
            >
              {v.gT}
            </p>
            <ol
              style={{
                listStyle: "none",
                margin: "0",
                padding: "0",
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                gap: "8px",
              }}
            >
              {(v.cks ?? []).map((r: Values, i0: number) => (
                <li
                  key={i0}
                  style={{
                    boxSizing: "border-box",
                    border: "1px solid var(--ln)",
                    borderRadius: "8px",
                    padding: "10px 12px",
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "8px 16px",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div
                    style={{
                      flex: "1 1 200px",
                      minWidth: "0",
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                      fontSize: "13px",
                      lineHeight: "1.5",
                    }}
                  >
                    <span style={st.strong14}>
                      {r?.n}: <span style={{ color: r?.col }}>{r?.s}</span>
                    </span>
                    <span className={css.num} style={st.anywhere}>
                      {r?.w}
                    </span>
                  </div>
                  <button type="button" onClick={r?.go} style={st.button}>
                    {r?.b}
                  </button>
                </li>
              ))}
            </ol>
            <div style={st.row}>
              <h4 style={st.h14}>Create a draft report input</h4>
              <p style={st.smallMuted}>You are acting as {v.nm}.</p>
              <button type="button" onClick={v.toWho} style={st.button}>
                Change person
              </button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end" }}>
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                  fontSize: "13px",
                  fontWeight: "600",
                  flex: "1 1 260px",
                  minWidth: "0",
                }}
              >
                What you checked
                <input
                  type="text"
                  id="dw1563"
                  value={v.dW}
                  onChange={v.setDW}
                  aria-invalid={v.inv?.err?.dw}
                  aria-describedby="e-dw1563"
                  style={st.input}
                />
              </label>
              <button type="button" onClick={v.mkD} style={st.buttonPrimary}>
                Create draft report input
              </button>
            </div>
            {v.err?.dw ? (
              <p role="alert" id="e-dw1563" style={st.fieldError}>
                {v.err?.dw}
              </p>
            ) : null}
            {v.dM ? (
              <p id="dm1563" tabIndex={-1} role="status" style={st.callout}>
                {v.dM}
              </p>
            ) : null}
            {v.hasD ? (
              <ul style={st.plainList}>
                {(v.drafts ?? []).map((r: Values, i0: number) => (
                  <li key={i0} style={st.disclosure}>
                    <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                      <span style={st.disclosureText}>
                        <span style={st.stackMin}>
                          <span style={st.strong14}>{r?.t}</span>
                          <span style={st.tinyMutedAny}>{r?.u}</span>
                        </span>
                        <span style={{ fontSize: "13px", fontWeight: "600", color: r?.col }}>{r?.s}</span>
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
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="sh1563" style={st.buttonHeld}>
                    ⊘ Share with investors or export
                  </button>
                </div>
                <p id="sh1563" style={st.tinyMuted}>
                  {v.shW}
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="rl1563" style={st.buttonHeld}>
                    ⊘ Release distribution
                  </button>
                </div>
                <p id="rl1563" style={st.tinyMuted}>
                  Unavailable. GeFi makes no payments, and no approval here releases money.
                </p>
              </div>
            </div>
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
                <h3 style={st.h15}>Which event happened first?</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p id="o1563" tabIndex={-1} role="status" style={st.textStrong}>
                {v.oT}
              </p>
              <p style={st.smallMuted}>
                Two events are dated 3 Mar 2026: {v.e1}, a 2-for-1 split, and {v.e2}, 1,000 shares from founder to trust. The order changes
                who owns what.
              </p>
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>Common shares after both events, {v.hTot} in total</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("24%")}>
                        Holder
                      </th>
                      <th scope="col" style={st.columnHead("24%", "right")}>
                        Split first
                      </th>
                      <th scope="col" style={st.columnHead("26%", "right")}>
                        Transfer first
                      </th>
                      <th scope="col" style={st.columnHead("26%", "right")}>
                        Can be stated
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.hold_ ?? []).map((r: Values, i0: number) => (
                      <tr key={i0}>
                        <th scope="row" style={st.cellHead}>
                          {r?.n}
                        </th>
                        <td className={css.num} style={st.cellRight}>
                          {r?.a}
                        </td>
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
                  <div style={st.strong14}>Common shares after both events, {v.hTot} in total</div>
                  <ul style={st.plainList}>
                    {(v.hold_ ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.n}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Split first</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.a}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Transfer first</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Can be stated</dt>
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
              <div style={st.row}>
                <button
                  type="button"
                  aria-expanded={v.qoP}
                  onClick={v.qoF}
                  style={{
                    minHeight: "44px",
                    padding: "0 14px",
                    borderRadius: "8px",
                    border: "1px solid var(--control-border)",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "13px",
                    fontWeight: "600",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "inline-flex",
                    gap: "8px",
                    alignItems: "center",
                  }}
                >
                  Enter the order
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 18 18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ flex: "none", transform: `rotate(${v.qoR})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
                <button type="button" aria-pressed={v.rnP} onClick={v.rnF} style={st.choice}>
                  {v.rnT}
                </button>
              </div>
              {v.rn_ ? (
                <p style={st.small}>
                  EV-101 is now EV-902 and EV-102 is now EV-201. The names changed and no holding did. The order comes from the recorded
                  position, never from the name. A draft keeps the names it was created with.
                </p>
              ) : null}
              {v.qo_ ? (
                <div style={st.box}>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 130px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      <span>Split, {v.e1}</span>
                      <select
                        value={v.oa}
                        onChange={v.setOa}
                        id="oa1563"
                        aria-invalid={v.inv?.err?.oa}
                        aria-describedby="e-oa1563"
                        style={st.input}
                      >
                        <option value="">Not known</option>
                        <option value="1">First</option>
                        <option value="2">Second</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      <span>Transfer, {v.e2}</span>
                      <select
                        value={v.ob}
                        onChange={v.setOb}
                        id="ob1563"
                        aria-invalid={v.inv?.err?.ob}
                        aria-describedby="e-ob1563"
                        style={st.input}
                      >
                        <option value="">Not known</option>
                        <option value="1">First</option>
                        <option value="2">Second</option>
                      </select>
                    </label>
                  </div>
                  {v.err?.oa ? (
                    <p role="alert" id="e-oa1563" style={st.fieldError}>
                      {v.err?.oa}
                    </p>
                  ) : null}
                  {v.err?.ob ? (
                    <p role="alert" id="e-ob1563" style={st.fieldError}>
                      {v.err?.ob}
                    </p>
                  ) : null}
                  <label style={st.fieldLabel}>
                    Document that states the order
                    <select
                      value={v.os}
                      onChange={v.setOs}
                      id="os1563"
                      aria-invalid={v.inv?.err?.os}
                      aria-describedby="e-os1563"
                      style={st.input}
                    >
                      <option value="">Choose a document</option>
                      <option value="BM-14">BM-14: split first</option>
                      <option value="Letter 7">Letter 7: transfer first</option>
                    </select>
                  </label>
                  {v.err?.os ? (
                    <p role="alert" id="e-os1563" style={st.fieldError}>
                      {v.err?.os}
                    </p>
                  ) : null}
                  <p style={st.tinyMutedText}>Board minute BM-14 is the demo record. Letter 7 is made up only to test the other order.</p>
                  <p style={st.tinyMutedText}>The stored share ledger has no field for this order today, so the field is proposed.</p>
                  <div style={st.row}>
                    <button type="button" onClick={v.oGo} style={st.buttonPrimary}>
                      Record the order
                    </button>
                  </div>
                </div>
              ) : null}
              {v.oM ? (
                <p id="om1563" tabIndex={-1} role="status" style={st.callout}>
                  {v.oM}
                </p>
              ) : null}
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>How many shares can the note become?</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p id="c1563" tabIndex={-1} role="status" style={st.textStrong}>
                {v.cT}
              </p>
              <p style={st.smallMuted}>
                NOTE-07 is USD 100,000.00 at 10.00 a share, which gives {v.cE} seed shares and no part share. A request is accepted or
                refused whole. Accepted shares count from the conversion date, {v.cD}, not from the day the request is entered.
              </p>
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>Conversion requests</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("20%")}>
                        Request
                      </th>
                      <th scope="col" style={st.columnHead("34%")}>
                        FND-02 A + B
                      </th>
                      <th scope="col" style={st.columnHead("24%")}>
                        Answer
                      </th>
                      <th scope="col" style={st.columnHead("22%", "right")}>
                        Shares left
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.reqs ?? []).map((r: Values, i0: number) => (
                      <tr key={i0}>
                        <th scope="row" style={st.cellHead}>
                          {r?.n}
                        </th>
                        <td className={css.num} style={st.cell}>
                          {r?.a}
                        </td>
                        <td className={css.num} style={st.cell}>
                          {r?.s}
                        </td>
                        <td className={css.num} style={st.cellRight}>
                          {r?.l}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              {v.narrow ? (
                <div style={st.stack8}>
                  <div style={st.strong14}>Conversion requests</div>
                  <ul style={st.plainList}>
                    {(v.reqs ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.n}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>FND-02 A + B</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.a}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Answer</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.s}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Shares left</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.l}
                            </dd>
                          </div>
                        </dl>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div style={st.row}>
                <button
                  type="button"
                  aria-expanded={v.qcP}
                  onClick={v.qcF}
                  style={{
                    minHeight: "44px",
                    padding: "0 14px",
                    borderRadius: "8px",
                    border: "1px solid var(--control-border)",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "13px",
                    fontWeight: "600",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "inline-flex",
                    gap: "8px",
                    alignItems: "center",
                  }}
                >
                  Enter a request
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 18 18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ flex: "none", transform: `rotate(${v.qcR})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-expanded={v.ptP}
                  onClick={v.ptF}
                  style={{
                    minHeight: "44px",
                    padding: "0 14px",
                    borderRadius: "8px",
                    border: "1px solid var(--control-border)",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "13px",
                    fontWeight: "600",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "inline-flex",
                    gap: "8px",
                    alignItems: "center",
                  }}
                >
                  What if a part share is left?
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 18 18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ flex: "none", transform: `rotate(${v.ptR})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </div>
              {v.qc_ ? (
                <div style={st.box}>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 120px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Request name
                      <input
                        type="text"
                        id="cn1563"
                        value={v.cN}
                        onChange={v.setCN}
                        aria-invalid={v.inv?.err?.cn}
                        aria-describedby="e-cn1563"
                        style={st.input}
                      />
                    </label>
                    <label style={st.fieldLabel}>
                      FND-02-A shares
                      <input
                        type="text"
                        inputMode="numeric"
                        id="ca1563"
                        value={v.cA}
                        onChange={v.setCA}
                        aria-invalid={v.inv?.err?.ca}
                        aria-describedby="e-ca1563"
                        style={st.input}
                      />
                    </label>
                    <label style={st.fieldLabel}>
                      FND-02-B shares
                      <input
                        type="text"
                        inputMode="numeric"
                        id="cb1563"
                        value={v.cB}
                        onChange={v.setCB}
                        aria-invalid={v.inv?.err?.cb}
                        aria-describedby="e-cb1563"
                        style={st.input}
                      />
                    </label>
                  </div>
                  {v.err?.cn ? (
                    <p role="alert" id="e-cn1563" style={st.fieldError}>
                      {v.err?.cn}
                    </p>
                  ) : null}
                  {v.err?.ca ? (
                    <p role="alert" id="e-ca1563" style={st.fieldError}>
                      {v.err?.ca}
                    </p>
                  ) : null}
                  {v.err?.cb ? (
                    <p role="alert" id="e-cb1563" style={st.fieldError}>
                      {v.err?.cb}
                    </p>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" onClick={v.cGo} style={st.buttonPrimary}>
                      Send request
                    </button>
                  </div>
                  <p style={st.tinyMutedText}>
                    Leave a box empty if that vehicle is not in the request. Sending the same request twice gives the same answer and uses
                    no more shares.
                  </p>
                </div>
              ) : null}
              {v.cM ? (
                <p id="cm1563" tabIndex={-1} role="status" style={st.callout}>
                  {v.cM}
                </p>
              ) : null}
              {v.pt_ ? (
                <div style={st.box}>
                  <p style={st.smallMuted}>Test only: a note of USD 100,007.00 at the same price.</p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Rule for the part share
                      <select value={v.pp} onChange={v.setPp} id="pp1563" style={st.input}>
                        <option value="cash_in_lieu">Pay cash, as agreed in v3</option>
                        <option value="not_agreed">No rule agreed</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Shares issued so far
                      <select value={v.pi} onChange={v.setPi} id="pi1563" style={st.input}>
                        <option value="10000">10,000</option>
                        <option value="9999">9,999</option>
                      </select>
                    </label>
                  </div>
                  <p
                    id="pr1563"
                    tabIndex={-1}
                    role="status"
                    style={{
                      margin: "0",
                      fontSize: "13px",
                      lineHeight: "1.5",
                      color: "var(--tx)",
                      fontWeight: "600",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {v.ptT}
                  </p>
                </div>
              ) : null}
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Does every payout add up?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <p
              id="y1563"
              tabIndex={-1}
              role="status"
              style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", color: "var(--tx)", fontWeight: "600", overflowWrap: "anywhere" }}
            >
              {v.yT}
            </p>
            <p style={st.smallMuted}>
              First, {v.sdP} is repaid USD 100,000.00. Then common shareholders split everything above that by shares.
            </p>
            {v.hasP ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Each payout by payment step, USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("25%")}>
                          Payout
                        </th>
                        <th scope="col" style={st.columnHead("15%", "right")}>
                          Proceeds
                        </th>
                        <th scope="col" style={st.columnHead("16%", "right")}>
                          1. {v.sdH}
                        </th>
                        <th scope="col" style={st.columnHead("16%", "right")}>
                          2. Common shares
                        </th>
                        <th scope="col" style={st.columnHead("16%", "right")}>
                          Total to holders
                        </th>
                        <th scope="col" style={st.columnHead("12%", "right")}>
                          Difference
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.tiers ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.n}
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.p}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.a}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.b}
                          </td>
                          <td className={css.num} style={st.cellRight}>
                            {r?.t}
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
                    <div style={st.strong14}>Each payout by payment step, USD</div>
                    <ul style={st.plainList}>
                      {(v.tiers ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.n}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Proceeds</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.p}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>1. {v.sdH}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.a}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>2. Common shares</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Total to holders</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.t}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Difference</dt>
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
            <div style={st.row}>
              {v.hasP ? (
                <button
                  type="button"
                  aria-expanded={v.roP}
                  onClick={v.roF}
                  style={{
                    minHeight: "44px",
                    padding: "0 14px",
                    borderRadius: "8px",
                    border: "1px solid var(--control-border)",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "13px",
                    fontWeight: "600",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "inline-flex",
                    gap: "8px",
                    alignItems: "center",
                  }}
                >
                  Rounding to the cent
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 18 18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ flex: "none", transform: `rotate(${v.roR})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              ) : null}
              {v.hasP ? (
                <button
                  type="button"
                  aria-expanded={v.flP}
                  onClick={v.flF}
                  style={{
                    minHeight: "44px",
                    padding: "0 14px",
                    borderRadius: "8px",
                    border: "1px solid var(--control-border)",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "13px",
                    fontWeight: "600",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "inline-flex",
                    gap: "8px",
                    alignItems: "center",
                  }}
                >
                  Test a payout of one cent
                  <svg
                    aria-hidden="true"
                    width="16"
                    height="16"
                    viewBox="0 0 18 18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ flex: "none", transform: `rotate(${v.flR})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              ) : null}
              <button
                type="button"
                aria-expanded={v.feP}
                onClick={v.feF}
                style={{
                  minHeight: "44px",
                  padding: "0 14px",
                  borderRadius: "8px",
                  border: "1px solid var(--control-border)",
                  background: "transparent",
                  color: "var(--tx)",
                  font: "inherit",
                  fontSize: "13px",
                  fontWeight: "600",
                  cursor: "pointer",
                  textAlign: "left",
                  display: "inline-flex",
                  gap: "8px",
                  alignItems: "center",
                }}
              >
                Fees and carry
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 18 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flex: "none", transform: `rotate(${v.feR})` }}
                >
                  <path d="M4 7l5 5 5-5" />
                </svg>
              </button>
            </div>
            {v.ro_ ? (
              <div style={st.box}>
                <div role="group" aria-label="Payouts counted" style={st.wrap8}>
                  {(v.roS ?? []).map((o: Values, i0: number) => (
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
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Common shares, running total, USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("25%")}>
                          Holder
                        </th>
                        <th scope="col" style={st.columnHead("27%", "right")}>
                          Exact
                        </th>
                        <th scope="col" style={st.columnHead("24%", "right")}>
                          To the cent
                        </th>
                        <th scope="col" style={st.columnHead("24%", "right")}>
                          Adjustment, cents
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.rnd ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.n}
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.a}
                          </td>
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
                    <div style={st.strong14}>Common shares, running total, USD</div>
                    <ul style={st.plainList}>
                      {(v.rnd ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.n}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Exact</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.a}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>To the cent</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Adjustment, cents</dt>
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
                <p style={st.smallMuted}>{v.roN}</p>
              </div>
            ) : null}
            {v.fl_ ? (
              <div style={st.box}>
                {v.flOk ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Test payouts: 30,000.34 in place of the third, then one cent, USD</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("25%")}>
                              Holder
                            </th>
                            <th scope="col" style={st.columnHead("27%", "right")}>
                              Total before
                            </th>
                            <th scope="col" style={st.columnHead("24%", "right")}>
                              Total after
                            </th>
                            <th scope="col" style={st.columnHead("24%", "right")}>
                              Change
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.fall ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.n}
                              </th>
                              <td className={css.num} style={st.cellRight}>
                                {r?.a}
                              </td>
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
                        <div style={st.strong14}>Test payouts: 30,000.34 in place of the third, then one cent, USD</div>
                        <ul style={st.plainList}>
                          {(v.fall ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.n}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Total before</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.a}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Total after</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Change</dt>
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
                <p
                  id="fl1563"
                  tabIndex={-1}
                  role="status"
                  style={{
                    margin: "0",
                    fontSize: "13px",
                    lineHeight: "1.5",
                    color: "var(--tx)",
                    fontWeight: "600",
                    overflowWrap: "anywhere",
                  }}
                >
                  {v.flT}
                </p>
              </div>
            ) : null}
            {v.fe_ ? (
              <div style={st.box}>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Before fees = fees + carry + after fees, USD</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("28%")}>
                          Payout
                        </th>
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          Before fees
                        </th>
                        <th scope="col" style={st.columnHead("12%", "right")}>
                          Fees
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Carry (manager’s share of profit)
                        </th>
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          After fees
                        </th>
                        <th scope="col" style={st.columnHead("12%", "right")}>
                          Difference
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.fees ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.n}
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.a}
                          </td>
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
                    <div style={st.strong14}>Before fees = fees + carry + after fees, USD</div>
                    <ul style={st.plainList}>
                      {(v.fees ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.n}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Before fees</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.a}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Fees</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Carry (manager’s share of profit)</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>After fees</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Difference</dt>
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
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Try another after-fees amount for FND-01, USD
                    <input
                      type="text"
                      inputMode="decimal"
                      id="fn1563"
                      value={v.fN}
                      onChange={v.setFN}
                      aria-invalid={v.inv?.err?.fn}
                      aria-describedby="e-fn1563"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.err?.fn ? (
                  <p role="alert" id="e-fn1563" style={st.fieldError}>
                    {v.err?.fn}
                  </p>
                ) : null}
                <p
                  id="fe1563"
                  tabIndex={-1}
                  role="status"
                  style={{
                    margin: "0",
                    fontSize: "13px",
                    lineHeight: "1.5",
                    color: "var(--tx)",
                    fontWeight: "600",
                    overflowWrap: "anywhere",
                  }}
                >
                  {v.feT}
                </p>
                <p style={st.tinyMutedText}>
                  Fees and carry are supplied amounts. GeFi does not calculate them, and trying a figure here changes no record.
                </p>
              </div>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>How much value is left after payouts?</h3>
              <span style={st.pill}>Demo records, amounts simulated here</span>
            </div>
            <p
              id="v1563"
              tabIndex={-1}
              role="status"
              style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", color: "var(--tx)", fontWeight: "600", overflowWrap: "anywhere" }}
            >
              {v.vT}
            </p>
            <p style={st.text}>{v.vP}</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.stack12min}>
                <div role="img" aria-label={v.barAlt} style={st.stack8}>
                  {(v.bars ?? []).map((b: Values, i0: number) => (
                    <div
                      key={i0}
                      aria-hidden="true"
                      style={{ display: "flex", flexDirection: "column", gap: "3px", fontSize: "12px", color: "var(--mu)" }}
                    >
                      <span className={css.num} style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                        <span>{b?.n}</span>
                        <span style={{ color: "var(--tx)" }}>{b?.v}</span>
                      </span>
                      <span style={{ display: "block", height: "16px", width: b?.w, borderRadius: "3px", background: b?.c }} />
                    </div>
                  ))}
                </div>
                <p style={st.smallMuted}>Total value to paid-in (TVPI) is paid out plus value left, divided by paid in. {v.vC}</p>
                <p style={st.smallMuted}>Valuation coverage: {v.vCov}</p>
                <div style={st.row}>
                  <button
                    type="button"
                    aria-expanded={v.qvP}
                    onClick={v.qvF}
                    style={{
                      minHeight: "44px",
                      padding: "0 14px",
                      borderRadius: "8px",
                      border: "1px solid var(--control-border)",
                      background: "transparent",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "13px",
                      fontWeight: "600",
                      cursor: "pointer",
                      textAlign: "left",
                      display: "inline-flex",
                      gap: "8px",
                      alignItems: "center",
                    }}
                  >
                    Enter the reported value
                    <svg
                      aria-hidden="true"
                      width="16"
                      height="16"
                      viewBox="0 0 18 18"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ flex: "none", transform: `rotate(${v.qvR})` }}
                    >
                      <path d="M4 7l5 5 5-5" />
                    </svg>
                  </button>
                </div>
              </div>
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>From the mark to 30 Nov 2026, USD</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("42%")}>
                        Step
                      </th>
                      <th scope="col" style={st.columnHead("24%", "right")}>
                        Amount
                      </th>
                      <th scope="col" style={st.columnHead("34%")}>
                        Date or source
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.steps ?? []).map((r: Values, i0: number) => (
                      <tr key={i0}>
                        <th scope="row" style={st.cellHead}>
                          {r?.n}
                        </th>
                        <td className={css.num} style={st.cellRight}>
                          {r?.a}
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
                  <div style={st.strong14}>From the mark to 30 Nov 2026, USD</div>
                  <ul style={st.plainList}>
                    {(v.steps ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.n}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Amount</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.a}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Date or source</dt>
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
            {v.qv_ ? (
              <div style={st.box}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Reported value, USD
                    <input
                      type="text"
                      inputMode="decimal"
                      id="vr1563"
                      value={v.vR}
                      onChange={v.setVR}
                      aria-invalid={v.inv?.err?.vr}
                      aria-describedby="e-vr1563"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Change in value since the mark (optional)
                    <input
                      type="text"
                      inputMode="decimal"
                      id="vx1563"
                      value={v.vX}
                      onChange={v.setVX}
                      aria-invalid={v.inv?.err?.vx}
                      aria-describedby="e-vx1563"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Date of that change
                    <input
                      type="date"
                      value={v.vD}
                      onChange={v.setVD}
                      id="vd1563"
                      aria-invalid={v.inv?.err?.vd}
                      aria-describedby="e-vd1563"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Evidence for that change
                    <input
                      type="text"
                      id="ve1563"
                      value={v.vE}
                      onChange={v.setVE}
                      aria-invalid={v.inv?.err?.ve}
                      aria-describedby="e-ve1563"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.err?.vr ? (
                  <p role="alert" id="e-vr1563" style={st.fieldError}>
                    {v.err?.vr}
                  </p>
                ) : null}
                {v.err?.vx ? (
                  <p role="alert" id="e-vx1563" style={st.fieldError}>
                    {v.err?.vx}
                  </p>
                ) : null}
                {v.err?.vd ? (
                  <p role="alert" id="e-vd1563" style={st.fieldError}>
                    {v.err?.vd}
                  </p>
                ) : null}
                {v.err?.ve ? (
                  <p role="alert" id="e-ve1563" style={st.fieldError}>
                    {v.err?.ve}
                  </p>
                ) : null}
                <p style={st.tinyMutedText}>Fill in the last three boxes only for a change in value after the mark of 30 Sep 2026.</p>
                <div style={st.row}>
                  <button type="button" onClick={v.vGo} style={st.buttonPrimary}>
                    Record this value
                  </button>
                </div>
              </div>
            ) : null}
            {v.vM ? (
              <p id="vm1563" tabIndex={-1} role="status" style={st.callout}>
                {v.vM}
              </p>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Did the credit facility make the return better?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <p
              id="f1563"
              tabIndex={-1}
              role="status"
              style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", color: "var(--tx)", fontWeight: "600", overflowWrap: "anywhere" }}
            >
              {v.fT}
            </p>
            <p style={st.smallMuted}>
              A sold holding of another demo fund, FND-01. The facility is a short loan that lets investors pay later. Amounts are before
              management fee and carry, after the cost of the loan.
            </p>
            {v.wide ? (
              <table className={css.table} style={st.table}>
                <caption style={st.caption}>The same sale, without and with the facility, USD</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("30%")}>
                      Measure
                    </th>
                    <th scope="col" style={st.columnHead("25%", "right")}>
                      Without facility
                    </th>
                    <th scope="col" style={st.columnHead("25%", "right")}>
                      With facility
                    </th>
                    <th scope="col" style={st.columnHead("20%", "right")}>
                      Change
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.fac ?? []).map((r: Values, i0: number) => (
                    <tr key={i0}>
                      <th scope="row" style={st.cellHead}>
                        {r?.n}
                      </th>
                      <td className={css.num} style={st.cellRight}>
                        {r?.a}
                      </td>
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
                <div style={st.strong14}>The same sale, without and with the facility, USD</div>
                <ul style={st.plainList}>
                  {(v.fac ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.n}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Without facility</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.a}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>With facility</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.b}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Change</dt>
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
            <p style={st.smallMuted}>{v.fNo}</p>
            <div style={st.row}>
              <button
                type="button"
                aria-expanded={v.qrP}
                onClick={v.qrF}
                style={{
                  minHeight: "44px",
                  padding: "0 14px",
                  borderRadius: "8px",
                  border: "1px solid var(--control-border)",
                  background: "transparent",
                  color: "var(--tx)",
                  font: "inherit",
                  fontSize: "13px",
                  fontWeight: "600",
                  cursor: "pointer",
                  textAlign: "left",
                  display: "inline-flex",
                  gap: "8px",
                  alignItems: "center",
                }}
              >
                Enter the exported rates
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 18 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flex: "none", transform: `rotate(${v.qrR})` }}
                >
                  <path d="M4 7l5 5 5-5" />
                </svg>
              </button>
              <button
                type="button"
                aria-expanded={v.mxP}
                onClick={v.mxF}
                style={{
                  minHeight: "44px",
                  padding: "0 14px",
                  borderRadius: "8px",
                  border: "1px solid var(--control-border)",
                  background: "transparent",
                  color: "var(--tx)",
                  font: "inherit",
                  fontSize: "13px",
                  fontWeight: "600",
                  cursor: "pointer",
                  textAlign: "left",
                  display: "inline-flex",
                  gap: "8px",
                  alignItems: "center",
                }}
              >
                When no single rate exists
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 18 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ flex: "none", transform: `rotate(${v.mxR})` }}
                >
                  <path d="M4 7l5 5 5-5" />
                </svg>
              </button>
            </div>
            {v.qr_ ? (
              <div style={st.box}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Rate without facility, as a decimal
                    <input
                      type="text"
                      inputMode="decimal"
                      id="r01563"
                      value={v.r0}
                      onChange={v.setR0}
                      aria-invalid={v.inv?.err?.r0}
                      aria-describedby="e-r01563"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Rate with facility, as a decimal
                    <input
                      type="text"
                      inputMode="decimal"
                      id="r11563"
                      value={v.r1}
                      onChange={v.setR1}
                      aria-invalid={v.inv?.err?.r1}
                      aria-describedby="e-r11563"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.err?.r0 ? (
                  <p role="alert" id="e-r01563" style={st.fieldError}>
                    {v.err?.r0}
                  </p>
                ) : null}
                {v.err?.r1 ? (
                  <p role="alert" id="e-r11563" style={st.fieldError}>
                    {v.err?.r1}
                  </p>
                ) : null}
                <p style={st.tinyMutedText}>
                  0.46 means 46%. Leave a box empty if no rate was exported. Demo calculation file: 0.4586885265391781 with the facility.
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.rGo} style={st.buttonPrimary}>
                    Record these rates
                  </button>
                  <button type="button" onClick={v.rFill} style={st.button}>
                    Fill in the full rate
                  </button>
                </div>
              </div>
            ) : null}
            {v.rM ? (
              <p id="rm1563" tabIndex={-1} role="status" style={st.callout}>
                {v.rM}
              </p>
            ) : null}
            {v.mx_ ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Two test cases</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("44%")}>
                          Cash in order, USD
                        </th>
                        <th scope="col" style={st.columnHead("32%")}>
                          What fits
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          Rate shown
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.mix ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.n}
                          </th>
                          <td className={css.num} style={st.cell}>
                            {r?.a}
                          </td>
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
                    <div style={st.strong14}>Two test cases</div>
                    <ul style={st.plainList}>
                      {(v.mix ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.n}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What fits</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.a}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Rate shown</dt>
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
                    <strong>Paid in, paid out, value left</strong>
                    <br />
                    paidInMinor, distributedMinor, valueMinor, expectedResidualMinor, reportedResidualMinor
                    <br />
                    <span style={st.muted}>
                      Demo records. The value rule is in the reference check fund_reconciliation.py, merged in #1837.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Unexplained amount and total value to paid-in</strong>
                    <br />
                    unexplainedMinor, tvpi
                    <br />
                    <span style={st.muted}>Calculated here with the same rule. An unexplained amount withholds the multiple.</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Holdings by event order</strong>
                    <br />
                    Proposed: a stored event order
                    <br />
                    <span style={st.muted}>
                      Calculated here. The merged check takes the order as input. The stored ledger has no field for it and sorts new
                      same-day events by name, so renaming can change ownership there.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Conversion right, shares issued and left</strong>
                    <br />
                    entitlementShares, issuedShares, remainingShares
                    <br />
                    <span style={st.muted}>Calculated here with the merged rule, which stores nothing.</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Cash for a part share</strong>
                    <br />
                    cashInLieuMinor, unresolvedFractionMinor
                    <br />
                    <span style={st.muted}>Calculated here</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Payouts by holder and rounding</strong>
                    <br />
                    changeMinor, roundingResidual
                    <br />
                    <span style={st.muted}>
                      Calculated here with the merged payout rule. Issue #1242 kept its rounding rule on 23 Dec 2026. No rule says how to
                      pay a negative change.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Cash gain, leftover and allowed difference</strong>
                    <br />
                    cashGainMinor, residualMinor, toleranceMinor
                    <br />
                    <span style={st.muted}>
                      Calculated here with the merged rate check. The facility amounts are supplied; no facility model exists.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Open checks and the draft</strong>
                    <br />
                    Proposed: review.exceptions_open
                    <br />
                    <span style={st.muted}>Not in the product. No fund report, export gate or saved review exists.</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Review and test</strong>
                    <br />
                    None
                    <br />
                    <span style={st.muted}>
                      Proposed reviewer role: fund accounting reviewer. Reproduce with python -m unittest tests.test_fund_reconciliation in
                      platform/services/quant-engine (21 tests), at main f6d2c1396.
                    </span>
                  </li>
                </ul>
              </>
            ) : null}
          </div>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Acting as
                <select value={v.who} onChange={v.setWho} id="who1563" style={st.input}>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="AO">A. Okafor, treasurer, owner</option>
                  <option value="JP">J. Park, can only read</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Payouts on record
                <select value={v.np} onChange={v.setNp} id="np1563" style={st.input}>
                  <option value="">One received, two planned</option>
                  <option value="y">None yet</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Oldest mark allowed
                <select value={v.lim} onChange={v.setLim} id="lim1563" style={st.input}>
                  <option value="90">90 days</option>
                  <option value="61">61 days</option>
                  <option value="60">60 days</option>
                </select>
              </label>
            </div>
            {v.sM ? (
              <p id="sm1563" tabIndex={-1} role="status" style={st.callout}>
                {v.sM}
              </p>
            ) : null}
            <p style={st.tinyMutedText}>
              These roles are proposed. R. Lindqvist enters figures. M. Haddad records the event order and creates the draft.
            </p>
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
            <h3 style={st.h18}>Draft 1 was created in this demo</h3>
          </div>
          <p style={st.lead}>
            All four checks agree, so M. Haddad could create a draft. It lists the agreement, event order, payouts, value and rates used.
            Sharing with investors is still unavailable. A mockup cannot prove that a draft was saved.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the draft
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
            <h3 style={st.h18}>No payouts yet</h3>
          </div>
          <p style={st.lead}>Fund FND-02 has a paid-in amount and a mark but no payouts. Its value is still the mark.</p>
          <div style={st.row}>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimary}>
              See the fund before payouts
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
            <h3 style={st.h18}>Checking the payouts</h3>
          </div>
          <p style={st.lead}>No amount is shown until ownership, payouts, value and rates have all loaded.</p>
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
            <h3 style={st.h18}>You cannot change this review</h3>
          </div>
          <p style={st.lead}>
            You can read this review but cannot enter figures, record the event order or create a draft. R. Lindqvist prepares it and M.
            Haddad reviews it.
          </p>
          <div style={st.row}>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimary}>
              See it as a reader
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
            <h3 style={st.h18}>The mark is too old to use</h3>
          </div>
          <p style={st.lead}>
            In this example the oldest mark allowed is 60 days, and this one is 61 days old at 30 Nov 2026. The value and the multiple are
            withheld until the fund manager supplies a newer mark.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See what is withheld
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
            <h3 style={st.h18}>The same conversion request was sent twice</h3>
          </div>
          <p style={st.lead}>
            CR-2 had already been accepted. The second send gave the same answer, issued no more shares and changed nothing.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the request
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1563() {
  return <IssueScreen issue={1563} screen={Screen} context={Context} view={View} />;
}
