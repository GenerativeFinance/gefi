"use client";
// #1529 Question-first home and exact resume
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import Link from "next/link";
import { Screen } from "@/lib/m8/issue-screens/i1529.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>
        {v.hdO ? <>Northwind Analytics (demo)</> : null}
        {v.hdP ? <> · {v.hdN}</> : null}
      </span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/home (and /workspace/access)</div>
        <h2 style={st.title}>Pick up where you left off</h2>
        <p style={st.intro}>One recommended task first, on the exact run you were given. Everything else is one step away.</p>
      </div>
      {v.is?.primary && v.ready ? (
        <div style={st.kpiGrid}>
          <Kpi label="Assigned run" value={v.kRun} note="assignment.run_id; proposed field" />
          <Kpi label="Closing cash, Dec 2028" value={v.kCash} note={v.kCashS} />
          <Kpi label="Last here" value={v.kSeen} note="demo clock: today is 15 Dec 2026" />
          <Kpi label="Unsaved changes" value={v.kEd} note="assumptions in this tab" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.pilot ? (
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
          ) : null}
          {v.checking ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 id="chk1529" tabIndex={-1} style={st.h15}>
                  Checking workspace access…
                </h3>
              </div>
              <p style={st.text}>No project, run or count is shown until this finishes.</p>
            </section>
          ) : null}
          {v.refused ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>{v.aT}</h3>
              </div>
              <p id="ref1529" tabIndex={-1} role="alert" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                {v.aP}
              </p>
              {v.aOpen ? (
                <>
                  <p style={st.small}>Projects you can open</p>
                  <div role="group" aria-label="Projects you can open" style={st.wrap8}>
                    {(v.grants ?? []).map((o: Values, i0: number) => (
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
              <div style={st.row}>
                <button type="button" onClick={v.aGo} style={st.buttonPrimary}>
                  {v.aB}
                </button>
                {v.wasOn ? (
                  <button type="button" onClick={v.pBack} style={st.button}>
                    Press Back
                  </button>
                ) : null}
              </div>
              {v.wasOn ? (
                <dl style={st.factList}>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>This tab</dt>
                    <dd className={css.num} style={st.factValue}>
                      Cleared: no project, run, note or figure
                    </dd>
                  </div>
                  <div style={st.factRow}>
                    <dt style={st.factLabel}>Your other tab</dt>
                    <dd className={css.num} style={st.factValue}>
                      Cleared at the same time (proposed; today each tab rechecks when you return to it)
                    </dd>
                  </div>
                </dl>
              ) : null}
              {v.aNew ? <p style={st.tinyMutedText}>This message comes from open pull request #1879 and is not on main yet.</p> : null}
            </section>
          ) : null}
          {v.me ? <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)" }}>{v.meT}</p> : null}
          {v.home ? (
            <>
              {v.asg ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>{v.ctT}</h3>
                  </div>
                  <p id="top1529" tabIndex={-1} style={{ margin: "0", fontSize: "16px", lineHeight: "1.5", fontWeight: "600" }}>
                    {v.ctQ}
                  </p>
                  <p style={st.smallMuted}>{v.ctP}</p>
                  <div style={st.row}>
                    {v.notSent ? (
                      <button type="button" onClick={v.res91} style={st.buttonPrimary}>
                        Resume RUN-2291
                      </button>
                    ) : null}
                    {v.wasSent ? (
                      <button type="button" onClick={v.res91} style={st.button}>
                        Open RUN-2291 to read
                      </button>
                    ) : null}
                  </div>
                </section>
              ) : null}
              {v.gone ? (
                <div
                  id="gone1529"
                  tabIndex={-1}
                  role="alert"
                  style={{
                    border: "1px solid var(--bad)",
                    borderRadius: "8px",
                    padding: "12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    fontSize: "14px",
                    lineHeight: "1.5",
                    overflowWrap: "anywhere",
                  }}
                >
                  <span
                    className={css.num}
                    style={{ fontSize: "14px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                  >
                    Run RUN-2291 is not available in this session
                  </span>
                  <p style={st.smallMuted}>
                    The requested run was not replaced with another result. Choose a run that is still available, or ask A. Okafor about the
                    assignment.
                  </p>
                  <div role="group" aria-label="Available runs" style={st.wrap8}>
                    {(v.choose ?? []).map((o: Values, i0: number) => (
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
                  <div style={st.row}>
                    <button type="button" onClick={v.openCh} style={st.button}>
                      Open the chosen run
                    </button>
                  </div>
                  {v.chErr ? (
                    <p role="alert" id="e-ch1529" style={st.fieldError}>
                      {v.chErr}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {v.none ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>You have no assigned work here</h3>
                  </div>
                  <p id="none1529" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                    {v.noT}
                  </p>
                  <div style={st.row}>
                    <Link
                      href="/issue-designs/82"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        minHeight: "44px",
                        padding: "0 16px",
                        borderRadius: "8px",
                        fontSize: "14px",
                        fontWeight: "600",
                        textDecoration: "none",
                        background: "var(--prit)",
                        color: "var(--bg)",
                      }}
                    >
                      Start an analysis
                    </Link>
                  </div>
                </section>
              ) : null}
              {v.run ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>{v.rT}</h3>
                  </div>
                  <p id="run1529" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                    {v.rP}
                  </p>
                  <dl style={st.factList}>
                    {(v.rD ?? []).map((d: Values, i0: number) => (
                      <div key={i0} style={st.factRow}>
                        <dt style={st.factLabel}>{d?.k}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {d?.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <div style={st.row}>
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
                    <button type="button" onClick={v.close} style={st.button}>
                      Back to home
                    </button>
                  </div>
                </section>
              ) : null}
              {v.asg ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>A different run also exists</h3>
                  </div>
                  <p style={st.smallMuted}>
                    RUN-2292 uses 2% revenue growth instead of 6%. It is a separate downside case, not a correction of RUN-2291, and it is
                    not assigned to you.
                  </p>
                  <div style={st.row}>
                    <button type="button" onClick={v.res92} style={st.button}>
                      Open RUN-2292 separately
                    </button>
                  </div>
                </section>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Start something else</h3>
                </div>
                <div style={st.row}>
                  <Link
                    href="/issue-designs/82"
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
                    Start an analysis
                  </Link>
                </div>
                <p style={st.smallMuted}>Review requests appear here for assigned reviewers. You are signed in as an analyst.</p>
              </section>
              {v.canHand ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Hand RUN-2291 to a reviewer</h3>
                  </div>
                  <p style={st.smallMuted}>The person you choose must be an assigned reviewer who did not create the run.</p>
                  <label style={st.fieldLabel}>
                    Reviewer
                    <select
                      value={v.to}
                      onChange={v.setTo}
                      id="to1529"
                      aria-invalid={v.inv?.toBad}
                      aria-describedby="e-to1529"
                      style={st.input}
                    >
                      <option value="h">M. Haddad, assigned reviewer</option>
                      <option value="l">R. Lindqvist, created RUN-2291</option>
                    </select>
                  </label>
                  {v.toErr ? (
                    <p role="alert" id="e-to1529" style={st.fieldError}>
                      {v.toErr}
                    </p>
                  ) : null}
                  <label style={st.fieldStack}>
                    Note for the reviewer
                    <textarea
                      id="note1529"
                      rows={3}
                      maxLength={2000}
                      value={v.note}
                      onChange={v.setNote}
                      aria-invalid={v.inv?.noteBad}
                      aria-describedby="e-note1529"
                      style={st.textarea}
                    />
                  </label>
                  {v.noteErr ? (
                    <p role="alert" id="e-note1529" style={st.fieldError}>
                      {v.noteErr}
                    </p>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" onClick={v.hand} style={st.button}>
                      Hand off RUN-2291
                    </button>
                  </div>
                </section>
              ) : null}
              {v.handMsg ? (
                <p id="hand1529" tabIndex={-1} role="status" style={st.callout}>
                  {v.handMsg}
                </p>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Switch project</h3>
                </div>
                {v.in14 ? (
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
                      <input type="text" inputMode="decimal" id="gr1529" value={v.gr} onChange={v.setGr} style={st.input} />
                    </label>
                    <label style={st.fieldLabel}>
                      Opening cash, USD
                      <input type="text" inputMode="decimal" id="op1529" value={v.op} onChange={v.setOp} style={st.input} />
                    </label>
                  </div>
                ) : null}
                <label style={st.fieldLabel}>
                  Project
                  <select value={v.pj} onChange={v.setPj} id="pj1529" style={st.input}>
                    <option value="14">PRJ-014 Atlas Runway Plan</option>
                    <option value="11">PRJ-011 SME Credit Pilot</option>
                  </select>
                </label>
                <p style={st.smallMuted}>{v.edT}</p>
                {v.pjMsg ? (
                  <p id="pjm1529" tabIndex={-1} role="status" style={st.callout}>
                    {v.pjMsg}
                  </p>
                ) : null}
                {v.dlg ? (
                  <div
                    role="group"
                    aria-labelledby="dlg1529"
                    onKeyDown={v.dlgKey}
                    style={{
                      border: "1px solid var(--control-border)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                    }}
                  >
                    <h4 id="dlg1529" tabIndex={-1} style={{ margin: "0", fontSize: "14px" }}>
                      Discard unsaved assumptions?
                    </h4>
                    <p style={st.smallMuted}>{v.edT} Opening PRJ-011 would discard them.</p>
                    <div style={st.row}>
                      <button type="button" onClick={v.keep} style={st.buttonPrimary}>
                        Keep assumptions
                      </button>
                      <button type="button" onClick={v.disc} style={st.button}>
                        Discard assumptions and switch
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
          {v.rev ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Review requests for M. Haddad</h3>
              </div>
              <p id="rq1529" tabIndex={-1} style={{ margin: "0", fontSize: "13px", lineHeight: "1.5" }}>
                Access was checked before this list appeared.
              </p>
              {v.reqGone ? (
                <p style={st.text}>
                  RUN-2291 was handed to you, but it is not available in this session. No figure is shown and no other run was opened in its
                  place.
                </p>
              ) : null}
              {v.hasReq ? (
                <div style={st.box}>
                  <h4 style={{ margin: "0", fontSize: "14px" }}>RUN-2291, Baseline, from R. Lindqvist</h4>
                  <p style={st.text}>Note: {v.sent}</p>
                  <div style={st.row}>
                    <button type="button" onClick={v.revOpen} style={st.buttonPrimary}>
                      Open RUN-2291
                    </button>
                  </div>
                  {v.revMsg ? (
                    <p id="rv1529" tabIndex={-1} role="status" style={st.callout}>
                      {v.revMsg}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {v.noReq ? <p style={st.text}>Nobody has handed you a review yet.</p> : null}
              <div style={st.row}>
                <button type="button" onClick={v.asAn} style={st.button}>
                  Return as R. Lindqvist
                </button>
              </div>
            </section>
          ) : null}
          {v.proto ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>
                  {v.ptT}{" "}
                  {v.ptX ? (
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
                  ) : null}
                </h3>
              </div>
              <p id="pt1529" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                {v.ptP}
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.toProj} style={st.buttonPrimary}>
                  {v.ptB}
                </button>
              </div>
            </section>
          ) : null}
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Menu and search</h3>
            </div>
            <p style={st.smallMuted}>The menu, the narrow-screen button, the breadcrumb and search all read this one list.</p>
            <div role="group" aria-label="Workspace mode" style={st.wrap8}>
              {(v.modes ?? []).map((o: Values, i0: number) => (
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
            <p style={st.small}>You are here: {v.crumb}</p>
            <div style={st.row}>
              <button type="button" onClick={v.menu} id="mb1529" aria-expanded={v.menuX} style={st.button}>
                Workspace navigation
              </button>
            </div>
            {v.menuO ? (
              <div
                role="dialog"
                aria-label="Workspace navigation"
                onKeyDown={v.menuKey}
                style={{
                  border: "1px solid var(--control-border)",
                  borderRadius: "10px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div style={st.row}>
                  <button type="button" onClick={v.menuC} id="mc1529" style={st.button}>
                    Close navigation
                  </button>
                  <p style={st.smallMuted}>{v.menuN}</p>
                </div>
                <label style={st.fieldLabel}>
                  Find a workspace page
                  <input type="search" value={v.q} onChange={v.setQ} style={st.input} />
                </label>
                <ul style={st.plainList}>
                  {(v.nav ?? []).map((n: Values, i0: number) => (
                    <li key={i0}>
                      <button
                        type="button"
                        onClick={n?.go}
                        aria-current={n?.cur}
                        style={{
                          width: "100%",
                          minHeight: "44px",
                          padding: "8px 12px",
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          background: "transparent",
                          color: "var(--tx)",
                          font: "inherit",
                          textAlign: "left",
                          cursor: "pointer",
                          display: "flex",
                          flexWrap: "wrap",
                          justifyContent: "space-between",
                          gap: "2px 12px",
                        }}
                      >
                        <strong style={{ fontSize: "14px" }}>{n?.t}</strong>
                        <span style={{ fontSize: "13px", color: "var(--mu)" }}>{n?.h}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {v.advB ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.adv} aria-expanded={v.advX} style={st.button}>
                      {v.advT}
                    </button>
                  </div>
                ) : null}
                <p role="status" style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                  {v.qMsg}
                </p>
              </div>
            ) : null}
          </section>
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <h4 style={st.h14}>Time away</h4>
            <div style={st.row}>
              <button type="button" onClick={v.away} style={st.button}>
                Return after seven days
              </button>
            </div>
            <h4 style={st.h14}>Your access</h4>
            <label style={st.fieldLabel}>
              What the access check answers
              <select value={v.acc} onChange={v.setAcc} id="acc1529" style={st.input}>
                <option value="ok">Signed in, one project</option>
                <option value="many">Signed in, two projects</option>
                <option value="out">Signed out</option>
                <option value="exp">Session ended</option>
                <option value="mem">No workspace membership</option>
                <option value="nop">No projects</option>
                <option value="link">Link to a project you cannot open</option>
                <option value="svc">Access service unavailable</option>
                <option value="off">Offline</option>
                <option value="mfa">Multi-factor sign-in needed (#1879)</option>
                <option value="cls">Session closed elsewhere (#1879)</option>
                <option value="idp">Identity check failed (#1879)</option>
                <option value="rev">{v.revL}</option>
              </select>
            </label>
            {v.openD ? (
              <>
                <div style={st.row}>
                  <button type="button" onClick={v.revoke} style={st.button}>
                    End access to PRJ-014
                  </button>
                </div>
                <h4 style={st.h14}>Your assignment</h4>
                <div role="group" aria-label="Your assignment" style={st.wrap8}>
                  {(v.asgs ?? []).map((o: Values, i0: number) => (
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
            <h4 style={st.h14}>Pilot</h4>
            <div style={st.row}>
              <button type="button" onClick={v.addr} style={st.button}>
                Open /marketplace by address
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
            <h3 style={st.h18}>RUN-2291 reopened</h3>
          </div>
          <p style={st.lead}>
            PRJ-014, MDL-0007 v1.3 and RUN-2291 opened as assigned. RUN-2292 was not loaded. This is a fixture; a mockup cannot prove that a
            run was reopened.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Show it in the page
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
            <h3 style={st.h18}>You have no assigned work here</h3>
          </div>
          <p style={st.lead}>PRJ-014 is open to you, and nothing in it is waiting on you. You can start an analysis.</p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              Show it in the page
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
            <h3 style={st.h18}>Checking your access</h3>
          </div>
          <p style={st.lead}>No project name, run or count is shown until the check finishes.</p>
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
            <h3 style={st.h18}>Your previous project is no longer available in this session</h3>
          </div>
          <p style={st.lead}>
            The project in your address was not returned by the latest check. Nothing from it is shown here, in your other tabs or when you
            press Back. No other project was opened in its place.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              Show it in the page
            </button>
          </div>
        </div>
      ) : null}
      {v.shut ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>{v.shT}</h3>
          </div>
          <p style={st.lead}>{v.shP}</p>
          {v.shB ? (
            <div>
              <button type="button" onClick={v.shutGo} style={st.buttonPrimaryBase}>
                {v.aB}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {v.is?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>Run RUN-2291 is not available in this session</h3>
          </div>
          <p style={st.lead}>
            The requested run was not replaced with another result. You can choose a run that is still available, or ask who assigned it.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Choose another run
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
            <h3 style={st.h18}>Your edits are kept</h3>
          </div>
          <p style={st.lead}>
            You cancelled the switch to PRJ-011. The assumptions you edited in PRJ-014 are unchanged and still not saved.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Return to the draft
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1529() {
  return <IssueScreen issue={1529} screen={Screen} context={Context} view={View} />;
}
