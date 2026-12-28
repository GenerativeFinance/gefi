"use client";
// #1534 Reproducible findings with corrections
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1534.mjs";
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
        <div style={st.tinyNote}>/publications (proposed index, with /resources)</div>
        <h2 style={st.title}>Resources and publications</h2>
        <p style={st.intro}>Ask a question, then see what answers it, which version it covers and whether it still stands.</p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.csL} value={<>PUB-0012 rev {v.cuR}</>} note="publication.revision; demo fixture" />
          <Kpi label="Claim" value="Sep 2028" note="first month-end below zero, 3% growth" />
          <Kpi label="Status" value={v.kS} note={v.kSs} />
          <Kpi label="Data up to" value="30 Nov 2026" note="publication.data_cutoff; demo" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Search resources and publications</h3>
            </div>
            <label style={st.fieldLabel}>
              Your question
              <input
                type="text"
                id="q1534"
                value={v.q}
                onChange={v.setQ}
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
                }}
              />
            </label>
            <div role="group" aria-label="Try a phrase" style={st.wrap8}>
              {(v.eg ?? []).map((o: Values, i0: number) => (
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
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Model version
                <select
                  value={v.mv}
                  onChange={v.setMv}
                  id="mv1534"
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
                  }}
                >
                  <option value="all">Any version</option>
                  <option value="1.3">MDL-0007 v1.3</option>
                  <option value="1.2">MDL-0007 v1.2</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Availability
                <select
                  value={v.av}
                  onChange={v.setAv}
                  id="av1534"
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
                  }}
                >
                  <option value="all">Any</option>
                  <option value="run">Runs in this browser</option>
                  <option value="read">Read only</option>
                </select>
              </label>
            </div>
            <p role="status" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", fontWeight: "600" }}>
              {v.cnt}
            </p>
            <ul style={st.plainList}>
              {(v.hits ?? []).map((h: Values, i0: number) => (
                <li
                  key={i0}
                  style={{
                    border: "1px solid var(--ln)",
                    borderRadius: "8px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                  }}
                >
                  <strong style={{ fontSize: "15px" }}>{h?.t}</strong>
                  <span style={{ fontSize: "13px", color: "var(--mu)" }}>{h?.k}</span>
                  <span style={{ fontSize: "14px", lineHeight: "1.5" }}>{h?.d}</span>
                  {h?.go ? (
                    <div style={st.row}>
                      <button type="button" onClick={h?.go} style={st.button}>
                        {h?.b}
                      </button>
                    </div>
                  ) : null}
                  {h?.url ? (
                    <div style={st.row}>
                      <a
                        href={h?.url}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          minHeight: "44px",
                          padding: "0 16px",
                          borderRadius: "8px",
                          fontSize: "14px",
                          fontWeight: "600",
                          textDecoration: "none",
                          border: "1px solid var(--control-border)",
                          color: "var(--tx)",
                        }}
                      >
                        {h?.b}
                      </a>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            {v.clr ? (
              <div style={st.row}>
                <button type="button" onClick={v.clear} style={st.button}>
                  Clear filters
                </button>
              </div>
            ) : null}
            {v.wd ? (
              <div style={st.box}>
                <h4 style={st.h14}>Withdrawn, not recommended</h4>
                <ul style={st.plainList}>
                  {(v.wds ?? []).map((w: Values, i0: number) => (
                    <li key={i0} style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "14px", lineHeight: "1.5" }}>
                      <span>{w?.t}</span>
                      <div style={st.row}>
                        <button type="button" onClick={w?.go} style={st.button}>
                          {w?.b}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                {v.wd12 ? <p style={st.text}>No current study exists for v1.2.</p> : null}
              </div>
            ) : null}
            <p style={st.tinyMutedText}>
              On main today, this search matches exact words only and would find none of these. Synonyms and filters are proposed.
            </p>
          </section>
          {v.notice ? (
            <div
              id="nt1534"
              tabIndex={-1}
              role="status"
              style={{
                border: "2px solid var(--wa)",
                borderRadius: "10px",
                padding: "14px",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <strong style={{ fontSize: "15px" }}>{v.nT}</strong>
              <span style={{ fontSize: "14px", lineHeight: "1.5" }}>{v.nP}</span>
              {v.nCur ? (
                <div style={st.row}>
                  <button type="button" onClick={v.cur} style={st.buttonPrimary}>
                    Go to current revision
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          {v.study ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>When did cash first turn negative?</h3>
              </div>
              <p id="st1534" tabIndex={-1} style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                PUB-0012, revision {v.rv} · {v.rvD}
              </p>
              <p style={{ margin: "0", fontSize: "16px", lineHeight: "1.6" }}>
                With revenue growing 3% a month, month-end cash is first below zero in September 2028, at USD −179,205. That leaves 20 full
                months.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.claim} style={st.button}>
                  See the claim in its table
                </button>
              </div>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Table T2, month-end cash, USD</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("14%")}>
                        Row
                      </th>
                      <th scope="col" style={st.columnHead("28%")}>
                        Month
                      </th>
                      <th scope="col" style={st.columnHead("29%")}>
                        Net cash flow
                      </th>
                      <th scope="col" style={st.columnHead("29%")}>
                        Close
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.t2 ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>Table T2, month-end cash, USD</div>
                  <ul style={st.plainList}>
                    {(v.t2 ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Month</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Net cash flow</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Close</dt>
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
              <p id="t21534" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                {v.clT}
              </p>
              <p style={st.text}>{v.rvP}</p>
              <div role="group" aria-label="About this study" style={st.wrap8}>
                {(v.tabs ?? []).map((o: Values, i0: number) => (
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
              <dl style={st.factList}>
                {(v.ab ?? []).map((d: Values, i0: number) => (
                  <div key={i0} style={st.factRow}>
                    <dt style={st.factLabel}>{d?.k}</dt>
                    <dd className={css.num} style={st.factValue}>
                      {d?.v}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
          {v.wNote ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>PUB-0009 was withdrawn</h3>
              </div>
              <p id="wn1534" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                “Runway at 1% a month” was withdrawn on 12 Dec 2026 (demo). Its conclusion covered a longer period than its table. The old
                text stays readable but is not recommended.
              </p>
              <dl style={st.factList}>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Applies to</dt>
                  <dd className={css.num} style={st.factValue}>
                    MDL-0007 v1.2 (invented for this demo)
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Separate from</dt>
                  <dd className={css.num} style={st.factValue}>
                    The status of the model version itself
                  </dd>
                </div>
                <div style={st.factRow}>
                  <dt style={st.factLabel}>Use instead</dt>
                  <dd className={css.num} style={st.factValue}>
                    No current study exists for v1.2
                  </dd>
                </div>
              </dl>
            </section>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Check it yourself</h3>
            </div>
            <p style={st.smallMuted}>
              Six public inputs are enough. Opening cash 5,400,000; revenue 180,000; margin 72%; expenses 400,000 growing 1% a month.
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Revenue growth, % a month
                <input
                  type="text"
                  inputMode="decimal"
                  id="gr1534"
                  value={v.gr}
                  onChange={v.setGr}
                  aria-invalid={v.inv?.grE}
                  aria-describedby="e-gr1534"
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
                  }}
                />
              </label>
            </div>
            {v.grE ? (
              <p role="alert" id="e-gr1534" style={st.fieldError}>
                {v.grE}
              </p>
            ) : null}
            <div style={st.row}>
              <button type="button" onClick={v.rec} style={st.buttonPrimary}>
                Recalculate
              </button>
            </div>
            {v.recM ? (
              <p id="rec1534" tabIndex={-1} role="status" style={st.callout}>
                {v.recM}
              </p>
            ) : null}
            {v.disc ? (
              <div style={st.row}>
                <button type="button" onClick={v.dis} style={st.button}>
                  Note a discrepancy
                </button>
              </div>
            ) : null}
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>What you need, and whether you can have it</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("30%")}>
                      Material
                    </th>
                    <th scope="col" style={st.columnHead("34%")}>
                      Access
                    </th>
                    <th scope="col" style={st.columnHead("36%")}>
                      Effect on the claim
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row" style={st.cellHead}>
                      Six inputs and formula
                    </th>
                    <td className={css.num} style={st.cellPlain}>
                      Public
                    </td>
                    <td className={css.num} style={st.cellPlain}>
                      Main claim can be rebuilt
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" style={st.cellHead}>
                      Table T2
                    </th>
                    <td className={css.num} style={st.cellPlain}>
                      Public
                    </td>
                    <td className={css.num} style={st.cellPlain}>
                      Row-by-row check
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" style={st.cellHead}>
                      Reviewer notes
                    </th>
                    <td className={css.num} style={st.cellPlain}>
                      Restricted: named reviewers
                    </td>
                    <td className={css.num} style={st.cellPlain}>
                      None
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" style={st.cellHead}>
                      Comparison series (fictional)
                    </th>
                    <td className={css.num} style={st.cellPlain}>
                      Unavailable: licence does not allow sharing
                    </td>
                    <td className={css.num} style={st.cellPlain}>
                      The “faster than peers” claim is on hold
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : null}
            {v.narrow ? (
              <div style={st.stack8}>
                <div style={st.strong14}>What you need, and whether you can have it</div>
                <ul style={st.plainList}>
                  <li style={st.item}>
                    <div style={st.strong}>Six inputs and formula</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Access</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Public
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Effect on the claim</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Main claim can be rebuilt
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Table T2</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Access</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Public
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Effect on the claim</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Row-by-row check
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Reviewer notes</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Access</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Restricted: named reviewers
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Effect on the claim</dt>
                        <dd className={css.num} style={st.pairValue}>
                          None
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Comparison series (fictional)</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Access</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Unavailable: licence does not allow sharing
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Effect on the claim</dt>
                        <dd className={css.num} style={st.pairValue}>
                          The “faster than peers” claim is on hold
                        </dd>
                      </div>
                    </dl>
                  </li>
                </ul>
              </div>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Old links</h3>
            </div>
            <p style={st.smallMuted}>A saved link opens the edition it was saved from, with its current status on top.</p>
            <div style={st.row}>
              <button type="button" onClick={v.old} style={st.button}>
                Open a link saved on 5 Dec
              </button>
              <button type="button" onClick={v.bad} style={st.button}>
                Open a link to revision 9
              </button>
              <button type="button" onClick={v.cur} style={st.button}>
                {v.csB}
              </button>
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Staging: correct or withdraw</h3>
            </div>
            <p style={st.smallMuted}>A rehearsal in this tab. Nothing public changes.</p>
            <label style={st.fieldLabel}>
              Action
              <select
                value={v.sa}
                onChange={v.setSa}
                id="sa1534"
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
                }}
              >
                <option value="c">Correct a figure in revision 3</option>
                <option value="w">Withdraw the study</option>
              </select>
            </label>
            <label style={st.fieldLabel}>
              Reason
              <input
                type="text"
                id="sr1534"
                value={v.sr}
                onChange={v.setSr}
                aria-invalid={v.inv?.srE}
                aria-describedby="e-sr1534"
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
                }}
              />
            </label>
            {v.srE ? (
              <p role="alert" id="e-sr1534" style={st.fieldError}>
                {v.srE}
              </p>
            ) : null}
            <div style={st.row}>
              <button type="button" onClick={v.apply} style={st.button}>
                Apply in staging
              </button>
            </div>
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>Six linked places</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("34%")}>
                      Place
                    </th>
                    <th scope="col" style={st.columnHead("36%")}>
                      Shows now
                    </th>
                    <th scope="col" style={st.columnHead("30%")}>
                      Old version
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.links ?? []).map((r: Values, i0: number) => (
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
                <div style={st.strong14}>Six linked places</div>
                <ul style={st.plainList}>
                  {(v.links ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.a}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Shows now</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.b}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Old version</dt>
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
            <p id="lk1534" tabIndex={-1} role="status" style={{ margin: "0", fontSize: "14px", fontWeight: "600" }}>
              {v.lkT}
            </p>
            <div style={st.row}>
              <button type="button" aria-disabled="true" aria-describedby="pub1534" style={st.buttonHeld}>
                ⊘ Release a correction
              </button>
            </div>
            <p id="pub1534" style={st.tinyMuted}>
              Unavailable. #1250 has not released editorial work.
            </p>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Candidate for the first real finding</h3>
            </div>
            <p style={st.text}>
              Credit model calibration, GF-M06: the registered outcome is inconclusive, not passed or failed. It uses synthetic loans only.
            </p>
            <dl style={st.factList}>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Study result</dt>
                <dd className={css.num} style={st.factValue}>
                  Defaults ran 4.0 points above the predicted rate in the 8–12% band (95% interval +2.4 to +5.8)
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Tolerance</dt>
                <dd className={css.num} style={st.factValue}>
                  ±3 points; the interval crosses it, so the test cannot decide
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Sample</dt>
                <dd className={css.num} style={st.factValue}>
                  1,626 loans in the later period, 225 defaults
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Model evidence</dt>
                <dd className={css.num} style={st.factValue}>
                  No admitted evidence; owner unassigned
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Still needed</dt>
                <dd className={css.num} style={st.factValue}>
                  #1250’s release, the owner’s choice of finding, and a named reviewer with a conflict statement
                </dd>
              </div>
            </dl>
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" aria-pressed={v.exP} onClick={v.exF} style={st.choice}>
                Reviewer view of exclusions: {v.exT}
              </button>
            </div>
            {v.exO ? (
              <>
                <p style={st.text}>
                  Left out of search: one draft and one restricted record. The draft is “Revenue shock study” (demo). A reader who types its
                  exact title gets no result, suggestion or snippet.
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.tryD} style={st.button}>
                    Search for the draft’s title
                  </button>
                </div>
              </>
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
            <h3 style={st.h18}>PUB-0012 revision 3 is open</h3>
          </div>
          <p style={st.lead}>
            The claim points to table T2, row 21: September 2028, USD −179,205. It was corrected on 10 Dec 2026. This is a fixture; a mockup
            cannot prove that a study was released.
          </p>
          <div>
            <button type="button" onClick={v.back?.st} style={st.buttonPrimaryBase}>
              Show the study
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
            <h3 style={st.h18}>No resource matches “office lease”</h3>
          </div>
          <p style={st.lead}>Your words are kept. Try cash, runway or shortfall, or clear the filters.</p>
          <div>
            <button type="button" onClick={v.back?.q} style={st.buttonPrimaryBase}>
              Back to search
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
            <h3 style={st.h18}>Searching</h3>
          </div>
          <p style={st.lead}>Status is checked before results appear, so a withdrawn study is never shown as current.</p>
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
            <h3 style={st.h18}>Reviewer notes are restricted</h3>
          </div>
          <p style={st.lead}>Only the named reviewers can read them. The study, its table and its six inputs stay public.</p>
          <div>
            <button type="button" onClick={v.back?.st} style={st.buttonPrimaryBase}>
              Back to the study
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
            <h3 style={st.h18}>You are reading revision 2 · corrected by revision 3</h3>
          </div>
          <p style={st.lead}>The table row changed; the month and amount did not. Revision 2 stays readable as history.</p>
          <div>
            <button type="button" onClick={v.back?.st} style={st.buttonPrimaryBase}>
              Go to current revision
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
            <h3 style={st.h18}>One source is unavailable</h3>
          </div>
          <p style={st.lead}>
            The comparison series cannot be shared under its licence. The claim that depends on it is on hold. The main claim can still be
            rebuilt from public inputs.
          </p>
          <div>
            <button type="button" onClick={v.back?.st} style={st.buttonPrimaryBase}>
              Back to the study
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1534() {
  return <IssueScreen issue={1534} screen={Screen} context={Context} view={View} light />;
}
