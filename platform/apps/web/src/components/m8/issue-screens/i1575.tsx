"use client";
// #1575 Cited AI review pattern for analysts
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1575.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context() {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo) · PRJ-014</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/models/builder</div>
        <h2 style={st.title}>Review suggestions for the runway plan</h2>
        <p style={st.intro}>
          Open a suggestion to see the source it relies on, then accept or reject it. Nothing changes until you do, and you can finish every
          step without AI.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Suggestions to review" value={v.awaiting} note="review_queue.pending for PRJ-014" />
          <Kpi
            label="Closing cash, downside less baseline"
            value="USD −2,643,026"
            note="run.closing_cash, RUN-2292 less RUN-2291; recorded"
          />
          <Kpi label="Questions without an answer" value={v.abst} note="review_queue.abstained; INV-0419 has no currency" />
          <Kpi label="Paragraph references current" value={v.refs} note={v.refNote} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px", minWidth: "0", position: "relative" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <section
              onKeyDown={v.esc?.inv}
              style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
            >
              <h3 style={st.h15}>
                <button
                  type="button"
                  aria-expanded={v.exp?.inv}
                  aria-controls="r-inv"
                  onClick={v.tog?.inv}
                  style={{
                    width: "100%",
                    minHeight: "56px",
                    padding: "10px 14px",
                    border: "0",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    textAlign: "left",
                    display: "flex",
                    gap: "12px",
                    alignItems: "center",
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      flex: "1 1 auto",
                      minWidth: "0",
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "4px 16px",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <span style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                      <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Match invoice INV-0412 to vendor spend</span>
                      <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>
                        Model suggestion · DS-031 v3, line 212
                      </span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{v.stInv}</span>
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
                    style={{ flex: "none", transform: `rotate(${v.rot?.inv})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </h3>
              {v.opn?.inv ? (
                <div
                  id="r-inv"
                  role="region"
                  aria-label="Match invoice INV-0412 to vendor spend"
                  style={{ borderTop: "1px solid var(--ln)", padding: "16px 14px", display: "flex", flexDirection: "column", gap: "16px" }}
                >
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "16px" }}>
                    <div style={st.stack12min}>
                      <h4 style={st.h14}>What the source says</h4>
                      <div
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          background: "var(--bg)",
                          padding: "8px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          fontSize: "13px",
                          lineHeight: "1.5",
                        }}
                      >
                        <div
                          className={css.num}
                          style={{ display: "flex", gap: "10px", padding: "6px 8px", borderRadius: "6px", color: "var(--mu)" }}
                        >
                          <span style={{ flex: "none", width: "28px", textAlign: "right" }}>211</span>
                          <span style={st.anywhere}>INV-0411 (demo) · 28/11/2026 · USD 2,150.00</span>
                        </div>
                        <div
                          className={css.num}
                          style={{
                            display: "flex",
                            gap: "10px",
                            padding: "6px 8px",
                            borderRadius: "6px",
                            outline: "2px solid var(--prit)",
                            background: "var(--s3)",
                            color: "var(--tx)",
                          }}
                        >
                          <span style={{ flex: "none", width: "28px", textAlign: "right" }}>212</span>
                          <span style={st.anywhere}>
                            INV-0412 (demo) · 30/11/2026 · USD 18,400.00
                            <strong style={{ display: "block", fontSize: "12px", color: "var(--prit)" }}>Cited line</strong>
                          </span>
                        </div>
                        <div
                          className={css.num}
                          style={{ display: "flex", gap: "10px", padding: "6px 8px", borderRadius: "6px", color: "var(--mu)" }}
                        >
                          <span style={{ flex: "none", width: "28px", textAlign: "right" }}>213</span>
                          <span style={st.anywhere}>INV-0413 (demo) · 01/12/2026 · USD 960.00</span>
                        </div>
                      </div>
                      <p style={st.smallMuted}>
                        DS-031 v3, snapshot SNAP-0031-v3. Dates in this file are day first. R. Lindqvist&apos;s access is current.
                      </p>
                    </div>
                    <div style={st.stack12min}>
                      <h4 style={st.h14}>What the assistant proposes</h4>
                      <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "10px" }}>
                        {(v.fields ?? []).map((f: Values, i0: number) => (
                          <li
                            key={i0}
                            style={{
                              border: "1px solid var(--ln)",
                              borderRadius: "8px",
                              padding: "12px",
                              display: "flex",
                              flexDirection: "column",
                              gap: "10px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                justifyContent: "space-between",
                                gap: "8px 12px",
                                alignItems: "center",
                              }}
                            >
                              <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                                <span style={st.tinyNote}>
                                  {f?.label} · from “{f?.raw}”
                                </span>
                                <strong className={css.num} style={{ fontSize: "15px", overflowWrap: "anywhere" }}>
                                  {f?.val}
                                </strong>
                              </div>
                              {f?.pending ? (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                                  <button type="button" onClick={f?.accept} aria-label={f?.aA} style={st.button}>
                                    Accept
                                  </button>
                                  <button type="button" onClick={f?.reject} aria-label={f?.aR} style={st.button}>
                                    Reject
                                  </button>
                                </div>
                              ) : null}
                              {f?.done ? (
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                                  <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{f?.res}</span>
                                  {f?.canUndo ? (
                                    <button type="button" onClick={f?.undo} aria-label={f?.aC} style={st.button}>
                                      Change
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                            {f?.rejecting ? (
                              <div
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: "10px",
                                  border: "1px solid var(--control-border)",
                                  borderRadius: "8px",
                                  padding: "12px",
                                }}
                              >
                                <label style={st.fieldStack}>
                                  Reason for rejecting
                                  <input
                                    type="text"
                                    ref={v.focusRef}
                                    value={v.reason}
                                    onChange={v.setReason}
                                    aria-invalid={v.rejBad}
                                    aria-describedby={`e-${f?.k}`}
                                    style={st.input}
                                  />
                                </label>
                                <label style={st.fieldStack}>
                                  Your value (leave blank to decide later)
                                  <input type="text" value={v.own} onChange={v.setOwn} style={st.input} />
                                </label>
                                {v.rejErr ? (
                                  <p role="alert" id={`e-${f?.k}`} style={{ margin: "0", fontSize: "13px", color: "var(--bad)" }}>
                                    Enter a reason. It goes in the review log with this item.
                                  </p>
                                ) : null}
                                <div style={st.row}>
                                  <button type="button" onClick={f?.rejDo} style={st.buttonPrimary}>
                                    Record rejection
                                  </button>
                                  <button type="button" onClick={v.rejCancel} style={st.button}>
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-start" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        fontSize: "11px",
                        fontWeight: "700",
                        letterSpacing: ".04em",
                        padding: "2px 8px",
                        borderRadius: "99px",
                        background: "var(--pbrands)",
                        color: "var(--plinkh)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      ○ PROPOSED
                    </span>
                    <p style={st.tinyMutedText}>
                      Accepting all four fields lets you create a new input revision, ASM-0007 v5. It does not recalculate any run or change
                      DS-031.
                    </p>
                  </div>
                  {v.notV5 ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.mkV5} style={st.buttonPrimary}>
                        Create revision ASM-0007 v5
                      </button>
                    </div>
                  ) : null}
                  {v.v5Err ? (
                    <p role="alert" style={{ margin: "0", fontSize: "13px", color: "var(--bad)" }}>
                      {v.v5Err}
                    </p>
                  ) : null}
                  {v.v5 ? (
                    <div
                      role="status"
                      style={{
                        border: "1px solid var(--prit)",
                        borderRadius: "8px",
                        padding: "14px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                      }}
                    >
                      <h4 style={st.h14}>ASM-0007 v5 proposed</h4>
                      <p style={st.smallMuted}>
                        opex.vendor_spend for November 2026 is {v.v5val}. RUN-2291 and RUN-2292 still use v4. The committee paragraph cites
                        v4, so sentence 3 now needs review.
                      </p>
                      <div style={st.row}>
                        <button type="button" onClick={v.openPara} style={st.buttonPrimary}>
                          Open the paragraph
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
            <section
              onKeyDown={v.esc?.expl}
              style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
            >
              <h3 style={st.h15}>
                <button
                  type="button"
                  aria-expanded={v.exp?.expl}
                  aria-controls="r-expl"
                  onClick={v.tog?.expl}
                  style={{
                    width: "100%",
                    minHeight: "56px",
                    padding: "10px 14px",
                    border: "0",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    textAlign: "left",
                    display: "flex",
                    gap: "12px",
                    alignItems: "center",
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      flex: "1 1 auto",
                      minWidth: "0",
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "4px 16px",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <span style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                      <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Explain why the reserve is breached</span>
                      <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>
                        Calculated difference, with model text
                      </span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{v.stExpl}</span>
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
                    style={{ flex: "none", transform: `rotate(${v.rot?.expl})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </h3>
              {v.opn?.expl ? (
                <div
                  id="r-expl"
                  role="region"
                  aria-label="Explain why the reserve is breached"
                  style={{ borderTop: "1px solid var(--ln)", padding: "16px 14px", display: "flex", flexDirection: "column", gap: "16px" }}
                >
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>What changed between the two runs</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("28%")}>
                            Measure
                          </th>
                          <th scope="col" style={st.columnHead("24%")}>
                            RUN-2291 baseline
                          </th>
                          <th scope="col" style={st.columnHead("26%")}>
                            RUN-2292 downside
                          </th>
                          <th scope="col" style={st.columnHead("22%")}>
                            Difference
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <th scope="row" style={st.cellHead}>
                            Revenue growth, A-03
                          </th>
                          <td className={css.num} style={st.cellPlain}>
                            6% a month
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            2% a month
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            −4 points
                          </td>
                        </tr>
                        <tr>
                          <th scope="row" style={st.cellHead}>
                            Closing cash, Dec 2028 (USD)
                          </th>
                          <td className={css.num} style={st.cellPlain}>
                            1,196,313
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            −1,446,713
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            −2,643,026
                          </td>
                        </tr>
                        <tr>
                          <th scope="row" style={st.cellHead}>
                            First month below zero
                          </th>
                          <td className={css.num} style={st.cellPlain}>
                            None in 24 months
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            Aug 2028, −258,662
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            Now inside the plan
                          </td>
                        </tr>
                        <tr>
                          <th scope="row" style={st.cellHead}>
                            Full months of runway
                          </th>
                          <td className={css.num} style={st.cellPlain}>
                            24+
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            19
                          </td>
                          <td className={css.num} style={st.cellPlain}>
                            At least 5 fewer
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  ) : null}
                  {v.narrow ? (
                    <div style={st.stack8}>
                      <div style={st.strong14}>What changed between the two runs</div>
                      <ul style={st.plainList}>
                        <li style={st.item}>
                          <div style={st.strong}>Revenue growth, A-03</div>
                          <dl style={st.factListTight}>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>RUN-2291 baseline</dt>
                              <dd className={css.num} style={st.pairValue}>
                                6% a month
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>RUN-2292 downside</dt>
                              <dd className={css.num} style={st.pairValue}>
                                2% a month
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Difference</dt>
                              <dd className={css.num} style={st.pairValue}>
                                −4 points
                              </dd>
                            </div>
                          </dl>
                        </li>
                        <li style={st.item}>
                          <div style={st.strong}>Closing cash, Dec 2028 (USD)</div>
                          <dl style={st.factListTight}>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>RUN-2291 baseline</dt>
                              <dd className={css.num} style={st.pairValue}>
                                1,196,313
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>RUN-2292 downside</dt>
                              <dd className={css.num} style={st.pairValue}>
                                −1,446,713
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Difference</dt>
                              <dd className={css.num} style={st.pairValue}>
                                −2,643,026
                              </dd>
                            </div>
                          </dl>
                        </li>
                        <li style={st.item}>
                          <div style={st.strong}>First month below zero</div>
                          <dl style={st.factListTight}>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>RUN-2291 baseline</dt>
                              <dd className={css.num} style={st.pairValue}>
                                None in 24 months
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>RUN-2292 downside</dt>
                              <dd className={css.num} style={st.pairValue}>
                                Aug 2028, −258,662
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Difference</dt>
                              <dd className={css.num} style={st.pairValue}>
                                Now inside the plan
                              </dd>
                            </div>
                          </dl>
                        </li>
                        <li style={st.item}>
                          <div style={st.strong}>Full months of runway</div>
                          <dl style={st.factListTight}>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>RUN-2291 baseline</dt>
                              <dd className={css.num} style={st.pairValue}>
                                24+
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>RUN-2292 downside</dt>
                              <dd className={css.num} style={st.pairValue}>
                                19
                              </dd>
                            </div>
                            <div style={st.pairRow}>
                              <dt style={st.muted}>Difference</dt>
                              <dd className={css.num} style={st.pairValue}>
                                At least 5 fewer
                              </dd>
                            </div>
                          </dl>
                        </li>
                      </ul>
                    </div>
                  ) : null}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-start" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        fontSize: "11px",
                        fontWeight: "700",
                        letterSpacing: ".04em",
                        padding: "2px 8px",
                        borderRadius: "99px",
                        background: "var(--poks)",
                        color: "var(--pok)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      ■ RECORDED
                    </span>
                    <p style={st.tinyMutedText}>
                      Calculated by MDL-0007 v1.3 from the two recorded runs. The assistant did not produce these figures.
                    </p>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gap: "12px" }}>
                    <div
                      style={{
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <div style={st.row}>
                        <h4 style={st.h14}>Suggested explanation</h4>
                        <span
                          style={{
                            display: "inline-flex",
                            fontSize: "11px",
                            fontWeight: "700",
                            letterSpacing: ".04em",
                            padding: "2px 8px",
                            borderRadius: "99px",
                            background: "var(--pln)",
                            color: "var(--pmu)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Model text
                        </span>
                      </div>
                      <p style={st.text}>
                        “The reserve breach comes from revenue growth of 2% a month instead of 6%. No other input differs between the runs.”
                      </p>
                      <p style={st.tinyMutedText}>Cites: A-03 in RUN-2291 and RUN-2292. Written by assist-v1, prompt v3 (demo).</p>
                      {v.expl?.pending ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.expl?.accept} style={st.buttonPrimary}>
                            Accept explanation
                          </button>
                          <button type="button" onClick={v.expl?.reject} aria-label="Reject explanation" style={st.button}>
                            Reject
                          </button>
                        </div>
                      ) : null}
                      {v.expl?.done ? (
                        <div style={st.row}>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{v.expl?.res}</span>
                          <button type="button" onClick={v.expl?.undo} aria-label="Change explanation decision" style={st.button}>
                            Change
                          </button>
                        </div>
                      ) : null}
                      {v.expl?.rejecting ? (
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "10px",
                            border: "1px solid var(--control-border)",
                            borderRadius: "8px",
                            padding: "12px",
                          }}
                        >
                          <label style={st.fieldStack}>
                            Reason for rejecting
                            <input
                              type="text"
                              ref={v.focusRef}
                              value={v.reason}
                              onChange={v.setReason}
                              aria-invalid={v.rejBad}
                              aria-describedby="e-expl"
                              style={st.input}
                            />
                          </label>
                          {v.rejErr ? (
                            <p role="alert" id="e-expl" style={{ margin: "0", fontSize: "13px", color: "var(--bad)" }}>
                              Enter a reason. It goes in the review log with this item.
                            </p>
                          ) : null}
                          <div style={st.row}>
                            <button type="button" onClick={v.expl?.rejDo} style={st.buttonPrimary}>
                              Record rejection
                            </button>
                            <button type="button" onClick={v.rejCancel} style={st.button}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                    <div
                      style={{
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <div style={st.row}>
                        <h4 style={st.h14}>Why is growth lower?</h4>
                        <span
                          style={{
                            display: "inline-flex",
                            fontSize: "11px",
                            fontWeight: "700",
                            letterSpacing: ".04em",
                            padding: "2px 8px",
                            borderRadius: "99px",
                            background: "var(--pln)",
                            color: "var(--pmu)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          No answer given
                        </span>
                      </div>
                      <p style={st.text}>
                        The runs record that growth was set to 2%, not why. No source you can read explains it, so the assistant gives no
                        reason.
                      </p>
                      <p style={st.tinyMutedText}>Ask the scenario&apos;s author, or add a note to RUN-2292 yourself.</p>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>
            <section
              onKeyDown={v.esc?.scen}
              style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
            >
              <h3 style={st.h15}>
                <button
                  type="button"
                  aria-expanded={v.exp?.scen}
                  aria-controls="r-scen"
                  onClick={v.tog?.scen}
                  style={{
                    width: "100%",
                    minHeight: "56px",
                    padding: "10px 14px",
                    border: "0",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    textAlign: "left",
                    display: "flex",
                    gap: "12px",
                    alignItems: "center",
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      flex: "1 1 auto",
                      minWidth: "0",
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "4px 16px",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <span style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                      <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Try 3% growth a month</span>
                      <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>
                        Model suggestion · recalculated by the model engine
                      </span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{v.stScen}</span>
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
                    style={{ flex: "none", transform: `rotate(${v.rot?.scen})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </h3>
              {v.opn?.scen ? (
                <div
                  id="r-scen"
                  role="region"
                  aria-label="Try 3% growth a month"
                  style={{ borderTop: "1px solid var(--ln)", padding: "16px 14px", display: "flex", flexDirection: "column", gap: "16px" }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "flex-end" }}>
                    <label
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "4px",
                        fontSize: "13px",
                        fontWeight: "600",
                        flex: "0 1 220px",
                      }}
                    >
                      Revenue growth, % a month
                      <input
                        type="text"
                        inputMode="decimal"
                        value={v.g}
                        onChange={v.setG}
                        onKeyDown={v.gKey}
                        aria-invalid={v.gBad}
                        aria-describedby="g-hint"
                        style={st.input}
                      />
                    </label>
                    <button type="button" onClick={v.recalc} style={st.buttonPrimary}>
                      Recalculate
                    </button>
                  </div>
                  <p id="g-hint" style={st.tinyMuted}>
                    The assistant suggested 3. Enter 0 to 8, for example 4.49. All other inputs stay as in ASM-0007 v4.
                  </p>
                  {v.gErr ? (
                    <p role="alert" style={{ margin: "0", fontSize: "13px", color: "var(--bad)" }}>
                      {v.gErr}
                    </p>
                  ) : null}
                  <div
                    aria-live="polite"
                    role="status"
                    style={{ minHeight: "20px", fontSize: "13px", lineHeight: "1.5", color: "var(--tx)" }}
                  >
                    {v.scenText}
                  </div>
                  <div role="img" aria-label={v.chartAlt} style={st.stack6}>
                    <div
                      style={{
                        position: "relative",
                        height: "210px",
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
                        <line x1="0" x2="100" y1={v.zy} y2={v.zy} stroke="var(--mu)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                        <polyline points={v.pB} stroke="var(--tx)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                        <polyline
                          points={v.pD}
                          stroke="var(--wa)"
                          strokeWidth="2.5"
                          strokeDasharray="8 5"
                          vectorEffect="non-scaling-stroke"
                        />
                        <polyline
                          points={v.pS}
                          stroke="var(--prit)"
                          strokeWidth="3"
                          strokeDasharray="2 4"
                          vectorEffect="non-scaling-stroke"
                        />
                      </svg>
                      <span
                        style={{ position: "absolute", left: "8px", top: v.zt, fontSize: "12px", lineHeight: "16px", color: "var(--mu)" }}
                      >
                        Zero cash
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--mu)" }}>
                      <span>Jan 2027</span>
                      <span>Month-end cash, USD</span>
                      <span>Dec 2028</span>
                    </div>
                  </div>
                  <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                    <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                      <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                        <line x1="0" x2="34" y1="3" y2="3" stroke="var(--tx)" strokeWidth="3" strokeDasharray="0" />
                      </svg>
                      <span className={css.num}>
                        Baseline 6%: <strong>1,196,313</strong>
                      </span>
                    </li>
                    <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                      <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                        <line x1="0" x2="34" y1="3" y2="3" stroke="var(--wa)" strokeWidth="3" strokeDasharray="8 5" />
                      </svg>
                      <span className={css.num}>
                        Downside 2%: <strong>−1,446,713</strong>
                      </span>
                    </li>
                    <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                      <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                        <line x1="0" x2="34" y1="3" y2="3" stroke="var(--prit)" strokeWidth="3" strokeDasharray="2 4" />
                      </svg>
                      <span className={css.num}>
                        Scenario {v.gRun}%: <strong>{v.sClose}</strong>
                      </span>
                    </li>
                  </ul>
                  <div style={st.row}>
                    <button type="button" onClick={v.monTog} aria-expanded={v.monExp} style={st.button}>
                      {v.monLabel}
                    </button>
                  </div>
                  {v.mon ? (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-label="Month-end cash by month"
                      style={{
                        overflowX: "auto",
                        maxHeight: "300px",
                        overflowY: "auto",
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                      }}
                    >
                      <table
                        className={`${css.num} ${css.table}`}
                        style={{ width: "100%", borderCollapse: "separate", borderSpacing: "0", fontSize: "13px" }}
                      >
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                textAlign: "left",
                                padding: "8px 10px",
                                fontSize: "12px",
                                color: "var(--mu)",
                                background: "var(--s2)",
                              }}
                            >
                              Month end
                            </th>
                            <th
                              scope="col"
                              style={{
                                textAlign: "right",
                                padding: "8px 10px",
                                fontSize: "12px",
                                color: "var(--mu)",
                                background: "var(--s2)",
                              }}
                            >
                              Baseline
                            </th>
                            <th
                              scope="col"
                              style={{
                                textAlign: "right",
                                padding: "8px 10px",
                                fontSize: "12px",
                                color: "var(--mu)",
                                background: "var(--s2)",
                              }}
                            >
                              Downside
                            </th>
                            <th
                              scope="col"
                              style={{
                                textAlign: "right",
                                padding: "8px 10px",
                                fontSize: "12px",
                                color: "var(--mu)",
                                background: "var(--s2)",
                              }}
                            >
                              Scenario
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.months ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  fontWeight: "500",
                                  padding: "6px 10px",
                                  whiteSpace: "nowrap",
                                  borderTop: "1px solid var(--ln)",
                                }}
                              >
                                {r?.m}
                              </th>
                              <td style={{ textAlign: "right", padding: "6px 10px", borderTop: "1px solid var(--ln)" }}>{r?.b}</td>
                              <td style={{ textAlign: "right", padding: "6px 10px", borderTop: "1px solid var(--ln)" }}>{r?.d}</td>
                              <td style={{ textAlign: "right", padding: "6px 10px", borderTop: "1px solid var(--ln)" }}>{r?.s}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-start" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        fontSize: "11px",
                        fontWeight: "700",
                        letterSpacing: ".04em",
                        padding: "2px 8px",
                        borderRadius: "99px",
                        background: "var(--pwas)",
                        color: "var(--pwa)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      ◇ SIMULATED
                    </span>
                    <p style={st.tinyMutedText}>
                      Calculated on this page with the MDL-0007 v1.3 cash formula. It is not a recorded run and cannot be cited in the
                      paragraph.
                    </p>
                  </div>
                  {v.scen?.pending ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.scen?.accept} style={st.buttonPrimary}>
                        Keep as a simulation
                      </button>
                      <button type="button" onClick={v.scen?.reject} aria-label="Reject scenario" style={st.button}>
                        Reject
                      </button>
                    </div>
                  ) : null}
                  {v.scen?.done ? (
                    <div style={st.row}>
                      <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{v.scen?.res}</span>
                      <button type="button" onClick={v.scen?.undo} aria-label="Change scenario decision" style={st.button}>
                        Change
                      </button>
                    </div>
                  ) : null}
                  {v.scen?.rejecting ? (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                        border: "1px solid var(--control-border)",
                        borderRadius: "8px",
                        padding: "12px",
                      }}
                    >
                      <label style={st.fieldStack}>
                        Reason for rejecting
                        <input
                          type="text"
                          ref={v.focusRef}
                          value={v.reason}
                          onChange={v.setReason}
                          aria-invalid={v.rejBad}
                          aria-describedby="e-scen"
                          style={st.input}
                        />
                      </label>
                      {v.rejErr ? (
                        <p role="alert" id="e-scen" style={{ margin: "0", fontSize: "13px", color: "var(--bad)" }}>
                          Enter a reason. It goes in the review log with this item.
                        </p>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" onClick={v.scen?.rejDo} style={st.buttonPrimary}>
                          Record rejection
                        </button>
                        <button type="button" onClick={v.rejCancel} style={st.button}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
            <section
              onKeyDown={v.esc?.para}
              style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
            >
              <h3 style={st.h15}>
                <button
                  type="button"
                  aria-expanded={v.exp?.para}
                  aria-controls="r-para"
                  onClick={v.tog?.para}
                  style={{
                    width: "100%",
                    minHeight: "56px",
                    padding: "10px 14px",
                    border: "0",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    textAlign: "left",
                    display: "flex",
                    gap: "12px",
                    alignItems: "center",
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      flex: "1 1 auto",
                      minWidth: "0",
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "4px 16px",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <span style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                      <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Committee paragraph on runway</span>
                      <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>Model draft · 3 sentences</span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{v.stPara}</span>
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
                    style={{ flex: "none", transform: `rotate(${v.rot?.para})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </h3>
              {v.opn?.para ? (
                <div
                  id="r-para"
                  role="region"
                  aria-label="Committee paragraph on runway"
                  style={{ borderTop: "1px solid var(--ln)", padding: "16px 14px", display: "flex", flexDirection: "column", gap: "16px" }}
                >
                  <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                    Each sentence sits beside the recorded fact it relies on. The draft can be saved only when every reference is current.
                  </p>
                  <ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "10px" }}>
                    {(v.sents ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          border: `1px solid ${x?.line}`,
                          borderRadius: "8px",
                          padding: "12px",
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                          gap: "12px 20px",
                        }}
                      >
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          <span style={st.tinyNote}>Sentence {x?.n}</span>
                          <span style={{ fontSize: "15px", lineHeight: "1.5" }}>{x?.t}</span>
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px", lineHeight: "1.5" }}>
                          <span style={st.tinyNote}>Evidence</span>
                          <span className={css.num} style={st.anywhere}>
                            {x?.e}
                          </span>
                          <strong style={{ color: x?.col }}>{x?.st}</strong>
                          {x?.stale ? (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                              <button type="button" onClick={v.rewrite} style={st.buttonPrimary}>
                                Rewrite with v5
                              </button>
                              <button type="button" onClick={v.remove} style={st.button}>
                                Remove sentence
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ol>
                  {v.saveErr ? (
                    <p role="alert" style={{ margin: "0", fontSize: "14px", color: "var(--bad)" }}>
                      Not saved. Sentence 3 cites ASM-0007 v4, but v5 has replaced it. Rewrite or remove the sentence, then save again.
                    </p>
                  ) : null}
                  {v.saved ? (
                    <p role="status" style={{ margin: "0", fontSize: "14px" }}>
                      Draft saved in this demo with {v.nRef}. It is not released. M. Haddad would review it next.
                    </p>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" onClick={v.save} style={st.buttonPrimary}>
                      Save draft
                    </button>
                    <button type="button" aria-disabled="true" aria-describedby="rel" style={st.buttonHeld}>
                      ⊘ Release to committee
                    </button>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-start" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        fontSize: "11px",
                        fontWeight: "700",
                        letterSpacing: ".04em",
                        padding: "2px 8px",
                        borderRadius: "99px",
                        background: "var(--pbads)",
                        color: "var(--pbad)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      ⊘ HELD
                    </span>
                    <p id="rel" style={{ margin: "0", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)", flex: "1 1 200px" }}>
                      Release needs a second reviewer, M. Haddad, in the report flow at /reports/documents. It cannot be done here.
                    </p>
                  </div>
                </div>
              ) : null}
            </section>
            <section
              onKeyDown={v.esc?.ref}
              style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
            >
              <h3 style={st.h15}>
                <button
                  type="button"
                  aria-expanded={v.exp?.ref}
                  aria-controls="r-ref"
                  onClick={v.tog?.ref}
                  style={{
                    width: "100%",
                    minHeight: "56px",
                    padding: "10px 14px",
                    border: "0",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    textAlign: "left",
                    display: "flex",
                    gap: "12px",
                    alignItems: "center",
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      flex: "1 1 auto",
                      minWidth: "0",
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "4px 16px",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <span style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                      <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Read the currency for invoice INV-0419</span>
                      <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>The assistant could not answer</span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{v.st419}</span>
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
                    style={{ flex: "none", transform: `rotate(${v.rot?.ref})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </h3>
              {v.opn?.ref ? (
                <div
                  id="r-ref"
                  role="region"
                  aria-label="Read the currency for invoice INV-0419"
                  style={{ borderTop: "1px solid var(--ln)", padding: "16px 14px", display: "flex", flexDirection: "column", gap: "16px" }}
                >
                  <div
                    style={{
                      border: "1px solid var(--ln)",
                      borderRadius: "8px",
                      background: "var(--bg)",
                      padding: "8px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      lineHeight: "1.5",
                    }}
                  >
                    <div
                      className={css.num}
                      style={{ display: "flex", gap: "10px", padding: "6px 8px", borderRadius: "6px", color: "var(--mu)" }}
                    >
                      <span style={{ flex: "none", width: "28px", textAlign: "right" }}>218</span>
                      <span style={st.anywhere}>INV-0418 (demo) · 03/12/2026 · USD 610.00</span>
                    </div>
                    <div
                      className={css.num}
                      style={{
                        display: "flex",
                        gap: "10px",
                        padding: "6px 8px",
                        borderRadius: "6px",
                        outline: "2px solid var(--prit)",
                        background: "var(--s3)",
                        color: "var(--tx)",
                      }}
                    >
                      <span style={{ flex: "none", width: "28px", textAlign: "right" }}>219</span>
                      <span style={st.anywhere}>
                        INV-0419 (demo) · 04/12/2026 · 7,250.00
                        <strong style={{ display: "block", fontSize: "12px", color: "var(--prit)" }}>Cited line</strong>
                      </span>
                    </div>
                  </div>
                  <p style={st.text}>
                    No value proposed. Line 219 gives an amount but no currency, and the assistant does not guess from neighbouring lines.
                  </p>
                  {v.m419no ? (
                    <>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "flex-end" }}>
                        <label
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "4px",
                            fontSize: "13px",
                            fontWeight: "600",
                            flex: "0 1 260px",
                          }}
                        >
                          Currency on the original invoice
                          <select value={v.cur} onChange={v.setCur} style={st.input}>
                            <option value="">Choose a currency</option>
                            <option value="USD">USD</option>
                            <option value="CAD">CAD</option>
                            <option value="EUR">EUR</option>
                          </select>
                        </label>
                        <button type="button" onClick={v.use419} style={st.buttonPrimary}>
                          Enter it myself
                        </button>
                      </div>
                      {v.curErr ? (
                        <p role="alert" style={{ margin: "0", fontSize: "13px", color: "var(--bad)" }}>
                          Choose the currency shown on the original invoice.
                        </p>
                      ) : null}
                    </>
                  ) : null}
                  {v.m419 ? (
                    <div role="status">
                      <div style={st.row}>
                        <span className={css.num} style={st.strong14}>
                          {v.m419} 7,250.00, entered by R. Lindqvist. No AI used.
                        </span>
                        <button type="button" onClick={v.undo419} aria-label="Change currency for INV-0419" style={st.button}>
                          Change
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Review log</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.logNone ? (
              <p style={st.smallMuted}>
                No decisions yet. Each decision is listed here with its evidence, the model version and the prompt version.
              </p>
            ) : null}
            <ul style={st.bulletList}>
              {(v.log ?? []).map((l: Values, i0: number) => (
                <li key={i0}>{l?.t}</li>
              ))}
            </ul>
            <p style={st.tinyMutedText}>
              Demo versions: assist-v1, prompt v3. Source text is referenced by line, never copied into the log.
            </p>
          </section>
          <div
            role="status"
            aria-live="polite"
            style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clipPath: "inset(50%)" }}
          >
            {v.say}
          </div>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Revision ASM-0007 v5 proposed</h3>
          </div>
          <p style={st.lead}>
            It records opex.vendor_spend for November 2026 from DS-031 v3, line 212. RUN-2291 and RUN-2292 still use v4. The committee
            paragraph now needs review. This is a fixture; a mockup cannot prove that a revision was saved.
          </p>
          <div>
            <button type="button" onClick={v.toPara} style={st.buttonPrimaryBase}>
              Review the paragraph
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
            <h3 style={st.h18}>No suggestions for this model</h3>
          </div>
          <p style={st.lead}>review_queue has no items for MDL-0007 v1.3. Continue building inputs manually.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Continue manually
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
            <h3 style={st.h18}>Preparing suggestion</h3>
          </div>
          <p style={st.lead}>
            Retrieving permitted evidence spans from SNAP-0031-v3. Fields stay editable; you can enter the value yourself.
          </p>
          <div aria-hidden="true" style={st.skeleton92} />
          <div aria-hidden="true" style={st.skeleton76} />
          <div aria-hidden="true" style={st.skeleton84} />
          <div aria-hidden="true" style={st.skeleton60} />
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Enter manually
            </button>
          </div>
        </div>
      ) : null}
      {v.is?.denied ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>Context expired or access revoked</h3>
          </div>
          <p style={st.lead}>
            The permitted context for DS-031 v3 expired or access was revoked for PRJ-014; no suggestion can cite it. The refusal names the
            missing permission or expiry, not the content.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Request access from A. Okafor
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
            <h3 style={st.h18}>The draft cites a replaced input set</h3>
          </div>
          <p style={st.lead}>
            ASM-0007 v5 was proposed after the paragraph was drafted. Sentence 3 still cites v4, so the draft cannot be saved or exported.
          </p>
          <div>
            <button type="button" onClick={v.toPara} style={st.buttonPrimaryBase}>
              Review sentence 3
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
            <h3 style={st.h18}>Suggestion timed out</h3>
          </div>
          <p style={st.lead}>
            Partial inference returned 2 of 4 fields for INV-0412; the incomplete fields are not offered. Your entered values are kept.
          </p>
          <div>
            <button type="button" onClick={v.toInv} style={st.buttonPrimaryBase}>
              Complete without AI
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1575() {
  return <IssueScreen issue={1575} screen={Screen} context={Context} view={View} />;
}
