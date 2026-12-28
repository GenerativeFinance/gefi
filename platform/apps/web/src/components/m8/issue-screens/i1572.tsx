"use client";
// #1572 Submission and award timeline
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Fragment } from "react";
import { Screen } from "@/lib/m8/issue-screens/i1572.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · PRJ-023</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>{v.hdN ? "/funding/applications" : "/funding/applications/APP-0017/timeline (proposed)"}</div>
        <h2 style={st.title}>{v.hdN ? "Nothing to show here" : "Application APP-0017 (demo) after it left GeFi"}</h2>
        {v.hdN ? (
          <p style={st.intro}>This person has no access.</p>
        ) : (
          <p style={st.intro}>
            Project PRJ-023, Coastal Flood Study (demo). People submitted outside GeFi and recorded here what the funder answered. POL-FUND
            r3 does not allow recording submissions or awards outside this demo, so everything here is a simulation.
          </p>
        )}
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.k1l} value={v.k1} note={v.k1s} />
          <Kpi label="Requested" value={v.k2} note={v.k2s} />
          <Kpi label="Cash received" value={v.k3} note={v.k3s} />
          <Kpi label="Waiting for a second person" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.jpN ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing to show here</h3>
                <span style={st.pill}>Not in the product yet</span>
              </div>
              <p id="jp1572" tabIndex={-1} role="status" style={st.answer}>
                There is nothing to show here for J. Park.
              </p>
              <p style={st.smallMuted}>
                A read-only member can see a grant application only if access to it is given separately. J. Park was not given it. A.
                Okafor, the owner, decides who has access.
              </p>
            </section>
          ) : null}
          {v.jpY ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What you can see</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <p id="jp1572" tabIndex={-1} role="status" style={st.answer}>
                The dates of what happened outside GeFi for application APP-0017.
              </p>
              <ol style={st.plainList}>
                {(v.jl ?? []).map((x: Values, i0: number) => (
                  <li
                    key={i0}
                    style={{
                      borderTop: "1px solid var(--ln)",
                      paddingTop: "8px",
                      fontSize: "14px",
                      lineHeight: "1.5",
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      gap: "2px 16px",
                    }}
                  >
                    <strong>{x?.a}</strong>
                    <span className={css.num} style={st.muted}>
                      {x?.b}
                    </span>
                  </li>
                ))}
              </ol>
              <p style={st.smallMuted}>
                J. Park was given access to this application separately. A read-only member can see a grant application only that way. What
                the access shows is still open: this page proposes dates only, without amounts, references or documents.
              </p>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What has the funder confirmed, and who acts next?</h3>
                  <span style={st.pill}>15 Dec 2026, 11:00 UTC. {v.srcT}</span>
                </div>
                <p id="hd1572" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                  {(v.nx ?? []).map((x: Values, i0: number) => (
                    <li key={i0} style={{ fontSize: "15px", lineHeight: "1.5" }}>
                      <strong>
                        {x?.n}: {x?.w}
                      </strong>{" "}
                      {x?.t}
                    </li>
                  ))}
                </ol>
                <p style={st.text}>{v.hP}</p>
                {(v.trk ?? []).map((t: Values, i0: number) => (
                  <Fragment key={i0}>
                    <h4 style={st.h14}>{t?.t}</h4>
                    <ol
                      aria-label={t?.t}
                      style={{
                        listStyle: "none",
                        margin: "0",
                        padding: "0",
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                        gap: "8px",
                      }}
                    >
                      {(t?.cells ?? []).map((x: Values, i2: number) => (
                        <li
                          key={i2}
                          style={{
                            border: `1px solid ${x?.bd}`,
                            borderTop: `4px solid ${x?.bd}`,
                            borderRadius: "8px",
                            padding: "10px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                            fontSize: "13px",
                            lineHeight: "1.45",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <strong>{x?.a}</strong>
                          <span className={css.num}>{x?.b}</span>
                          <span style={st.muted}>{x?.c}</span>
                        </li>
                      ))}
                    </ol>
                  </Fragment>
                ))}
              </section>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Waiting for a second person: {v.ckT}</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  {v.ckY ? (
                    <>
                      <p style={st.smallMuted}>
                        A paper acknowledgment came late. M. Haddad compares it with the record. The answer does not change the award.
                      </p>
                      <dl style={st.factList}>
                        {(v.ckD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {v.aC?.no ? (
                        <>
                          <p style={st.small}>{v.aC?.t}</p>
                          <div style={st.row}>
                            <button type="button" onClick={v.aC?.sw} style={st.button}>
                              {v.aC?.b}
                            </button>
                          </div>
                        </>
                      ) : null}
                      {v.aC?.may ? (
                        <>
                          <label style={st.fieldLabel}>
                            Reference on the paper
                            <input
                              type="text"
                              id="ref1572"
                              value={v.ref}
                              onChange={v.setRef}
                              aria-invalid={v.inv?.err?.ref}
                              aria-describedby="e-ref1572"
                              style={st.input}
                            />
                          </label>
                          {v.err?.ref ? (
                            <p
                              role="alert"
                              id="e-ref1572"
                              style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                            >
                              {v.err?.ref}
                            </p>
                          ) : null}
                          <label style={st.fieldLabel}>
                            Package on the paper
                            <select
                              value={v.pkg}
                              onChange={v.setPkg}
                              id="pkg1572"
                              aria-invalid={v.inv?.err?.pkg}
                              aria-describedby="e-pkg1572"
                              style={st.input}
                            >
                              <option value="1">Revision 1</option>
                              <option value="2">Revision 2</option>
                              <option value="none">Not stated</option>
                            </select>
                          </label>
                          {v.err?.pkg ? (
                            <p
                              role="alert"
                              id="e-pkg1572"
                              style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                            >
                              {v.err?.pkg}
                            </p>
                          ) : null}
                          <p style={st.tinyMutedText}>
                            Both are filled in as A. Okafor logged them. Change them if the paper shows something else. A paper that names
                            no package cannot agree.
                          </p>
                          <label style={st.fieldLabel}>
                            Does it agree with the record?
                            <select
                              value={v.ans}
                              onChange={v.setAns}
                              id="ans1572"
                              aria-invalid={v.inv?.err?.ans}
                              aria-describedby="e-ans1572"
                              style={st.input}
                            >
                              <option value="">Choose</option>
                              <option value="yes">It agrees</option>
                              <option value="no">It differs</option>
                            </select>
                          </label>
                          {v.err?.ans ? (
                            <p
                              role="alert"
                              id="e-ans1572"
                              style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                            >
                              {v.err?.ans}
                            </p>
                          ) : null}
                          {v.disY ? (
                            <>
                              <label style={st.fieldStack}>
                                What differs?
                                <textarea
                                  id="dis1572"
                                  rows={2}
                                  maxLength={2000}
                                  value={v.dis}
                                  onChange={v.setDis}
                                  aria-invalid={v.inv?.err?.dis}
                                  aria-describedby="e-dis1572"
                                  style={st.textarea}
                                />
                              </label>
                              {v.err?.dis ? (
                                <p
                                  role="alert"
                                  id="e-dis1572"
                                  style={{
                                    margin: "0",
                                    overflowWrap: "anywhere",
                                    fontSize: "13px",
                                    lineHeight: "1.5",
                                    color: "var(--bad)",
                                  }}
                                >
                                  {v.err?.dis}
                                </p>
                              ) : null}
                            </>
                          ) : null}
                        </>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" onClick={v.ckGo} style={st.buttonPrimary}>
                          Record this check
                        </button>
                      </div>
                    </>
                  ) : null}
                  {v.ckN ? <p style={st.small}>{v.ckN}</p> : null}
                  {v.mck ? (
                    <p id="mck1572" tabIndex={-1} role="status" style={st.callout}>
                      {v.mck}
                    </p>
                  ) : null}
                  {v.ckX ? <p style={st.small}>{v.ckX}</p> : null}
                  <p style={st.tinyMutedText}>
                    Of the records from outside GeFi, only an acknowledgment needs a check by a second person, because it settles whether
                    the funder has our package. The others have one recorder in this proposal.
                  </p>
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Awarded, requested and received</h3>
                    <span style={st.pill}>{v.srcT}</span>
                  </div>
                  <div role="img" aria-label={v.awAlt} style={st.stack8}>
                    {(v.bars ?? []).map((b: Values, i0: number) => (
                      <div key={i0} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <div style={st.pairRow}>
                          <span>{b?.l}</span>
                          <strong className={css.num}>{b?.v}</strong>
                        </div>
                        <div style={{ height: "14px", borderRadius: "4px", background: "var(--bg)", border: "1px solid var(--ln)" }}>
                          <div
                            style={{
                              height: "14px",
                              boxSizing: "border-box",
                              width: b?.w,
                              border: b?.b,
                              background: b?.f,
                              borderRadius: "4px",
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <dl style={st.factList}>
                    {(v.awD ?? []).map((d: Values, i0: number) => (
                      <div key={i0} style={st.factRow}>
                        <dt style={st.factLabel}>{d?.k}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {d?.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {v.dsY ? (
                    <div
                      id="ds1572"
                      tabIndex={-1}
                      role="group"
                      aria-label="Two letters, two amounts"
                      style={{
                        border: "1px solid var(--bad)",
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                      }}
                    >
                      <h4 style={st.h14}>Two letters, two amounts</h4>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <div
                          style={{
                            border: "1px solid var(--ln)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={st.tinyNote}>On record</span>
                          <strong className={css.num} style={{ fontSize: "18px" }}>
                            {v.ds1}
                          </strong>
                          <span style={{ fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>{v.ds1s}</span>
                        </div>
                        <div
                          style={{
                            border: "1px solid var(--ln)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={st.tinyNote}>Later letter</span>
                          <strong className={css.num} style={{ fontSize: "18px" }}>
                            {v.ds2}
                          </strong>
                          <span style={{ fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>{v.ds2s}</span>
                        </div>
                      </div>
                      <p style={st.small}>
                        M. Haddad has to get a written explanation from the funder, outside GeFi. Recording how the dispute ends is not
                        built, so every further letter is refused.
                      </p>
                    </div>
                  ) : null}
                  {v.ltY ? (
                    <>
                      <h4 style={st.h14}>Record a later funder letter (simulated)</h4>
                      <div id="ltp1572" tabIndex={-1} style={st.stack8}>
                        <div role="group" aria-label="Later funder letter" style={st.wrap8}>
                          {(v.lts ?? []).map((o: Values, i0: number) => (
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
                        {v.err?.lt ? (
                          <p
                            role="alert"
                            id="e-lt1572"
                            style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                          >
                            {v.err?.lt}
                          </p>
                        ) : null}
                      </div>
                      {v.aL?.no ? (
                        <>
                          <p style={st.small}>{v.aL?.t}</p>
                          <div style={st.row}>
                            <button type="button" onClick={v.aL?.sw} style={st.button}>
                              {v.aL?.b}
                            </button>
                          </div>
                        </>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" onClick={v.ltGo} id="mlb1572" style={st.buttonPrimary}>
                          Record this letter
                        </button>
                      </div>
                    </>
                  ) : null}
                  {v.mlt ? (
                    <p id="mlt1572" tabIndex={-1} role="status" style={st.callout}>
                      {v.mlt}
                    </p>
                  ) : null}
                  <p style={st.tinyMutedText}>This is the money of PRJ-023, Coastal Flood Study (demo). It is not part of PRJ-014.</p>
                </section>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What happened, in order</h3>
                  <span style={st.pill}>Demo data. History proposed</span>
                </div>
                <p style={st.smallMuted}>{v.clT}</p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Show the record as it stood
                    <select value={v.at} onChange={v.setAt} id="at1572" style={st.input}>
                      <option value="now">Now, 15 Dec 2026</option>
                      <option value="2026-09-24T13:30:00Z">24 Sep 2026, exported</option>
                      <option value="2026-09-24T14:25:00Z">24 Sep 2026, submitted</option>
                      <option value="2026-09-25T09:10:00Z">25 Sep 2026, checked</option>
                      <option value="2026-10-14T16:10:00Z">14 Oct 2026, returned</option>
                      <option value="2026-10-26T14:00:00Z">26 Oct 2026, new package</option>
                      <option value="2026-10-27T15:00:00Z">27 Oct 2026, package reviewed</option>
                      <option value="2026-10-28T13:00:00Z">28 Oct 2026, exported again</option>
                      <option value="2026-10-28T14:10:00Z">28 Oct 2026, resubmitted</option>
                      <option value="2026-10-29T09:30:00Z">29 Oct 2026, checked</option>
                      <option value="2026-12-02T10:00:00Z">2 Dec 2026, award</option>
                      <option value="2026-12-11T15:00:00Z">11 Dec 2026, late paper arrived</option>
                    </select>
                  </label>
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.ppP} onClick={v.ppF} style={st.choice}>
                      {v.ppT}
                    </button>
                  </div>
                </div>
                {v.pvY ? (
                  <>
                    <p
                      id="pv1572"
                      tabIndex={-1}
                      role="status"
                      style={{
                        margin: "0",
                        fontSize: "14px",
                        lineHeight: "1.5",
                        color: "var(--tx)",
                        fontWeight: "400",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.pvT}
                    </p>
                    <p style={st.tinyMutedText}>This is a look back. The figures at the top stay those of today.</p>
                  </>
                ) : null}
                {v.noR ? <p style={st.text}>{v.noR}</p> : null}
                <ul style={st.plainList}>
                  {(v.rows ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{r?.t}</span>
                            <span style={st.tinyMutedAny}>{r?.s}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: r?.col }}>{r?.st}</span>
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
                <p style={st.smallMuted}>{v.chT}</p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Practise with a copy</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p style={st.smallMuted}>
                  A copy of APP-0017 as it stood on 24 Sep 2026, 13:30 UTC: package revision 1 is exported and nothing is submitted. Nothing
                  here touches the kept history.
                </p>
                <p id="pr1572" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.pT} {v.pN}
                </p>
                <div role="group" aria-label="Practice step" style={st.wrap8}>
                  {(v.pss ?? []).map((o: Values, i0: number) => (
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
                {v.pB ? <p style={st.small}>{v.pB}</p> : null}
                {v.aP?.no ? (
                  <>
                    <p style={st.small}>{v.aP?.t}</p>
                    <div style={st.row}>
                      <button type="button" onClick={v.aP?.sw} style={st.button}>
                        {v.aP?.b}
                      </button>
                    </div>
                  </>
                ) : null}
                {v.st?.visit && v.pO ? (
                  <>
                    <p style={st.smallMuted}>
                      A person opens the portal in their own browser. This is the whole address: <strong>{v.addr}</strong>. It carries no
                      project data, login, filled-in field or attachment. The button only records the visit.
                    </p>
                    <div style={st.row}>
                      <button type="button" onClick={v.vGo} style={st.buttonPrimary}>
                        Record the visit
                      </button>
                      <button type="button" onClick={v.vBad} style={st.button}>
                        Try it with ?project=PRJ-023 added
                      </button>
                    </div>
                  </>
                ) : null}
                {v.st?.submit && v.pO ? (
                  <>
                    {v.aP?.may ? (
                      <>
                        <label style={st.fieldLabel}>
                          Reference from the portal
                          <input
                            type="text"
                            id="pref1572"
                            value={v.pref}
                            onChange={v.setPref}
                            aria-invalid={v.inv?.err?.pref}
                            aria-describedby="e-pref1572"
                            style={st.input}
                          />
                        </label>
                        {v.err?.pref ? (
                          <p
                            role="alert"
                            id="e-pref1572"
                            style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                          >
                            {v.err?.pref}
                          </p>
                        ) : null}
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                            gap: "12px",
                            alignItems: "start",
                          }}
                        >
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                            <label style={st.fieldLabel}>
                              Date on the confirmation
                              <input
                                type="date"
                                id="pd1572"
                                value={v.pd}
                                onChange={v.setPd}
                                aria-invalid={v.inv?.err?.pd}
                                aria-describedby="e-pd1572"
                                style={st.input}
                              />
                            </label>
                            {v.err?.pd ? (
                              <p
                                role="alert"
                                id="e-pd1572"
                                style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                              >
                                {v.err?.pd}
                              </p>
                            ) : null}
                            <p style={st.tinyMutedText}>{v.pdW}</p>
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                            <label style={st.fieldLabel}>
                              Time, 24 hours
                              <input
                                type="text"
                                id="pt1572"
                                value={v.pt}
                                onChange={v.setPt}
                                aria-invalid={v.inv?.err?.pt}
                                aria-describedby="e-pt1572"
                                style={st.input}
                              />
                            </label>
                            {v.err?.pt ? (
                              <p
                                role="alert"
                                id="e-pt1572"
                                style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                              >
                                {v.err?.pt}
                              </p>
                            ) : null}
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                            <label style={st.fieldLabel}>
                              Time zone
                              <select
                                value={v.pz}
                                onChange={v.setPz}
                                id="pz1572"
                                aria-invalid={v.inv?.err?.pz}
                                aria-describedby="e-pz1572"
                                style={st.input}
                              >
                                <option value="">Choose</option>
                                <option value="America/New_York">New York</option>
                                <option value="Europe/Brussels">Brussels</option>
                                <option value="UTC">UTC</option>
                              </select>
                            </label>
                            {v.err?.pz ? (
                              <p
                                role="alert"
                                id="e-pz1572"
                                style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                              >
                                {v.err?.pz}
                              </p>
                            ) : null}
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                            <label style={st.fieldLabel}>
                              Package
                              <select
                                value={v.pp}
                                onChange={v.setPp}
                                id="pp1572"
                                aria-invalid={v.inv?.err?.pp}
                                aria-describedby="e-pp1572"
                                style={st.input}
                              >
                                <option value="1">Revision 1</option>
                                <option value="2">Revision 2, not exported yet</option>
                              </select>
                            </label>
                            {v.err?.pp ? (
                              <p
                                role="alert"
                                id="e-pp1572"
                                style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                              >
                                {v.err?.pp}
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <dl style={st.factList}>
                          {(v.pdE ?? []).map((d: Values, i0: number) => (
                            <div key={i0} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.sGo} style={st.buttonPrimary}>
                        Record the submission
                      </button>
                      {v.aP?.may ? (
                        <button type="button" onClick={v.sDm} style={st.button}>
                          Use the demo values
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : null}
                {v.st?.check && v.pO ? (
                  <>
                    <p style={st.smallMuted}>{v.cR}</p>
                    {v.aP?.may ? (
                      <>
                        <div id="cdp1572" tabIndex={-1} style={st.stack8}>
                          <div role="group" aria-label="Document to check" style={st.wrap8}>
                            {(v.cds ?? []).map((o: Values, i0: number) => (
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
                          {v.err?.cd ? (
                            <p
                              role="alert"
                              id="e-cd1572"
                              style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                            >
                              {v.err?.cd}
                            </p>
                          ) : null}
                        </div>
                        <label style={st.fieldLabel}>
                          Reference on the acknowledgment
                          <input
                            type="text"
                            id="cr1572"
                            value={v.cr}
                            onChange={v.setCr}
                            aria-invalid={v.inv?.err?.cr}
                            aria-describedby="e-cr1572"
                            style={st.input}
                          />
                        </label>
                        {v.err?.cr ? (
                          <p
                            role="alert"
                            id="e-cr1572"
                            style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                          >
                            {v.err?.cr}
                          </p>
                        ) : null}
                        <label style={st.fieldLabel}>
                          Package on the acknowledgment
                          <select
                            value={v.cpk}
                            onChange={v.setCpk}
                            id="cpk1572"
                            aria-invalid={v.inv?.err?.cpk}
                            aria-describedby="e-cpk1572"
                            style={st.input}
                          >
                            <option value="">Choose</option>
                            <option value="1">Revision 1</option>
                            <option value="2">Revision 2</option>
                            <option value="none">Not stated</option>
                          </select>
                        </label>
                        {v.err?.cpk ? (
                          <p
                            role="alert"
                            id="e-cpk1572"
                            style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                          >
                            {v.err?.cpk}
                          </p>
                        ) : null}
                        <label style={st.fieldLabel}>
                          Does the acknowledgment agree?
                          <select
                            value={v.ca}
                            onChange={v.setCa}
                            id="ca1572"
                            aria-invalid={v.inv?.err?.ca}
                            aria-describedby="e-ca1572"
                            style={st.input}
                          >
                            <option value="">Choose</option>
                            <option value="yes">It agrees</option>
                            <option value="no">It differs</option>
                          </select>
                        </label>
                        {v.err?.ca ? (
                          <p
                            role="alert"
                            id="e-ca1572"
                            style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                          >
                            {v.err?.ca}
                          </p>
                        ) : null}
                        {v.cxY ? (
                          <>
                            <label style={st.fieldStack}>
                              What differs on it?
                              <textarea
                                id="cx1572"
                                rows={2}
                                maxLength={2000}
                                value={v.cx}
                                onChange={v.setCx}
                                aria-invalid={v.inv?.err?.cx}
                                aria-describedby="e-cx1572"
                                style={st.textarea}
                              />
                            </label>
                            {v.err?.cx ? (
                              <p
                                role="alert"
                                id="e-cx1572"
                                style={{ margin: "0", overflowWrap: "anywhere", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" }}
                              >
                                {v.err?.cx}
                              </p>
                            ) : null}
                          </>
                        ) : null}
                      </>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.cGo} style={st.buttonPrimary}>
                        Record the check
                      </button>
                      {v.aP?.may ? (
                        <button type="button" onClick={v.cOk} style={st.button}>
                          Use a receipt that agrees
                        </button>
                      ) : null}
                      {v.aP?.may ? (
                        <button type="button" onClick={v.cNo} style={st.button}>
                          Use a receipt with swapped digits
                        </button>
                      ) : null}
                    </div>
                  </>
                ) : null}
                {v.st?.answer ? (
                  <>
                    <label style={st.fieldLabel}>
                      What did the funder answer?
                      <select value={v.ak} onChange={v.setAk} id="ak1572" style={st.input}>
                        <option value="returned_for_changes">Returned for changes</option>
                        <option value="declined">Declined</option>
                        <option value="withdrawn">Withdrawn, confirmed by the funder</option>
                        <option value="award_recorded">Conditional award of USD 55,000</option>
                      </select>
                    </label>
                    {v.pO ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.aGo} style={st.buttonPrimary}>
                          Record the answer
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {v.mpr ? (
                  <p id="mpr1572" tabIndex={-1} role="status" style={st.callout}>
                    {v.mpr}
                  </p>
                ) : null}
                {v.pvR ? (
                  <>
                    <h4 style={st.h14}>Saved in the practice copy</h4>
                    <ul style={st.plainList}>
                      {(v.prw ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.disclosure}>
                          <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                            <span style={st.disclosureText}>
                              <span style={st.stackMin}>
                                <span style={st.strong14}>{r?.t}</span>
                                <span style={st.tinyMutedAny}>{r?.s}</span>
                              </span>
                              <span style={{ fontSize: "13px", fontWeight: "600", color: r?.col }}>{r?.st}</span>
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
                  </>
                ) : null}
                <div style={st.row}>
                  <button type="button" onClick={v.pRs} style={st.button}>
                    Start the practice again
                  </button>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Hard cases</h3>
                  <span style={st.pill}>Tried here, proposed rules</span>
                </div>
                <p style={st.smallMuted}>Each one is tried on a copy of the kept history, without your changes. Nothing is recorded.</p>
                <div role="group" aria-label="Hard case" style={st.wrap8}>
                  {(v.hcs ?? []).map((o: Values, i0: number) => (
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
                <p id="hc1572" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.hcH}
                </p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>What was tried</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("34%")}>
                          Tried
                        </th>
                        <th scope="col" style={st.columnHead("22%")}>
                          Result
                        </th>
                        <th scope="col" style={st.columnHead("44%")}>
                          Why, and who acts
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.hcR ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>What was tried</div>
                    <ul style={st.plainList}>
                      {(v.hcR ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Result</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Why, and who acts</dt>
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
              </section>
            </>
          ) : null}
          <div style={st.columns}>
            {v.ok ? (
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Not available in GeFi</h3>
                  <span style={st.pill}>Unavailable</span>
                </div>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="ha1572" style={st.buttonHeld}>
                    ⊘ Send the application
                  </button>
                </div>
                <p id="ha1572" style={st.tinyMuted}>
                  Sending is switched off for everyone. In this proposal GeFi exports a file and a person submits it outside.
                </p>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hb1572" style={st.buttonHeld}>
                    ⊘ Open or fill in the portal
                  </button>
                </div>
                <p id="hb1572" style={st.tinyMuted}>
                  The list of approved portals does not exist yet. No field is ever filled in from here.
                </p>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hc21572" style={st.buttonHeld}>
                    ⊘ Notify the funder
                  </button>
                </div>
                <p id="hc21572" style={st.tinyMuted}>
                  No message leaves GeFi.
                </p>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hd21572" style={st.buttonHeld}>
                    ⊘ Accept or sign the terms
                  </button>
                </div>
                <p id="hd21572" style={st.tinyMuted}>
                  The institution does this outside GeFi. The page only names the document.
                </p>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="he1572" style={st.buttonHeld}>
                    ⊘ Request or record a payment
                  </button>
                </div>
                <p id="he1572" style={st.tinyMuted}>
                  Payments are switched off for everyone. An award never adds to the cash the project can use.
                </p>
              </section>
            ) : null}
            <div style={st.stack16min}>
              {v.ok ? (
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
                          <strong>Dates, references, documents, awards and conditions</strong>
                          <br />
                          occurredAt, recordedAt, sourceTimeZone, externalReference, evidenceDigest, amount, restrictions,
                          outstandingConditions, acceptedTermsDigest
                          <br />
                          <span style={st.muted}>
                            Demo data. Rules from funding-workflow.ts in open pull request #1896, revision 6bab03412, checked on 24 Dec
                            2026. Not on main.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Status and who acts next</strong>
                          <br />
                          state, stage, next
                          <br />
                          <span style={st.muted}>Same pull request. The order of people is proposed on this page.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>One history per application, line order, two people at once</strong>
                          <br />
                          sequence, previous, expected lines
                          <br />
                          <span style={st.muted}>
                            Open pull request #1986, revision 99eea88a7, checked on 24 Dec 2026. Not on main. The fingerprints here are demo
                            labels, not a security seal.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Paper that has arrived and waits for a check</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed on this page only. The pull requests have no such record.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Who may record what, who may open a document, the short view of J. Park</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed. The pull requests ask for a second person only for the acknowledgment.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>A late paper that differs stays open, a submission cannot be earlier than its export</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Proposed on this page only. The same holds for the rule that a paper naming no package cannot agree.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Change in cash</strong>
                          <br />
                          cashAvailableChangeMinor
                          <br />
                          <span style={st.muted}>Always zero in pull request #1896, also after a confirmed award.</span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
              <section aria-label="Demo conditions" style={st.dashedPanel}>
                <h4 style={st.h14}>Demo conditions</h4>
                <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
                <label style={st.fieldLabel}>
                  Viewing as
                  <select value={v.who} onChange={v.setWho} id="who1572" style={st.input}>
                    <option value="M-Haddad">M. Haddad, reviewer</option>
                    <option value="A-Okafor">A. Okafor, treasurer, owner and project lead</option>
                    <option value="R-Lindqvist">R. Lindqvist, analyst</option>
                    <option value="J-Park">J. Park, read-only</option>
                  </select>
                </label>
                {v.jp ? (
                  <label style={st.checkRow}>
                    <input type="checkbox" checked={!!v.ja} onChange={v.setJa} style={st.checkbox} />
                    J. Park was given access to this application separately
                  </label>
                ) : null}
              </section>
              {v.ok ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? (
                    <p style={st.smallMuted}>Nothing yet. Records made on this page, practice included, are listed here.</p>
                  ) : null}
                  <ul style={st.bulletList}>
                    {(v.log ?? []).map((l: Values, i0: number) => (
                      <li key={i0} className={css.num} style={st.anywhere}>
                        {l?.t}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>{v.tb?.next?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.next?.p}</p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              {v.tb?.next?.b}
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
            <h3 style={st.h18}>{v.tb?.empty?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.empty?.p}</p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              {v.tb?.empty?.b}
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
            <h3 style={st.h18}>Loading the history</h3>
          </div>
          <p style={st.lead}>No amount is shown until the whole history has loaded and its lines are checked.</p>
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
            <h3 style={st.h18}>There is nothing to show for J. Park</h3>
          </div>
          <p style={st.lead}>
            A read-only member can see a grant application only if access to it is given separately. J. Park was not given it. A. Okafor,
            the owner, decides who has access. No back end checks this rule yet.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              See it as J. Park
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
            <h3 style={st.h18}>{v.tb?.stale?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.stale?.p}</p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              {v.tb?.stale?.b}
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
            <h3 style={st.h18}>{v.tb?.recovery?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.recovery?.p}</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              {v.tb?.recovery?.b}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1572() {
  return <IssueScreen issue={1572} screen={Screen} context={Context} view={View} />;
}
