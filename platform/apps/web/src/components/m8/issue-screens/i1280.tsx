"use client";
// #1280 Model detail evidence from the register, with equal-weight disagreements
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1280.mjs";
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
        <div style={st.tinyNote}>/explore/models/[slug]</div>
        <h2 style={st.title}>Model evidence</h2>
        <p style={st.intro}>
          See what has been tested, what each result applies to, and what is still missing. Failed and passed results get the same space.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label="Model" value={v.mId} note={v.mName} />
          <Kpi label="Registered experiment" value={v.mExp} note="model-evidence-register.json, experiment.status" />
          <Kpi label="Registered studies" value={v.mStu} note="model-evidence-register.json, registeredStudies" />
          <Kpi label="Runs on this page" value="No" note="public_availability; separate from evidence" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.notLeg ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Choose a model</h3>
                </div>
                <div role="group" aria-label="Model" style={st.wrap8}>
                  {(v.models ?? []).map((o: Values, i0: number) => (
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
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What the repository records</h3>
                </div>
                <p style={st.text}>{v.mLead}</p>
                {v.hasEv ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))", gap: "12px" }}>
                    {(v.ev ?? []).map((e: Values, i0: number) => (
                      <div key={i0} style={st.box}>
                        <h4 style={{ margin: "0", fontSize: "14px", lineHeight: "1.35", overflowWrap: "anywhere" }}>{e?.t}</h4>
                        <button
                          type="button"
                          id={e?.id}
                          onClick={e?.leg}
                          aria-label={e?.aria}
                          style={{
                            alignSelf: "flex-start",
                            minHeight: "44px",
                            padding: "0 14px",
                            borderRadius: "99px",
                            border: "1px solid var(--control-border)",
                            background: "transparent",
                            color: "var(--tx)",
                            font: "inherit",
                            fontSize: "13px",
                            fontWeight: "700",
                            cursor: "pointer",
                            textDecoration: "underline",
                          }}
                        >
                          {e?.lab}
                        </button>
                        <dl style={st.factList}>
                          {(e?.d ?? []).map((d: Values, i2: number) => (
                            <div key={i2} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                        <a
                          href={e?.href}
                          target="_blank"
                          rel="noopener"
                          style={{ display: "inline-flex", alignItems: "center", minHeight: "44px", fontSize: "13px", fontWeight: "600" }}
                        >
                          Open the record
                          <span style={{ position: "absolute", clipPath: "inset(50%)", width: "1px", height: "1px", overflow: "hidden" }}>
                            {" "}
                            for {e?.t}
                          </span>
                        </a>
                      </div>
                    ))}
                  </div>
                ) : null}
                {v.noEv ? (
                  <div style={st.box}>
                    <h4 style={st.h14}>Nothing is recorded</h4>
                    <button
                      type="button"
                      id="ev1280-none"
                      onClick={v.noneLeg}
                      style={{
                        alignSelf: "flex-start",
                        minHeight: "44px",
                        padding: "0 14px",
                        borderRadius: "99px",
                        border: "1px solid var(--control-border)",
                        background: "transparent",
                        color: "var(--tx)",
                        font: "inherit",
                        fontSize: "13px",
                        fontWeight: "700",
                        cursor: "pointer",
                        textDecoration: "underline",
                      }}
                    >
                      Research specification
                    </button>
                    <p style={st.smallMuted}>
                      The register has no experiment and no study for this model. That says nothing about whether the idea works.
                    </p>
                  </div>
                ) : null}
                {v.dis ? (
                  <div style={st.box}>
                    <h4 style={st.h14}>These records disagree</h4>
                    <p style={st.smallMuted}>{v.disT}</p>
                    <p style={st.smallMuted}>
                      GeFi shows each outcome and does not combine them. Which one should govern is an open owner decision (#1227).
                    </p>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Two different facts</h3>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.box}>
                    <h4 style={st.h14}>Is there evidence?</h4>
                    <span
                      className={css.num}
                      style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                    >
                      {v.q1}
                    </span>
                    <p style={st.smallMuted}>
                      Comes from the evidence register. Missing evidence means nothing has been admitted, not that a check failed.
                    </p>
                  </div>
                  <div style={st.box}>
                    <h4 style={st.h14}>Can I run it here?</h4>
                    <span
                      className={css.num}
                      style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                    >
                      No. Not runnable on this page
                    </span>
                    <p style={st.smallMuted}>Comes from the page’s availability. It would stay the same if every check passed.</p>
                  </div>
                </div>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="r1280" style={st.buttonHeld}>
                    ⊘ Run this model
                  </button>
                </div>
                <p id="r1280" style={st.tinyMuted}>
                  Unavailable. This public page describes the model; it creates no run, trade or paper portfolio.
                </p>
              </section>
            </>
          ) : null}
          {v.leg ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What these labels mean</h3>
              </div>
              <p tabIndex={-1} id="leg1280" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5" }}>
                You came from <strong>{v.legFrom}</strong>. A label describes recorded evidence. It is not a rating.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.legBack} style={st.buttonPrimary}>
                  Back to {v.legFrom}
                </button>
              </div>
              <ul style={st.plainList}>
                {(v.labels ?? []).map((l: Values, i0: number) => (
                  <li
                    key={i0}
                    style={{
                      border: `1px solid ${l?.bd}`,
                      borderRadius: "8px",
                      padding: "10px 12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                    }}
                  >
                    <strong style={{ fontSize: "14px" }}>{l?.t}</strong>
                    <span style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>{l?.m}</span>
                    {l?.on ? (
                      <span style={{ fontSize: "12px", fontWeight: "600", color: "var(--prit)" }}>The label you followed</span>
                    ) : null}
                  </li>
                ))}
              </ul>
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
            <h3 style={st.h18}>Evidence labels</h3>
          </div>
          <p style={st.lead}>
            The legend opens with the label you followed highlighted. Back returns you to the same model and the same label.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to the model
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
            <h3 style={st.h18}>Nothing is recorded for GeFi Copilot</h3>
          </div>
          <p style={st.lead}>
            The register has no experiment and no study for GF-M76, so its label is Research specification. That says nothing about whether
            it works. It also cannot run here, which is a separate fact.
          </p>
          <div>
            <button type="button" onClick={v.toNone} style={st.buttonPrimaryBase}>
              See this model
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
            <h3 style={st.h18}>Evidence from the register</h3>
          </div>
          <p style={st.lead}>
            Server-rendered from model-evidence-register.json at build; a skeleton row shows only while the page streams. No status is shown
            until the row is read.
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
            <h3 style={st.h18}>Record not public</h3>
          </div>
          <p style={st.lead}>
            The linked study record is not published on this site. The label is still shown from the register; ask through the model&apos;s
            issue for access.
          </p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to model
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
            <h3 style={st.h18}>A newer register may exist</h3>
          </div>
          <p style={st.lead}>This page shows the register from its last build. A result added since then appears after the next build.</p>
        </div>
      ) : null}
      {v.is?.recovery ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ↺
            </span>
            <h3 style={st.h18}>Evidence not loaded</h3>
          </div>
          <p style={st.lead}>The register row could not be read, so no result is shown. This is not the same as having no evidence.</p>
          <div>
            <button type="button" onClick={v.go?.primary} style={st.buttonPrimaryBase}>
              Back to the model
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1280() {
  return <IssueScreen issue={1280} screen={Screen} context={Context} view={View} light />;
}
