"use client";
// #1295 Second-person bundle review and digest-bound evidence-pack export
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1295.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return <>{v.hasAcc ? <span style={st.tinyNote}>Northwind Analytics (demo) · PRJ-014</span> : null}</>;
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/reviews/bundle</div>
        <h2 ref={v.hRef} tabIndex={-1} style={st.title}>
          {v.h1T}
        </h2>
        {v.hasAcc ? (
          <p style={st.intro}>Check the result, what it depends on and what is missing. Then approve or reject this exact version.</p>
        ) : null}
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Bundle digest" value={v.dg} note="review.subject_digest" />
          <Kpi label="Evidence items recorded" value={v.ev} note="evidence-bundle.ts, items" />
          <Kpi label="Post-money under review" value={<>USD {v.pm}</>} note={<>{v.rn}.post_money</>} />
          <Kpi label="Review status" value={v.stT} note="review.state for REV-0118" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you are reviewing</h3>
            </div>
            <dl style={st.factList}>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Result</dt>
                <dd className={css.num} style={st.factValue}>
                  {v.rn}, GF-M32 valuation for Northwind Series A (demo)
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>With</dt>
                <dd className={css.num} style={st.factValue}>
                  RUN-2302, GF-M38 runway
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Created by</dt>
                <dd className={css.num} style={st.factValue}>
                  R. Lindqvist
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Requested by</dt>
                <dd className={css.num} style={st.factValue}>
                  A. Okafor
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Scope</dt>
                <dd className={css.num} style={st.factValue}>
                  Numerical validation. It does not approve investment or live use.
                </dd>
              </div>
              <div style={st.factRow}>
                <dt style={st.factLabel}>Digest</dt>
                <dd className={css.num} style={st.factValue}>
                  sha256:{v.dgF}
                </dd>
              </div>
            </dl>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.box}>
                <h4 style={st.h14}>Depends on</h4>
                <ul style={st.bulletList}>
                  <li>Exit at 6× revenue of USD 25,000,000 in 2032</li>
                  <li>A 10× target multiple</li>
                  <li>{v.dep}</li>
                  <li>No market data</li>
                </ul>
              </div>
              <div style={st.box}>
                <h4 style={st.h14}>Not recorded for this run</h4>
                <ul style={st.bulletList}>
                  <li>Dataset snapshot: no dataset was used</li>
                  <li>Cutoff and split</li>
                  <li>Seed and runtime profile</li>
                  <li>Redacted logs</li>
                  <li>Baseline and benchmark</li>
                  <li>Reproduction command</li>
                  <li>{v.ydec}</li>
                </ul>
              </div>
            </div>
            <div style={st.row}>
              <Link
                href="/issue-designs/1292"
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
                Open the run record
              </Link>
            </div>
          </section>
          {v.staleB ? (
            <section
              role="alert"
              style={{
                border: "1px solid var(--bad)",
                background: "var(--s1)",
                borderRadius: "10px",
                padding: "14px",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <h3 id="stale1295" tabIndex={-1} style={st.h15}>
                Out of date: a new review is required
              </h3>
              <p style={st.text}>
                Configuration and assumptions changed after the approval: Series B dilution is now 25%, not 20%. The approval covers the
                earlier digest only, so the export is blocked.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.reopen} style={st.buttonPrimary}>
                  Review the changed bundle
                </button>
              </div>
            </section>
          ) : null}
          {v.canDecide ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Your decision</h3>
              </div>
              <label style={st.fieldStack}>
                Reason (required)
                <textarea
                  id="why1295"
                  rows={3}
                  maxLength={2000}
                  value={v.why}
                  onChange={v.setWhy}
                  aria-invalid={v.whyBad}
                  aria-describedby="ew1295"
                  style={{
                    boxSizing: "border-box",
                    width: "100%",
                    border: "1px solid var(--control-border)",
                    borderRadius: "8px",
                    background: "var(--bg)",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "14px",
                    padding: "10px 12px",
                    minHeight: "84px",
                    resize: "vertical",
                    lineHeight: "1.5",
                  }}
                />
              </label>
              {v.whyErr ? (
                <p role="alert" id="ew1295" style={st.fieldError}>
                  {v.whyErr}
                </p>
              ) : null}
              {v.refT ? (
                <div
                  id="ref1295"
                  tabIndex={-1}
                  role="alert"
                  style={{
                    border: "1px solid var(--bad)",
                    borderRadius: "8px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  <strong style={{ fontSize: "14px" }}>{v.refT}</strong>
                  <span style={{ fontSize: "13px", lineHeight: "1.5" }}>{v.refM} No decision was recorded.</span>
                </div>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.approve} style={st.buttonPrimary}>
                  Approve
                </button>
                <button type="button" onClick={v.reject} style={st.button}>
                  Reject
                </button>
              </div>
              <p style={st.tinyMutedText}>
                Deciding as {v.who}. The decision is tied to digest {v.dg} and cannot be edited later.
              </p>
            </section>
          ) : null}
          {v.decided ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Decision recorded</h3>
              </div>
              <p id="dec1295" tabIndex={-1} role="status" style={{ margin: "0", fontSize: "15px", lineHeight: "1.5" }}>
                {v.decT}
              </p>
              <p style={st.smallMuted}>Reason: {v.decWhy}</p>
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
                <p style={st.tinyMutedText}>Demo record. A mockup cannot prove that a decision was stored.</p>
              </div>
            </section>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Export the approved pack</h3>
            </div>
            <p style={st.text}>{v.expT}</p>
            {v.notRej ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>What the archive contains</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("34%")}>
                          Item
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          In the archive
                        </th>
                        <th scope="col" style={st.columnHead("46%")}>
                          Why
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Valuation result
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Full file
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Result under review
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Runway result
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Full file
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Compared with the round date
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Inputs you reviewed
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Full file
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Entered by the analyst; no dataset
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Review decision and reason
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Full file
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Decision record
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Attempt log
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Digest only
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Names project members; not cleared for export
                        </td>
                      </tr>
                      <tr>
                        <th scope="row" style={st.cellHead}>
                          Reproduction command
                        </th>
                        <td className={css.num} style={st.cellPlain}>
                          Left out
                        </td>
                        <td className={css.num} style={st.cellPlain}>
                          Not recorded for this run (#1265)
                        </td>
                      </tr>
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>What the archive contains</div>
                    <ul style={st.plainList}>
                      <li style={st.item}>
                        <div style={st.strong}>Valuation result</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>In the archive</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Full file
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Why</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Result under review
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>Runway result</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>In the archive</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Full file
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Why</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Compared with the round date
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>Inputs you reviewed</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>In the archive</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Full file
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Why</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Entered by the analyst; no dataset
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>Review decision and reason</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>In the archive</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Full file
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Why</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Decision record
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>Attempt log</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>In the archive</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Digest only
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Why</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Names project members; not cleared for export
                            </dd>
                          </div>
                        </dl>
                      </li>
                      <li style={st.item}>
                        <div style={st.strong}>Reproduction command</div>
                        <dl style={st.factListTight}>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>In the archive</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Left out
                            </dd>
                          </div>
                          <div style={st.pairRow}>
                            <dt style={st.muted}>Why</dt>
                            <dd className={css.num} style={st.pairValue}>
                              Not recorded for this run (#1265)
                            </dd>
                          </div>
                        </dl>
                      </li>
                    </ul>
                  </div>
                ) : null}
              </>
            ) : null}
            <div style={st.row}>
              {v.canDl ? (
                <button type="button" onClick={v.dl} style={st.buttonPrimary}>
                  Download and check
                </button>
              ) : null}
              {v.noDl ? (
                <button type="button" aria-disabled="true" aria-describedby="x1295" style={st.buttonHeld}>
                  ⊘ Download and check
                </button>
              ) : null}
              <button type="button" aria-disabled="true" aria-describedby="h1295" style={st.buttonHeld}>
                ⊘ Send to committee
              </button>
            </div>
            {v.noDl ? (
              <p id="x1295" style={st.tinyMuted}>
                {v.expWhy}
              </p>
            ) : null}
            <p id="h1295" style={st.tinyMuted}>
              Sending and publishing are unavailable in the pilot (#1250).
            </p>
            {v.dlBad ? (
              <div
                id="dl1295"
                tabIndex={-1}
                role="alert"
                style={{
                  border: "1px solid var(--bad)",
                  borderRadius: "8px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <strong style={{ fontSize: "14px" }}>The file was withheld</strong>
                <span style={{ fontSize: "13px", lineHeight: "1.5" }}>
                  What arrived does not match the approved digest. Nothing was saved, and your approval still stands.
                </span>
                <div style={st.row}>
                  <button type="button" onClick={v.dl} style={st.button}>
                    Try the download again
                  </button>
                </div>
              </div>
            ) : null}
            {v.dlOk ? (
              <div
                id="dl1295"
                tabIndex={-1}
                role="status"
                style={{
                  border: "1px solid var(--prit)",
                  borderRadius: "8px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <strong style={{ fontSize: "14px" }}>The archive matches the approval</strong>
                <span style={{ fontSize: "13px", lineHeight: "1.5" }}>
                  In the product, your browser would now save it. This demo saves nothing. A saved copy cannot be recalled.
                </span>
                <span style={{ fontSize: "13px", fontWeight: "600" }}>Check it offline</span>
                <code
                  tabIndex={0}
                  style={{
                    display: "block",
                    padding: "10px",
                    border: "1px solid var(--ln)",
                    borderRadius: "6px",
                    background: "var(--bg)",
                    fontSize: "12px",
                    lineHeight: "1.6",
                    overflowWrap: "anywhere",
                  }}
                >
                  pnpm evidence:verify export.tar --contents-sha256 {v.dgF}
                </code>
                <div style={st.row}>
                  <button type="button" onClick={v.copy} style={st.button}>
                    Copy command
                  </button>
                  {v.cp ? (
                    <span role="status" style={{ fontSize: "13px" }}>
                      {v.cp}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <h4 style={st.h14}>Sign in as</h4>
            <div role="group" aria-label="Sign in as" style={st.wrap8}>
              {(v.whos ?? []).map((o: Values, i0: number) => (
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
            <h4 style={st.h14}>What happens next</h4>
            <div style={st.row}>
              <button type="button" onClick={v.mutate} style={st.button}>
                Change an input after approval
              </button>
              <button type="button" aria-pressed={v.dmP} onClick={v.dam} style={st.choice}>
                Damage the next download: {v.dmT}
              </button>
              <button type="button" onClick={v.revoke} style={st.button}>
                End access to PRJ-014
              </button>
            </div>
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
            <h3 style={st.h18}>Approved (fixture receipt)</h3>
          </div>
          <p style={st.lead}>
            M. Haddad approved digest 6e2d…b07c. The archive can now be downloaded, and it is checked against that digest first. This is a
            fixture; a mockup cannot prove that a decision was stored.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Go to the export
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
            <h3 style={st.h18}>No reviews assigned to you</h3>
          </div>
          <p style={st.lead}>
            No bundle in PRJ-014 is waiting for your decision. Reviews appear when an analyst requests one from a run record.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to project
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
            <h3 style={st.h18}>Loading bundle for REV-0118</h3>
          </div>
          <p style={st.lead}>Reading the digest, scope and twelve items. You can decide once the digest is known.</p>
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
            <h3 style={st.h18}>No current access</h3>
          </div>
          <p style={st.lead}>
            Your access to PRJ-014 ended, so no result, digest or reason is shown. Ask A. Okafor, the project owner. People who created the
            run or requested the review can still read it, but cannot decide.
          </p>
          <div>
            <button type="button" onClick={v.restore} style={st.buttonPrimaryBase}>
              Restore access (demo)
            </button>
          </div>
        </div>
      ) : null}
      {v.noAcc ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 ref={v.nRef} tabIndex={-1} style={st.h18}>
              No current access
            </h3>
          </div>
          <p style={st.lead}>
            Your access ended, so no result, digest or reason is shown. Ask A. Okafor, the project owner. People who created the run or
            requested the review can still read it, but cannot decide.
          </p>
          <div>
            <button type="button" onClick={v.restore} style={st.buttonPrimaryBase}>
              Restore access (demo)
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
            <h3 style={st.h18}>Out of date: a new review is required</h3>
          </div>
          <p style={st.lead}>
            Configuration and assumptions changed after the approval, so the digest is now 7a20…d5c1. The export is blocked until the
            changed bundle is reviewed.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to the review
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
            <h3 style={st.h18}>The file was withheld</h3>
          </div>
          <p style={st.lead}>What arrived does not match the approved digest. Nothing was saved, and the approval still stands.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to the export
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1295() {
  return <IssueScreen issue={1295} screen={Screen} context={Context} view={View} />;
}
