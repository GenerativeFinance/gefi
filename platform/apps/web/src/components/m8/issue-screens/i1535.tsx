"use client";
// #1535 Unambiguous decimal input for runway assumptions
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1535.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context() {
  return (
    <>
      <span style={st.tinyNote}>Public site · no sign-in</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/explore/models/cash-flow-runway#try</div>
        <h2 style={st.title}>Try the cash runway model</h2>
        <p style={st.intro}>
          Each entry is read as you type. If a number could mean two things, GeFi asks you to correct it instead of guessing.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Growth as typed" value={v.kTyped} note={v.kRead} />
          <Kpi label="Stored fraction" value={v.kFrac} note="assumptions.monthly_growth" />
          <Kpi label="Entries to correct" value={v.kBad} note="of 6 inputs" />
          <Kpi label="Result shown" value={v.kRes} note={v.kResSub} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 330px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Your inputs</h3>
              </div>
              <p style={st.smallMuted}>Use a period for decimals. Commas may group US dollar amounts in threes; rates take no commas.</p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                  gap: "14px",
                  alignItems: "start",
                }}
              >
                {(v.fields ?? []).map((f: Values, i0: number) => (
                  <div key={i0} style={st.stack6min}>
                    <label style={st.fieldStack}>
                      {f?.label}
                      <input
                        type="text"
                        inputMode="decimal"
                        id={f?.id}
                        value={f?.v}
                        onChange={f?.on}
                        onKeyDown={f?.key}
                        aria-invalid={f?.bad}
                        aria-describedby={f?.did}
                        style={{
                          minHeight: "44px",
                          boxSizing: "border-box",
                          width: "100%",
                          border: "1px solid var(--mu2)",
                          borderRadius: "8px",
                          padding: "0 12px",
                          background: "var(--bg)",
                          color: "var(--tx)",
                          font: "inherit",
                          fontSize: "14px",
                          borderColor: f?.bd,
                        }}
                      />
                    </label>
                    <p id={f?.did} className={css.num} style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: f?.col }}>
                      {f?.msg}
                    </p>
                    {f?.fix ? (
                      <div style={st.row}>
                        <button type="button" onClick={f?.fixGo} style={st.button}>
                          {f?.fixT}
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
              {v.err ? (
                <p role="alert" style={st.fieldError}>
                  {v.err}
                </p>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.calc} style={st.buttonPrimary}>
                  Calculate
                </button>
                <button type="button" onClick={v.reset} style={st.button}>
                  Reset example
                </button>
              </div>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Result</h3>
              </div>
              {v.hist ? (
                <p role="status" style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: "var(--wa)" }}>
                  Historical: calculated from earlier inputs ({v.ranG} growth a month). Calculate again to update it.
                </p>
              ) : null}
              <p tabIndex={-1} id="res1535" role="status" style={{ margin: "0", fontSize: "15px", lineHeight: "1.5" }}>
                {v.resText}
              </p>
              <div role="img" aria-label={v.chartAlt} style={st.stack6}>
                <div
                  style={{
                    position: "relative",
                    height: "200px",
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
                    <polyline points={v.pR} stroke="var(--prit)" strokeWidth="2.5" strokeDasharray="0" vectorEffect="non-scaling-stroke" />
                  </svg>
                  <span style={{ position: "absolute", left: "8px", top: v.zt, fontSize: "12px", lineHeight: "16px", color: "var(--mu)" }}>
                    Zero cash
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                  <span>Jan 2027</span>
                  <span>Month-end cash, USD</span>
                  <span>Dec 2028</span>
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
                    background: "var(--was)",
                    color: "var(--wa)",
                    whiteSpace: "nowrap",
                  }}
                >
                  ◇ SIMULATED
                </span>
                <p style={st.tinyMutedText}>Calculated in your browser with the public runway formula. Nothing is stored or sent.</p>
              </div>
              <div style={st.row}>
                <button type="button" onClick={v.dl} style={st.button}>
                  Preview the download
                </button>
              </div>
              {v.dlErr ? (
                <p role="alert" style={st.fieldError}>
                  {v.dlErr}
                </p>
              ) : null}
              {v.dlOn ? (
                <pre
                  tabIndex={0}
                  aria-label="Download preview"
                  className={css.num}
                  style={{
                    margin: "0",
                    padding: "12px",
                    border: "1px solid var(--ln)",
                    borderRadius: "8px",
                    background: "var(--bg)",
                    fontSize: "12px",
                    lineHeight: "1.6",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                  }}
                >
                  {v.dlText}
                </pre>
              ) : null}
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Try an entry that is easy to misread</h3>
            </div>
            <p style={st.smallMuted}>
              Each button types the entry into its field, so you can see how it is read. Before this fix, commas were removed first, so 2,5
              became 25%.
            </p>
            <ul style={st.plainList}>
              {(v.tries ?? []).map((t: Values, i0: number) => (
                <li key={i0} style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={t?.go}
                    aria-label={t?.aria}
                    style={{
                      minHeight: "44px",
                      minWidth: "120px",
                      padding: "0 14px",
                      borderRadius: "8px",
                      border: "1px solid var(--control-border)",
                      background: "transparent",
                      color: "var(--tx)",
                      font: "inherit",
                      fontSize: "14px",
                      fontWeight: "600",
                      cursor: "pointer",
                    }}
                  >
                    {t?.v}
                  </button>
                  <span style={{ flex: "1 1 220px", minWidth: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                    <strong style={{ color: "var(--tx)" }}>{t?.f}.</strong> {t?.r}
                  </span>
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
            <h3 style={st.h18}>Recalculated at 2.5% a month</h3>
          </div>
          <p style={st.lead}>
            The explanation and the download both state 2.5%, stored as 0.025, with opening cash of USD 5,400,000. This is a browser
            calculation; nothing is stored.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Download current draft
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
            <h3 style={st.h18}>Enter your assumptions</h3>
          </div>
          <p style={st.lead}>
            All six fields are required: opening cash, first-month revenue, monthly growth, gross margin, first-month operating expenses and
            opex growth. Example formats: 5,400,000 and 2.5.
          </p>
        </div>
      ) : null}
      {v.is?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Calculating</h3>
          </div>
          <p style={st.lead}>Running the demo runway for 24 months from validated inputs. Inputs stay as typed.</p>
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
            <h3 style={st.h18}>Builder needs sign-in</h3>
          </div>
          <p style={st.lead}>
            On /models/builder saving to MDL-0007 requires an analyst grant in PRJ-014; the public try-it page needs none and stores
            nothing.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Use the public calculator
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
            <h3 style={st.h18}>This result is from earlier inputs</h3>
          </div>
          <p style={st.lead}>
            Growth has changed since the 3% result was calculated. The result stays visible, labelled historical, and cannot be downloaded
            as the current draft.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to the inputs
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
            <h3 style={st.h18}>Growth: 2,5 was not read</h3>
          </div>
          <p style={st.lead}>It could mean 2.5 or 25. Use a period for decimals. Your other five entries are kept.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Correct the entry
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1535() {
  return <IssueScreen issue={1535} screen={Screen} context={Context} view={View} light />;
}
