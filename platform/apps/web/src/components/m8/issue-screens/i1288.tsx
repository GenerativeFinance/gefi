"use client";
// #1288 Privacy page certification and capability disclosures for procurement review
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1288.mjs";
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
        <div style={st.tinyNote}>/privacy</div>
        <h2 style={st.title}>Security and privacy claims</h2>
        <p style={st.intro}>
          GeFi holds no security certification. Check each claim here, see what record supports it, and copy accurate wording for your
          assessment.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Certifications held" value="0 of 3" note="certifications.ts, status" />
          <Kpi label="Engagements on record" value="0" note="certifications.ts, evidence; empty in every row" />
          <Kpi label="List last changed" value="14 Dec 2026" note="CERTIFICATIONS_AS_OF" />
          <Kpi label="Wording decision" value="Decided" note="24 Dec 2026, #1254; counsel has not reviewed" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.notTruth ? (
            <>
              <div style={st.row}>
                <Link
                  href="/issue-designs/1280"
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
                  Back to GF-M64 model evidence
                </Link>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Check a claim</h3>
                </div>
                <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                  Open a claim to see its record, or what is missing. “Not certified” means no audit engagement, auditor or report is
                  recorded.
                </p>
                <div role="group" aria-label="Show" style={st.wrap8}>
                  {(v.kinds ?? []).map((o: Values, i0: number) => (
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
                <ul style={st.plainList}>
                  {(v.claims ?? []).map((c: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button type="button" id={c?.id} aria-expanded={c?.exp} onClick={c?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{c?.t}</span>
                            <span style={st.tinyMutedAny}>{c?.kind}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: c?.col }}>{c?.st}</span>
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
                          style={{ flex: "none", transform: `rotate(${c?.rot})` }}
                        >
                          <path d="M4 7l5 5 5-5" />
                        </svg>
                      </button>
                      {c?.open ? (
                        <div style={st.disclosureBody}>
                          <dl style={st.factList}>
                            {(c?.d ?? []).map((d: Values, i2: number) => (
                              <div key={i2} style={st.factRow}>
                                <dt style={st.factLabel}>{d?.k}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {d?.v}
                                </dd>
                              </div>
                            ))}
                          </dl>
                          <div style={st.box}>
                            <span style={st.tinyNote}>Wording you can use in your assessment</span>
                            <p style={st.text}>{c?.quote}</p>
                            <div style={st.row}>
                              <button type="button" onClick={c?.copy} aria-label={c?.aria} style={st.button}>
                                Copy wording
                              </button>
                              {c?.cp ? (
                                <span role="status" style={{ fontSize: "13px" }}>
                                  {c?.cpT}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <div style={st.box}>
                  <h4 style={st.h14}>Engineering control</h4>
                  <p style={st.smallMuted}>
                    Something GeFi built, such as sign-in. You can read its source. Nobody independent has assessed it.
                  </p>
                </div>
                <div style={st.box}>
                  <h4 style={st.h14}>Independent assessment</h4>
                  <p style={st.smallMuted}>Work by an outside auditor with a scope, dates and a report. GeFi has none on record.</p>
                </div>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Next steps</h3>
                </div>
                <div style={st.row}>
                  <button type="button" onClick={v.toTruth} style={st.buttonPrimary}>
                    View capability truth
                  </button>
                  <button type="button" aria-disabled="true" aria-describedby="h1288" style={st.buttonHeld}>
                    ⊘ Request an assurance report
                  </button>
                </div>
                <p id="h1288" style={st.tinyMuted}>
                  Unavailable. No assurance report exists, so there is nothing to request.
                </p>
              </section>
            </>
          ) : null}
          {v.truth ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Capability truth</h3>
              </div>
              <p tabIndex={-1} id="truth1288" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                What the code contains, and what has been checked live. Build: unknown build.
              </p>
              {v.wide ? (
                <table className={css.table} style={st.tableClip}>
                  <caption style={st.caption}>Capabilities a reviewer often asks about</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("26%")}>
                        Capability
                      </th>
                      <th scope="col" style={st.columnHead("20%")}>
                        In the code
                      </th>
                      <th scope="col" style={st.columnHead("20%")}>
                        Checked live
                      </th>
                      <th scope="col" style={st.columnHead("34%")}>
                        Source
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Google sign-in
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        Yes
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        Not recorded
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        sign-in/page.tsx, google-session.ts
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Project access checks
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        Yes
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        Not recorded
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        capability-register.ts
                      </td>
                    </tr>
                    <tr>
                      <th scope="row" style={st.cellHead}>
                        Independent security test
                      </th>
                      <td className={css.num} style={st.cellPlain}>
                        No record
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        Not recorded
                      </td>
                      <td className={css.num} style={st.cellPlain}>
                        None
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : null}
              {v.narrow ? (
                <div style={st.stack8}>
                  <div style={st.strong14}>Capabilities a reviewer often asks about</div>
                  <ul style={st.plainList}>
                    <li style={st.item}>
                      <div style={st.strong}>Google sign-in</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>In the code</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Yes
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Checked live</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Not recorded
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Source</dt>
                          <dd className={css.num} style={st.pairValue}>
                            sign-in/page.tsx, google-session.ts
                          </dd>
                        </div>
                      </dl>
                    </li>
                    <li style={st.item}>
                      <div style={st.strong}>Project access checks</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>In the code</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Yes
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Checked live</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Not recorded
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Source</dt>
                          <dd className={css.num} style={st.pairValue}>
                            capability-register.ts
                          </dd>
                        </div>
                      </dl>
                    </li>
                    <li style={st.item}>
                      <div style={st.strong}>Independent security test</div>
                      <dl style={st.factListTight}>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>In the code</dt>
                          <dd className={css.num} style={st.pairValue}>
                            No record
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Checked live</dt>
                          <dd className={css.num} style={st.pairValue}>
                            Not recorded
                          </dd>
                        </div>
                        <div style={st.pairRow}>
                          <dt style={st.muted}>Source</dt>
                          <dd className={css.num} style={st.pairValue}>
                            None
                          </dd>
                        </div>
                      </dl>
                    </li>
                  </ul>
                </div>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.noTruth} style={st.buttonPrimary}>
                  Back to privacy
                </button>
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Capability truth</h3>
          </div>
          <p style={st.lead}>
            Capability truth lists what the code contains and what has been checked live. Sign-in is in the code; a live production check is
            not recorded.
          </p>
          <div>
            <button type="button" onClick={v.toTruth} style={st.buttonPrimaryBase}>
              View capability truth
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
            <h3 style={st.h18}>No certifications on record</h3>
          </div>
          <p style={st.lead}>
            This is the current state. All three rows read “Not certified” because no engagement, auditor or report is recorded.
          </p>
        </div>
      ) : null}
      {v.is?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Statuses are built in</h3>
          </div>
          <p style={st.lead}>
            The list is built into the page, so there is normally nothing to wait for. No status appears until its row is read.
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
            <h3 style={st.h18}>Engagement record is private</h3>
          </div>
          <p style={st.lead}>
            If a future engagement record is under NDA, the row may say &quot;Record held privately, ask the programme owner&quot; only when
            certification.evidence_ref names it.
          </p>
        </div>
      ) : null}
      {v.is?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>The list may be out of date</h3>
          </div>
          <p style={st.lead}>
            It was last changed on 14 Dec 2026. The owner decided on 24 Dec 2026 that every row stays “Not certified” (#1254). Counsel has not reviewed that decision.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              See the claims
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
            <h3 style={st.h18}>Status list missing from this build</h3>
          </div>
          <p style={st.lead}>
            Certification rows could not be read, so none are shown and no status is implied. The capability table on /programme remains
            available.
          </p>
          <div>
            <button type="button" onClick={v.toTruth} style={st.buttonPrimaryBase}>
              View capability truth
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1288() {
  return <IssueScreen issue={1288} screen={Screen} context={Context} view={View} light />;
}
