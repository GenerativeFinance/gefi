"use client";
// #1293 Staging pilot shell with limited navigation and synthetic-data notice
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1293.mjs";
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
        <div style={st.tinyNote}>/workspace/access</div>
        <h2 ref={v.hRef} tabIndex={-1} style={st.title}>
          Your pilot projects
        </h2>
        {v.hasAcc ? <p style={st.intro}>Five pages make up this pilot. Confirm the notice once, then open your project.</p> : null}
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Pages in this pilot" value="5 of 31" note="navigation.ts: 28 entries, plus 3 pilot pages" />
          <Kpi label="Synthetic-data notice" value={v.ackT} note={<>session.acknowledgement; {v.ackSub}</>} />
          <Kpi label="Projects you can open" value={v.pj} note="GET /v1/projects" />
          <Kpi label="Runs" value={v.runK} note="403 pilot_notice_not_acknowledged until acknowledged" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <div
            style={{
              border: "2px solid var(--wa)",
              borderRadius: "10px",
              padding: "12px 14px",
              fontSize: "15px",
              fontWeight: "600",
              lineHeight: "1.5",
            }}
          >
            Synthetic data only. Do not enter real company figures.
          </div>
          {v.vHome ? (
            <>
              {v.needAck ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Before your first run</h3>
                  </div>
                  <p id="ack1293" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                    Confirm that you will enter only made-up figures. You can look around first; runs stay off until this is recorded.
                  </p>
                  {v.ackErr ? (
                    <p role="alert" style={st.fieldError}>
                      {v.ackErr}
                    </p>
                  ) : null}
                  <div style={st.row}>
                    {v.ackIdle ? (
                      <button type="button" onClick={v.ack} id="ackb1293" style={st.buttonPrimary}>
                        {v.ackB}
                      </button>
                    ) : null}
                    {v.ackBusy ? (
                      <span
                        role="status"
                        style={{ display: "inline-flex", alignItems: "center", minHeight: "44px", fontSize: "14px", fontWeight: "600" }}
                      >
                        Recording. Nothing is confirmed yet.
                      </span>
                    ) : null}
                  </div>
                </section>
              ) : null}
              {v.acked ? (
                <p
                  id="done1293"
                  tabIndex={-1}
                  role="status"
                  style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", borderLeft: "3px solid var(--prit)", paddingLeft: "10px" }}
                >
                  {v.doneT}
                </p>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Atlas Runway Plan</h3>
                </div>
                <p style={st.smallMuted}>PRJ-014, Northwind Analytics (demo). You are an analyst on this project.</p>
                <div style={st.row}>
                  <button type="button" onClick={v.start} style={st.buttonPrimary}>
                    Start a run
                  </button>
                  <Link
                    href="/issue-designs/1294"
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
                    Open the venture round pack
                  </Link>
                </div>
                {v.runMsg ? (
                  <p
                    id="run1293"
                    tabIndex={-1}
                    role={v.runRole}
                    style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", borderLeft: `3px solid ${v.runBd}`, paddingLeft: "10px" }}
                  >
                    {v.runMsg}
                  </p>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Pilot pages</h3>
                </div>
                <label style={st.fieldLabel}>
                  Search pilot pages
                  <input type="search" value={v.q} onChange={v.setQ} style={st.input} />
                </label>
                <ul style={st.plainList}>
                  {(v.nav ?? []).map((n: Values, i0: number) => (
                    <li key={i0}>
                      <a
                        href={n?.h}
                        onClick={n?.go}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px",
                          padding: "10px 12px",
                          minHeight: "44px",
                          boxSizing: "border-box",
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          textDecoration: "none",
                          color: "var(--tx)",
                        }}
                      >
                        <strong style={{ fontSize: "14px" }}>{n?.t}</strong>
                        <span style={{ fontSize: "13px", color: "var(--mu)" }}>{n?.s}</span>
                      </a>
                    </li>
                  ))}
                </ul>
                <p role="status" style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                  {v.qMsg}
                </p>
              </section>
            </>
          ) : null}
          {v.vProto ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>
                  Marketplace{" "}
                  <span
                    style={{
                      display: "inline-flex",
                      marginLeft: "6px",
                      padding: "2px 8px",
                      border: "1px solid var(--wa)",
                      borderRadius: "99px",
                      fontSize: "12px",
                      fontWeight: "700",
                    }}
                  >
                    Prototype
                  </span>
                </h3>
              </div>
              <p id="pro1293" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                This page is not part of the pilot. You reached it from a saved link. Its content is sample data, and its actions are off.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.home} style={st.buttonPrimary}>
                  Back to Atlas Runway Plan
                </button>
                <button type="button" aria-disabled="true" aria-describedby="h1293" style={st.buttonHeld}>
                  ⊘ Open marketplace
                </button>
              </div>
              <p id="h1293" style={st.tinyMuted}>
                Unavailable in the pilot. The owner decided on 24 Dec 2026 to keep the marketplace closed for 12 months (#1255). The start date is not set, and legal has not reviewed this.
              </p>
            </section>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <h4 style={st.h14}>Who is visiting</h4>
            <div role="group" aria-label="Who is visiting" style={st.wrap8}>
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
            <h4 style={st.h14}>What happens</h4>
            <div style={st.row}>
              <button type="button" aria-pressed={v.flP} onClick={v.fl} style={st.choice}>
                Acknowledgement fails: {v.flT}
              </button>
              <button type="button" onClick={v.proto} style={st.button}>
                Open a saved marketplace link
              </button>
              <button type="button" onClick={v.expire} style={st.button}>
                Expire the sign-in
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
            <h3 style={st.h18}>Notice acknowledged</h3>
          </div>
          <p style={st.lead}>
            Runs are now on in Atlas Runway Plan. This is a fixture; a mockup cannot prove that the acknowledgement was stored.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Open your project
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
            <h3 style={st.h18}>No pilot projects yet</h3>
          </div>
          <p style={st.lead}>
            You have not been added to a project. Ask A. Okafor, the project owner, or the pilot operator. This page cannot grant access.
          </p>
        </div>
      ) : null}
      {v.is?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Recording acknowledgement</h3>
          </div>
          <p style={st.lead}>Waiting for GeFi to confirm. Nothing is recorded yet, and runs stay off.</p>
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
            <h3 style={st.h18}>Your sign-in expired</h3>
          </div>
          <p style={st.lead}>Your projects and your acknowledgement cannot be shown. Sign in again to return to this page.</p>
          <div>
            <button type="button" onClick={v.signin} style={st.buttonPrimaryBase}>
              Sign in again (demo)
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
              Your sign-in expired
            </h3>
          </div>
          <p style={st.lead}>Your projects and your acknowledgement cannot be shown. Sign in again to return to this page.</p>
          <div>
            <button type="button" onClick={v.signin} style={st.buttonPrimaryBase}>
              Sign in again (demo)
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
            <h3 style={st.h18}>Marketplace is a prototype</h3>
          </div>
          <p style={st.lead}>You opened a saved link to a page outside the pilot. Its content is sample data and its actions are off.</p>
          <div>
            <button type="button" onClick={v.home} style={st.buttonPrimaryBase}>
              Back to Atlas Runway Plan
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
            <h3 style={st.h18}>Not recorded</h3>
          </div>
          <p style={st.lead}>GeFi did not confirm your acknowledgement, so runs stay off. Your place on this page is kept.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Try again
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1293() {
  return <IssueScreen issue={1293} screen={Screen} context={Context} view={View} />;
}
