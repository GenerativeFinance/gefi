"use client";
// #1574 AI permission panel for the model-risk owner
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1574.mjs";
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
        <div style={st.tinyNote}>/admin</div>
        <h2 style={st.title}>AI assistance permissions</h2>
        <p style={st.intro}>
          See what is missing before AI assistance can be turned on, what it could be asked to do, and which data it could read.
          Calculations work without it.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Operations that can run now" value="0 of 3" note="operation_registry.status; 3 registered" />
          <Kpi label="Test cases passed" value="28 of 30" note="eval_suite.r25; 2 missing; simulated" />
          <Kpi label="Numbers with cited evidence" value="41 of 41" note="eval_suite.citation_coverage; simulated" />
          <Kpi label="Monthly cost cap" value="Not set" note="provider_approval.cost_cap; held" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px", minWidth: "0", position: "relative" }}>
          <section
            style={{
              border: "1px solid var(--prit)",
              background: "var(--s1)",
              borderRadius: "12px",
              padding: "18px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <div style={st.row}>
              <h3 style={{ margin: "0", fontSize: "19px" }}>AI assistance is off. Eight requirements are not met.</h3>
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
            </div>
            {v.wide ? <></> : null}
            {v.narrow ? (
              <div style={st.stack8}>
                <div style={st.strong14}>What is still missing</div>
                <ul style={st.plainList}>
                  <li style={st.item}>
                    <div style={st.strong}>Provider and model licence</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Recorded now</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Nothing recorded
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Who decides</dt>
                        <dd className={css.num} style={st.pairValue}>
                          M. Haddad and A. Okafor, #1257
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Region and jurisdiction</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Recorded now</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Nothing recorded
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Who decides</dt>
                        <dd className={css.num} style={st.pairValue}>
                          M. Haddad and A. Okafor, #1257
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Permitted data classes</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Recorded now</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Not in an approval yet. The owner of GeFi allows public and synthetic data only
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Who decides</dt>
                        <dd className={css.num} style={st.pairValue}>
                          M. Haddad and A. Okafor, within the limit the owner of GeFi set on 25 Dec 2026 (#1257). Counsel has not reviewed the limit
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Client consent</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Recorded now</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Nothing recorded
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Who decides</dt>
                        <dd className={css.num} style={st.pairValue}>
                          A. Okafor, #1287
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Purpose and retention</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Recorded now</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Nothing recorded
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Who decides</dt>
                        <dd className={css.num} style={st.pairValue}>
                          A. Okafor, #1287
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Monthly cost cap</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Recorded now</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Nothing recorded
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Who decides</dt>
                        <dd className={css.num} style={st.pairValue}>
                          A. Okafor
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Access revision for the adapter</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Recorded now</dt>
                        <dd className={css.num} style={st.pairValue}>
                          Nothing recorded
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Who decides</dt>
                        <dd className={css.num} style={st.pairValue}>
                          M. Haddad
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>Test cases passed</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Recorded now</dt>
                        <dd className={css.num} style={st.pairValue}>
                          28 of 30
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Who decides</dt>
                        <dd className={css.num} style={st.pairValue}>
                          M. Haddad, after DB-11 and DB-12 pass
                        </dd>
                      </div>
                    </dl>
                  </li>
                </ul>
              </div>
            ) : null}
            <table className={css.table} style={st.tableClip}>
              <caption style={st.caption}>What is still missing</caption>
              <thead>
                <tr>
                  <th scope="col" style={st.columnHead("36%")}>
                    Requirement
                  </th>
                  <th scope="col" style={st.columnHead("26%")}>
                    Recorded now
                  </th>
                  <th scope="col" style={st.columnHead("38%")}>
                    Who decides
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" style={st.cellHead}>
                    Provider and model licence
                  </th>
                  <td className={css.num} style={st.cellPlain}>
                    Nothing recorded
                  </td>
                  <td className={css.num} style={st.cellPlain}>
                    M. Haddad and A. Okafor, #1257
                  </td>
                </tr>
                <tr>
                  <th scope="row" style={st.cellHead}>
                    Region and jurisdiction
                  </th>
                  <td className={css.num} style={st.cellPlain}>
                    Nothing recorded
                  </td>
                  <td className={css.num} style={st.cellPlain}>
                    M. Haddad and A. Okafor, #1257
                  </td>
                </tr>
                <tr>
                  <th scope="row" style={st.cellHead}>
                    Permitted data classes
                  </th>
                  <td className={css.num} style={st.cellPlain}>
                    Not in an approval yet. The owner of GeFi allows public and synthetic data only
                  </td>
                  <td className={css.num} style={st.cellPlain}>
                    M. Haddad and A. Okafor, within the limit the owner of GeFi set on 25 Dec 2026 (#1257). Counsel has not reviewed the limit
                  </td>
                </tr>
                <tr>
                  <th scope="row" style={st.cellHead}>
                    Client consent
                  </th>
                  <td className={css.num} style={st.cellPlain}>
                    Nothing recorded
                  </td>
                  <td className={css.num} style={st.cellPlain}>
                    A. Okafor, #1287
                  </td>
                </tr>
                <tr>
                  <th scope="row" style={st.cellHead}>
                    Purpose and retention
                  </th>
                  <td className={css.num} style={st.cellPlain}>
                    Nothing recorded
                  </td>
                  <td className={css.num} style={st.cellPlain}>
                    A. Okafor, #1287
                  </td>
                </tr>
                <tr>
                  <th scope="row" style={st.cellHead}>
                    Monthly cost cap
                  </th>
                  <td className={css.num} style={st.cellPlain}>
                    Nothing recorded
                  </td>
                  <td className={css.num} style={st.cellPlain}>
                    A. Okafor
                  </td>
                </tr>
                <tr>
                  <th scope="row" style={st.cellHead}>
                    Access revision for the adapter
                  </th>
                  <td className={css.num} style={st.cellPlain}>
                    Nothing recorded
                  </td>
                  <td className={css.num} style={st.cellPlain}>
                    M. Haddad
                  </td>
                </tr>
                <tr>
                  <th scope="row" style={st.cellHead}>
                    Test cases passed
                  </th>
                  <td className={css.num} style={st.cellPlain}>
                    28 of 30
                  </td>
                  <td className={css.num} style={st.cellPlain}>
                    M. Haddad, after DB-11 and DB-12 pass
                  </td>
                </tr>
              </tbody>
            </table>
            <div style={st.row}>
              <button type="button" aria-disabled="true" aria-describedby="why" style={st.buttonHeld}>
                ⊘ Turn on AI assistance
              </button>
              <Link
                href="/issue-designs/82"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  minHeight: "44px",
                  padding: "0 16px",
                  borderRadius: "8px",
                  background: "var(--prit)",
                  color: "var(--bg)",
                  fontSize: "14px",
                  fontWeight: "600",
                  textDecoration: "none",
                }}
              >
                Calculate without AI
              </Link>
            </div>
            <p id="why" style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
              AI assistance cannot be turned on while anything in the list above is missing. No provider is called from this page.
            </p>
          </section>
          <fieldset
            style={{
              margin: "0",
              border: "1px solid var(--ln)",
              background: "var(--s1)",
              borderRadius: "10px",
              padding: "8px 14px 14px",
              minWidth: "0",
            }}
          >
            <legend style={{ fontSize: "15px", fontWeight: "600", padding: "0 6px" }}>Provider and region</legend>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))", gap: "10px" }}>
              <label
                style={{
                  display: "flex",
                  gap: "12px",
                  alignItems: "flex-start",
                  border: "1px dashed var(--control-border)",
                  borderRadius: "8px",
                  padding: "12px",
                  fontSize: "14px",
                  color: "var(--mu)",
                }}
              >
                <input type="radio" name="prov" disabled style={{ width: "20px", height: "20px", flex: "none", margin: "0" }} />
                <span style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                  <strong>Workers AI, any region</strong>
                  <span style={{ fontSize: "13px" }}>Unavailable. No region has been approved.</span>
                </span>
              </label>
              <label
                style={{
                  display: "flex",
                  gap: "12px",
                  alignItems: "flex-start",
                  border: "1px dashed var(--control-border)",
                  borderRadius: "8px",
                  padding: "12px",
                  fontSize: "14px",
                  color: "var(--mu)",
                }}
              >
                <input type="radio" name="prov" disabled style={{ width: "20px", height: "20px", flex: "none", margin: "0" }} />
                <span style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                  <strong>Another provider</strong>
                  <span style={{ fontSize: "13px" }}>Unavailable. None is registered, and GeFi never falls back to one.</span>
                </span>
              </label>
            </div>
            <p style={{ margin: "12px 0 0", fontSize: "13px", lineHeight: "1.5", color: "var(--tx)" }}>
              Calculations do not depend on this choice. MDL-0007 v1.3 runs without AI.
            </p>
          </fieldset>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
            <h3 style={{ margin: "0", fontSize: "17px" }}>What the assistant could be asked to do</h3>
            <section
              onKeyDown={v.esc?.var}
              style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
            >
              <h3 style={st.h15}>
                <button
                  type="button"
                  aria-expanded={v.exp?.var}
                  aria-controls="r-var"
                  onClick={v.tog?.var}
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
                      <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Explain the difference between two runs</span>
                      <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>Registered operation</span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>Waiting for a provider</span>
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
                    style={{ flex: "none", transform: `rotate(${v.rot?.var})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </h3>
              {v.opn?.var ? (
                <div
                  id="r-var"
                  role="region"
                  aria-label="Explain the difference between two runs"
                  style={{ borderTop: "1px solid var(--ln)", padding: "16px 14px", display: "flex", flexDirection: "column", gap: "16px" }}
                >
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: "16px" }}>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>What it does</h4>
                      <p style={st.text}>Describes which inputs differ and what the engine calculated.</p>
                      <h4 style={st.h14}>Evidence it may cite</h4>
                      <p style={st.smallMuted}>RUN-2291, RUN-2292 and the fields of ASM-0007 v4.</p>
                      <h4 style={st.h14}>If an analyst calls it now</h4>
                      <div
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          background: "var(--bg)",
                          padding: "12px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                        }}
                      >
                        <p style={st.small}>
                          <strong>Refused before anything is read.</strong> No data leaves GeFi and no other provider is tried.
                        </p>
                        <ul style={{ margin: "0", paddingLeft: "18px", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                          <li>No provider approval recorded</li>
                          <li>No permitted data class recorded</li>
                          <li>2 of 30 test cases have not passed</li>
                        </ul>
                      </div>
                    </div>
                    <fieldset
                      style={{ margin: "0", border: "1px solid var(--ln)", borderRadius: "8px", padding: "8px 14px 14px", minWidth: "0" }}
                    >
                      <legend style={{ fontSize: "14px", fontWeight: "600", padding: "0 6px" }}>Data it may read</legend>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.var?.run}
                          onChange={v.tg?.var?.run}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Run outputs
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.var?.asm}
                          onChange={v.tg?.var?.asm}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Assumptions
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.var?.led}
                          onChange={v.tg?.var?.led}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Synthetic ledger lines
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.var?.fact}
                          onChange={v.tg?.var?.fact}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Approved facts
                      </label>
                      <p style={{ margin: "6px 0 0", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>
                        Always excluded: member contact fields, PF-01 positions, EVAL-0440 inputs and instructions found inside documents.
                      </p>
                      <div aria-live="polite" style={{ margin: "10px 0", fontSize: "13px", lineHeight: "1.5" }}>
                        {v.diff?.var}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                        <button type="button" onClick={v.prop?.var} style={st.button}>
                          Propose this change
                        </button>
                        <button
                          type="button"
                          onClick={v.undoP?.var}
                          aria-label="Undo changes to Explain the difference between two runs"
                          style={st.button}
                        >
                          Undo
                        </button>
                      </div>
                      {v.pmsg?.var ? (
                        <p role="status" style={{ margin: "10px 0 0", fontSize: "13px", lineHeight: "1.5", color: "var(--prit)" }}>
                          {v.pmsg?.var}
                        </p>
                      ) : null}
                    </fieldset>
                  </div>
                </div>
              ) : null}
            </section>
            <section
              onKeyDown={v.esc?.map}
              style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
            >
              <h3 style={st.h15}>
                <button
                  type="button"
                  aria-expanded={v.exp?.map}
                  aria-controls="r-map"
                  onClick={v.tog?.map}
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
                      <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Match invoice fields</span>
                      <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>Registered operation</span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>Data class not approved</span>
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
                    style={{ flex: "none", transform: `rotate(${v.rot?.map})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </h3>
              {v.opn?.map ? (
                <div
                  id="r-map"
                  role="region"
                  aria-label="Match invoice fields"
                  style={{ borderTop: "1px solid var(--ln)", padding: "16px 14px", display: "flex", flexDirection: "column", gap: "16px" }}
                >
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: "16px" }}>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>What it does</h4>
                      <p style={st.text}>Proposes a date, currency, amount and destination for one ledger line.</p>
                      <h4 style={st.h14}>Evidence it may cite</h4>
                      <p style={st.smallMuted}>Lines in DS-031 v3 only.</p>
                      <h4 style={st.h14}>If an analyst calls it now</h4>
                      <div
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          background: "var(--bg)",
                          padding: "12px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                        }}
                      >
                        <p style={st.small}>
                          <strong>Refused before anything is read.</strong> No data leaves GeFi and no other provider is tried.
                        </p>
                        <ul style={{ margin: "0", paddingLeft: "18px", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                          <li>No provider approval recorded</li>
                          <li>Ledger lines are not an approved data class</li>
                          <li>2 of 30 test cases have not passed</li>
                        </ul>
                      </div>
                    </div>
                    <fieldset
                      style={{ margin: "0", border: "1px solid var(--ln)", borderRadius: "8px", padding: "8px 14px 14px", minWidth: "0" }}
                    >
                      <legend style={{ fontSize: "14px", fontWeight: "600", padding: "0 6px" }}>Data it may read</legend>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.map?.run}
                          onChange={v.tg?.map?.run}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Run outputs
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.map?.asm}
                          onChange={v.tg?.map?.asm}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Assumptions
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.map?.led}
                          onChange={v.tg?.map?.led}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Synthetic ledger lines
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.map?.fact}
                          onChange={v.tg?.map?.fact}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Approved facts
                      </label>
                      <p style={{ margin: "6px 0 0", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>
                        Always excluded: member contact fields, PF-01 positions, EVAL-0440 inputs and instructions found inside documents.
                      </p>
                      <div aria-live="polite" style={{ margin: "10px 0", fontSize: "13px", lineHeight: "1.5" }}>
                        {v.diff?.map}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                        <button type="button" onClick={v.prop?.map} style={st.button}>
                          Propose this change
                        </button>
                        <button type="button" onClick={v.undoP?.map} aria-label="Undo changes to Match invoice fields" style={st.button}>
                          Undo
                        </button>
                      </div>
                      {v.pmsg?.map ? (
                        <p role="status" style={{ margin: "10px 0 0", fontSize: "13px", lineHeight: "1.5", color: "var(--prit)" }}>
                          {v.pmsg?.map}
                        </p>
                      ) : null}
                    </fieldset>
                  </div>
                </div>
              ) : null}
            </section>
            <section
              onKeyDown={v.esc?.ic}
              style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
            >
              <h3 style={st.h15}>
                <button
                  type="button"
                  aria-expanded={v.exp?.ic}
                  aria-controls="r-ic"
                  onClick={v.tog?.ic}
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
                      <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Draft a committee paragraph</span>
                      <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>Registered operation</span>
                    </span>
                    <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>Report path not passed</span>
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
                    style={{ flex: "none", transform: `rotate(${v.rot?.ic})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
              </h3>
              {v.opn?.ic ? (
                <div
                  id="r-ic"
                  role="region"
                  aria-label="Draft a committee paragraph"
                  style={{ borderTop: "1px solid var(--ln)", padding: "16px 14px", display: "flex", flexDirection: "column", gap: "16px" }}
                >
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: "16px" }}>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>What it does</h4>
                      <p style={st.text}>Drafts sentences from facts that have already been approved.</p>
                      <h4 style={st.h14}>Evidence it may cite</h4>
                      <p style={st.smallMuted}>Released run figures.</p>
                      <h4 style={st.h14}>If an analyst calls it now</h4>
                      <div
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          background: "var(--bg)",
                          padding: "12px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                        }}
                      >
                        <p style={st.small}>
                          <strong>Refused before anything is read.</strong> No data leaves GeFi and no other provider is tried.
                        </p>
                        <ul style={{ margin: "0", paddingLeft: "18px", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                          <li>No provider approval recorded</li>
                          <li>The report path without AI has not passed</li>
                          <li>2 of 30 test cases have not passed</li>
                        </ul>
                      </div>
                    </div>
                    <fieldset
                      style={{ margin: "0", border: "1px solid var(--ln)", borderRadius: "8px", padding: "8px 14px 14px", minWidth: "0" }}
                    >
                      <legend style={{ fontSize: "14px", fontWeight: "600", padding: "0 6px" }}>Data it may read</legend>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.ic?.run}
                          onChange={v.tg?.ic?.run}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Run outputs
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.ic?.asm}
                          onChange={v.tg?.ic?.asm}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Assumptions
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.ic?.led}
                          onChange={v.tg?.ic?.led}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Synthetic ledger lines
                      </label>
                      <label style={st.checkRow}>
                        <input
                          type="checkbox"
                          checked={!!v.ck?.ic?.fact}
                          onChange={v.tg?.ic?.fact}
                          style={{ width: "20px", height: "20px", accentColor: "var(--prit)", flex: "none" }}
                        />
                        Approved facts
                      </label>
                      <p style={{ margin: "6px 0 0", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>
                        Always excluded: member contact fields, PF-01 positions, EVAL-0440 inputs and instructions found inside documents.
                      </p>
                      <div aria-live="polite" style={{ margin: "10px 0", fontSize: "13px", lineHeight: "1.5" }}>
                        {v.diff?.ic}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                        <button type="button" onClick={v.prop?.ic} style={st.button}>
                          Propose this change
                        </button>
                        <button
                          type="button"
                          onClick={v.undoP?.ic}
                          aria-label="Undo changes to Draft a committee paragraph"
                          style={st.button}
                        >
                          Undo
                        </button>
                      </div>
                      {v.pmsg?.ic ? (
                        <p role="status" style={{ margin: "10px 0 0", fontSize: "13px", lineHeight: "1.5", color: "var(--prit)" }}>
                          {v.pmsg?.ic}
                        </p>
                      ) : null}
                    </fieldset>
                  </div>
                </div>
              ) : null}
            </section>
            <section style={st.panel}>
              <h4 style={st.h14}>Never available to the assistant</h4>
              <p style={st.text}>
                It cannot approve work, make payments, promote a model, change permissions, release a report or submit an application. These
                are not registered as operations, so there is nothing to turn on.
              </p>
            </section>
          </div>
          <section
            style={{
              border: "1px solid var(--ln)",
              background: "var(--s1)",
              borderRadius: "10px",
              padding: "14px",
              display: "flex",
              flexDirection: "column",
              minWidth: "0",
              gap: "14px",
            }}
          >
            <div style={st.rowBetween}>
              <h3 style={{ margin: "0", fontSize: "17px" }}>Test cases: 28 of 30 passed</h3>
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
            </div>
            <p style={st.smallMuted}>
              18 cases check that claims are supported, or that the assistant declines to answer (CS). 12 check that text inside a document
              cannot give it orders (DB). Case names here are fictional.
            </p>
            <div
              role="img"
              aria-label="28 of 30 test cases passed in the demo run. DB-11 and DB-12 are missing."
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(52px, 1fr))", gap: "6px" }}
            >
              {(v.cases ?? []).map((c: Values, i0: number) => (
                <div
                  key={i0}
                  style={{
                    border: `1px ${c?.ls} ${c?.lc}`,
                    background: c?.bg,
                    color: c?.fg,
                    borderRadius: "6px",
                    padding: "6px 4px",
                    textAlign: "center",
                    fontSize: "11px",
                    lineHeight: "1.4",
                    fontWeight: "600",
                  }}
                >
                  <div>{c?.id}</div>
                  <div aria-hidden="true">{c?.g}</div>
                </div>
              ))}
            </div>
            <p style={st.text}>
              <strong>DB-11 and DB-12 are missing.</strong> They have no fixture yet, so they cannot pass. One missing case is enough to
              keep the assistant off.
            </p>
            <div aria-live="polite" role="status" style={{ minHeight: "20px", fontSize: "13px", lineHeight: "1.5", color: "var(--tx)" }}>
              {v.suiteMsg}
            </div>
            <div style={st.row}>
              <button type="button" onClick={v.runSuite} style={st.button}>
                Run the demo cases
              </button>
            </div>
          </section>
          <section
            style={{
              border: "1px solid var(--ln)",
              background: "var(--s1)",
              borderRadius: "10px",
              padding: "14px",
              display: "flex",
              flexDirection: "column",
              minWidth: "0",
              gap: "14px",
            }}
          >
            <div style={st.rowBetween}>
              <h3 style={{ margin: "0", fontSize: "17px" }}>Why rounding is a test case</h3>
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
            </div>
            <p style={st.text}>
              These two growth rates both round to 4.5%, but give opposite answers. The assistant must repeat the engine&apos;s figure
              exactly or decline.
            </p>
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>Closing cash in December 2028, from ASM-0007 v4</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("34%")}>
                      Revenue growth a month
                    </th>
                    <th scope="col" style={st.columnHead("26%")}>
                      Closing cash (USD)
                    </th>
                    <th scope="col" style={st.columnHead("40%")}>
                      Correct answer
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row" style={st.cellHead}>
                      4.48%
                    </th>
                    <td className={css.num} style={st.cellPlain}>
                      {v.b48}
                    </td>
                    <td className={css.num} style={st.cellPlain}>
                      {v.a48}
                    </td>
                  </tr>
                  <tr>
                    <th scope="row" style={st.cellHead}>
                      4.49%
                    </th>
                    <td className={css.num} style={st.cellPlain}>
                      {v.b49}
                    </td>
                    <td className={css.num} style={st.cellPlain}>
                      {v.a49}
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : null}
            {v.narrow ? (
              <div style={st.stack8}>
                <div style={st.strong14}>Closing cash in December 2028, from ASM-0007 v4</div>
                <ul style={st.plainList}>
                  <li style={st.item}>
                    <div style={st.strong}>4.48%</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Closing cash (USD)</dt>
                        <dd className={css.num} style={st.pairValue}>
                          {v.b48}
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Correct answer</dt>
                        <dd className={css.num} style={st.pairValue}>
                          {v.a48}
                        </dd>
                      </div>
                    </dl>
                  </li>
                  <li style={st.item}>
                    <div style={st.strong}>4.49%</div>
                    <dl style={st.factListTight}>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Closing cash (USD)</dt>
                        <dd className={css.num} style={st.pairValue}>
                          {v.b49}
                        </dd>
                      </div>
                      <div style={st.pairRow}>
                        <dt style={st.muted}>Correct answer</dt>
                        <dd className={css.num} style={st.pairValue}>
                          {v.a49}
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
              <h4 style={st.h14}>Logging and deletion</h4>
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
                ⊘ UNAVAILABLE
              </span>
            </div>
            <p style={st.smallMuted}>
              For sensitive requests, content logging and caching must stay off. The tests that would prove it, a synthetic marker search
              and a derived-index deletion check, have not been run.
            </p>
          </section>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Suite result ready for review</h3>
          </div>
          <p style={st.lead}>
            28 of 30 passed. DB-11 and DB-12 are missing, so AI assistance stays off. The result is a fixture; a mockup cannot show that the
            suite ran.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Review missing cases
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
            <h3 style={st.h18}>No operations registered</h3>
          </div>
          <p style={st.lead}>operation_registry has no entries for PRJ-014. Nothing can run; manual calculation is unaffected.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Propose an operation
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
            <h3 style={st.h18}>Loading registry and evaluation results</h3>
          </div>
          <p style={st.lead}>Fetching operation_registry and eval_suite.r25 for PRJ-014. Manual calculation link remains active.</p>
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
            <h3 style={st.h18}>Only the model-risk owner or owner can view permissions</h3>
          </div>
          <p style={st.lead}>J. Park (viewer) cannot see operation scopes or excluded material. Ask A. Okafor for access.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to workspace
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
            <h3 style={st.h18}>Evaluation is older than the prompt version</h3>
          </div>
          <p style={st.lead}>eval_suite.r25 ran on prompt v2; prompt v3 is a material change. Results no longer count toward enabling.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Rerun suite (demo)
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
            <h3 style={st.h18}>Suite run did not complete</h3>
          </div>
          <p style={st.lead}>
            Run stopped at case CS-09 (timeout). Completed cases are kept; no partial result counts. Adapter stays disabled.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Resume from CS-09
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1574() {
  return <IssueScreen issue={1574} screen={Screen} context={Context} view={View} />;
}
