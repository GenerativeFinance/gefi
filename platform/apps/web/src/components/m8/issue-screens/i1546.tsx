"use client";
// #1546 External model contribution and review
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1546.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · PRJ-014</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/marketplace/submissions</div>
        <h2 style={st.title}>Receivables adapter</h2>
        <p style={st.intro}>
          A developer has sent a model add-on. Whether it works, may be used and will be looked after are three separate questions.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label={<>{v.kV} checks decided</>} value={v.kC} note={v.kCs} />
          <Kpi label="Can it be accepted?" value={v.kO} note={v.kOs} />
          <Kpi label="Support until" value="31 Dec 2027" note="backup maintainer named" />
          <Kpi label="New models" value="On hold" note="to 14 Mar 2027, then a review" />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <p
            style={{
              margin: "0",
              border: "1px solid var(--wa)",
              borderRadius: "8px",
              padding: "10px 14px",
              fontSize: "14px",
              lineHeight: "1.5",
            }}
          >
            <strong>Rehearsal.</strong> The catalogue hold runs to 14 March 2027. The review then lifts or extends it. People, builds and
            results here are fictional.
          </p>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Can {v.vn} be accepted for restricted use?</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <p id="out1546" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.oT}
            </p>
            {v.hasY ? (
              <ul style={st.plainList}>
                {(v.why ?? []).map((r: Values, i0: number) => (
                  <li
                    key={i0}
                    style={{
                      borderLeft: "3px solid var(--wa)",
                      paddingLeft: "10px",
                      fontSize: "14px",
                      lineHeight: "1.5",
                      overflowWrap: "anywhere",
                    }}
                  >
                    <strong>{r?.t}</strong> {r?.d}
                  </li>
                ))}
              </ul>
            ) : null}
            <p style={st.text}>{v.oP}</p>
            <label style={st.checkRow}>
              <input type="checkbox" checked={!!v.lift} onChange={v.liftF} style={st.checkbox} />
              What if the hold were lifted?
            </label>
            <label style={st.fieldLabel}>
              Acting as
              <select value={v.who} onChange={v.setWho} id="who1546" style={st.input}>
                <option value="RR">C. Duarte, rights reviewer</option>
                <option value="VA">M. Haddad, validator</option>
                <option value="RA">I. Fischer, release authority</option>
                <option value="AU">Contributor-17, author</option>
                <option value="SP">A. Okafor, sponsor</option>
                <option value="JP">J. Park, can only read</option>
              </select>
            </label>
            {v.jM ? (
              <p id="jm1546" tabIndex={-1} role="status" style={st.callout}>
                {v.jM}
              </p>
            ) : null}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.box}>
                <h4 style={st.h14}>1. Does it work?</h4>
                <p id="jq1546" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.qT}
                </p>
                <p
                  style={{
                    margin: "0",
                    fontSize: "14px",
                    lineHeight: "1.5",
                    color: "var(--tx)",
                    overflowWrap: "anywhere",
                    fontWeight: "600",
                  }}
                >
                  {v.qF}
                </p>
                <dl style={st.factList}>
                  {(v.qd ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                {v.qB ? (
                  <>
                    <label style={st.fieldLabel}>
                      Checks and test
                      <select
                        value={v.qv}
                        onChange={v.setQv}
                        id="qv1546"
                        aria-invalid={v.inv?.rEqv}
                        aria-describedby="e-qv1546"
                        style={st.input}
                      >
                        <option value="">Not decided</option>
                        <option value="yes">Accept</option>
                        <option value="no">Refuse</option>
                      </select>
                    </label>
                    {v.rEqv ? (
                      <p role="alert" id="e-qv1546" style={st.fieldError}>
                        {v.rEqv}
                      </p>
                    ) : null}
                    <label style={st.fieldLabel}>
                      Reason for the checks
                      <input
                        type="text"
                        id="qr1546"
                        value={v.qr}
                        onChange={v.setQr}
                        aria-invalid={v.inv?.rEqr}
                        aria-describedby="e-qr1546"
                        style={st.input}
                      />
                    </label>
                    {v.rEqr ? (
                      <p role="alert" id="e-qr1546" style={st.fieldError}>
                        {v.rEqr}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.qGo} style={st.button}>
                        Record the checks and test
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
              <div style={st.box}>
                <h4 style={st.h14}>2. May it be used?</h4>
                <p id="jr1546" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.rT}
                </p>
                <dl style={st.factList}>
                  {(v.rd ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                {v.rF ? (
                  <>
                    {v.rN ? (
                      <>
                        <label style={st.fieldLabel}>
                          Owners
                          <select
                            value={v.own}
                            onChange={v.setOwn}
                            id="ow1546"
                            aria-invalid={v.inv?.rEown}
                            aria-describedby="e-ow1546"
                            style={st.input}
                          >
                            <option value="">Not decided</option>
                            <option value="yes">Confirmed</option>
                            <option value="no">Not confirmed</option>
                          </select>
                        </label>
                        {v.rEown ? (
                          <p role="alert" id="e-ow1546" style={st.fieldError}>
                            {v.rEown}
                          </p>
                        ) : null}
                        <label style={st.fieldLabel}>
                          Licences of its parts
                          <select
                            value={v.pl}
                            onChange={v.setPl}
                            id="pl1546"
                            aria-invalid={v.inv?.rEpl}
                            aria-describedby="e-pl1546"
                            style={st.input}
                          >
                            <option value="">Not decided</option>
                            <option value="yes">Confirmed</option>
                            <option value="no">Not confirmed</option>
                          </select>
                        </label>
                        {v.rEpl ? (
                          <p role="alert" id="e-pl1546" style={st.fieldError}>
                            {v.rEpl}
                          </p>
                        ) : null}
                      </>
                    ) : null}
                    <label style={st.fieldLabel}>
                      Data made from DS-031
                      <select
                        value={v.lic}
                        onChange={v.setLic}
                        id="lic1546"
                        aria-invalid={v.inv?.rElic}
                        aria-describedby="e-lic1546"
                        style={st.input}
                      >
                        <option value="">Not decided</option>
                        <option value="yes">Allowed, for synthetic evaluation only</option>
                        <option value="no">Not allowed</option>
                      </select>
                    </label>
                    {v.rElic ? (
                      <p role="alert" id="e-lic1546" style={st.fieldError}>
                        {v.rElic}
                      </p>
                    ) : null}
                    <label style={st.fieldLabel}>
                      Passing that data on
                      <select
                        value={v.red}
                        onChange={v.setRed}
                        id="red1546"
                        aria-invalid={v.inv?.rEred}
                        aria-describedby="e-red1546"
                        style={st.input}
                      >
                        <option value="">Not decided</option>
                        <option value="no">Not allowed</option>
                        <option value="yes">Allowed</option>
                      </select>
                    </label>
                    {v.rEred ? (
                      <p role="alert" id="e-red1546" style={st.fieldError}>
                        {v.rEred}
                      </p>
                    ) : null}
                    <label style={st.fieldLabel}>
                      Reason
                      <input
                        type="text"
                        id="rr1546"
                        value={v.rr}
                        onChange={v.setRr}
                        aria-invalid={v.inv?.rErr}
                        aria-describedby="e-rr1546"
                        style={st.input}
                      />
                    </label>
                    {v.rErr ? (
                      <p role="alert" id="e-rr1546" style={st.fieldError}>
                        {v.rErr}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.rGo} style={st.buttonPrimary}>
                        Record the rights decision
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
              <div style={st.box}>
                <h4 style={st.h14}>3. Will it be looked after?</h4>
                <p id="jm21546" tabIndex={-1} role="status" style={st.textStrong}>
                  Yes, on the record
                </p>
                <dl style={st.factList}>
                  {(v.md ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
            <div style={st.box}>
              <h4 style={st.h14}>Release sign-off</h4>
              <p style={st.text}>{v.lT}</p>
              {v.lB ? (
                <>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Release decision
                      <select
                        value={v.sg}
                        onChange={v.setSg}
                        id="sg1546"
                        aria-invalid={v.inv?.rEsg}
                        aria-describedby="e-sg1546"
                        style={st.input}
                      >
                        <option value="">Not decided</option>
                        <option value="yes">Accept</option>
                        <option value="no">Refuse</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Reason for the release
                      <input
                        type="text"
                        id="sr1546"
                        value={v.sr}
                        onChange={v.setSr}
                        aria-invalid={v.inv?.rEsr}
                        aria-describedby="e-sr1546"
                        style={st.input}
                      />
                    </label>
                    <div style={st.row}>
                      <button type="button" onClick={v.lGo} style={st.button}>
                        Record the release decision
                      </button>
                    </div>
                  </div>
                  {v.rEsg ? (
                    <p role="alert" id="e-sg1546" style={st.fieldError}>
                      {v.rEsg}
                    </p>
                  ) : null}
                  {v.rEsr ? (
                    <p role="alert" id="e-sr1546" style={st.fieldError}>
                      {v.rEsr}
                    </p>
                  ) : null}
                </>
              ) : null}
              <p style={st.smallMuted}>A sign-off covers one build. It does not lift the hold.</p>
            </div>
            <div style={st.row}>
              <button type="button" aria-pressed={v.ckP} onClick={v.ckF} style={st.choice}>
                Show all 12 checks: {v.ckT}
              </button>
              <button type="button" aria-pressed={v.suP} onClick={v.suF} style={st.choice}>
                Show the submission record: {v.suT}
              </button>
            </div>
            {v.suO ? (
              <div style={st.box}>
                <h4 style={st.h14}>Submission record for {v.vn}</h4>
                <dl style={st.factList}>
                  {(v.sub ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p style={st.smallMuted}>
                  Reviewers decide from this record. Only the need, version, support end and format go in the public listing.
                </p>
              </div>
            ) : null}
            {v.ckO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.tableClip}>
                    <caption style={st.caption}>Checks for {v.vn}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("42%")}>
                          Check
                        </th>
                        <th scope="col" style={st.columnHead("28%")}>
                          Decided by
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          State
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cks ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Checks for {v.vn}</div>
                    <ul style={st.plainList}>
                      {(v.cks ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Decided by</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>State</dt>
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
                <p style={st.smallMuted}>Financial quality is not one of the 12. It is judged separately under question 1.</p>
              </>
            ) : null}
          </section>
          <div style={st.columns}>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Ask for changes</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p style={st.smallMuted}>
                The reason is kept with this version. A changed build becomes a new version, and earlier decisions do not carry over.
              </p>
              <label style={st.fieldStack}>
                What must change
                <textarea
                  id="ca1546"
                  rows={2}
                  maxLength={2000}
                  value={v.ca}
                  onChange={v.setCa}
                  aria-invalid={v.inv?.caE}
                  aria-describedby="e-ca1546"
                  style={st.textarea}
                />
              </label>
              {v.caE ? (
                <p role="alert" id="e-ca1546" style={st.fieldError}>
                  {v.caE}
                </p>
              ) : null}
              <div style={st.row}>
                <button type="button" onClick={v.cGo} style={st.buttonPrimary}>
                  Ask for changes
                </button>
                {v.nvB ? (
                  <button type="button" onClick={v.nGo} style={st.button}>
                    Send a new version (author)
                  </button>
                ) : null}
              </div>
              {v.cM ? (
                <p id="cm1546" tabIndex={-1} role="status" style={st.callout}>
                  {v.cM}
                </p>
              ) : null}
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What the public would see</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <label style={st.fieldLabel}>
                Public description
                <input type="text" id="pd1546" value={v.pd} onChange={v.setPd} style={st.input} />
              </label>
              {v.pM ? (
                <p id="pm1546" tabIndex={-1} role="status" style={st.callout}>
                  {v.pM}
                </p>
              ) : null}
              <dl style={st.factList}>
                {(v.pub ?? []).map((d: Values, i0: number) => (
                  <div key={i0} style={st.factRow}>
                    <dt style={st.factLabel}>{d?.k}</dt>
                    <dd className={css.num} style={st.factValue}>
                      {d?.v}
                    </dd>
                  </div>
                ))}
              </dl>
              <p style={st.smallMuted}>
                People, agreements, data terms and code stay private. Changing the description never changes a decision.
              </p>
              <div style={st.row}>
                <button type="button" aria-disabled="true" aria-describedby="pu1546" style={st.buttonHeld}>
                  ⊘ Publish listing
                </button>
              </div>
              <p id="pu1546" style={st.tinyMuted}>
                Unavailable. The owner decided on 24 Dec 2026 to keep the marketplace closed for 12 months (#1255). The start date is not set, and legal has not reviewed this.
              </p>
              <div style={st.row}>
                <button type="button" aria-disabled="true" aria-describedby="in1546" style={st.buttonHeld}>
                  ⊘ Install
                </button>
              </div>
              <p id="in1546" style={st.tinyMuted}>
                Unavailable. No install service exists.
              </p>
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Test a build in isolation</h3>
              <span style={st.pill}>Recorded demo data</span>
            </div>
            <p style={st.smallMuted}>
              Results on file. Nothing is built, run or installed here. The limits (1,024 MB, 60 seconds) and the approved formats are
              proposed rules, not decided.
            </p>
            <div role="group" aria-label="Build" style={st.wrap8}>
              {(v.blds ?? []).map((o: Values, i0: number) => (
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
            <p id="bd1546" tabIndex={-1} role="status" style={st.answer}>
              {v.bT}
            </p>
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>Checks before installation</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("34%")}>
                      Check
                    </th>
                    <th scope="col" style={st.columnHead("20%")}>
                      Result
                    </th>
                    <th scope="col" style={st.columnHead("46%")}>
                      Detail
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.bck ?? []).map((r: Values, i0: number) => (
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
                <div style={st.strong14}>Checks before installation</div>
                <ul style={st.plainList}>
                  {(v.bck ?? []).map((r: Values, i0: number) => (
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
                          <dt style={st.factLabel}>Detail</dt>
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
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Every version of this adapter</h3>
              <span style={st.pill}>Recorded demo data</span>
            </div>
            <ul style={st.plainList}>
              {(v.vers ?? []).map((v_0: Values, i0: number) => (
                <li key={i0} style={st.disclosure}>
                  <button type="button" id={v_0?.id} aria-expanded={v_0?.exp} onClick={v_0?.tog} style={st.disclosureButton}>
                    <span style={st.disclosureText}>
                      <span style={st.stackMin}>
                        <span style={st.strong14}>{v_0?.t}</span>
                        <span style={st.tinyMutedAny}>{v_0?.s}</span>
                      </span>
                      <span style={{ fontSize: "13px", fontWeight: "600", color: v_0?.col }}>{v_0?.r}</span>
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
                      style={{ flex: "none", transform: `rotate(${v_0?.rot})` }}
                    >
                      <path d="M4 7l5 5 5-5" />
                    </svg>
                  </button>
                  {v_0?.open ? (
                    <div style={st.disclosureBody}>
                      <dl style={st.factList}>
                        {(v_0?.d ?? []).map((d: Values, i2: number) => (
                          <div key={i2} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {v_0?.dr ? (
                        <div style={st.row}>
                          <button type="button" onClick={v_0?.ed} style={st.button}>
                            Edit the draft
                          </button>
                        </div>
                      ) : null}
                      {v_0?.rt ? (
                        <div style={st.row}>
                          <button type="button" onClick={v_0?.go} style={st.button}>
                            Show a matching rebuild (simulated)
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            {v.vM ? (
              <p id="vm1546" tabIndex={-1} role="status" style={st.callout}>
                {v.vM}
              </p>
            ) : null}
            {v.drO ? (
              <div style={st.box}>
                <h4 style={st.h14}>Private draft v0.9</h4>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Need it answers
                    <input
                      type="text"
                      id="need1546"
                      value={v.f?.need}
                      onChange={v.sf?.need}
                      aria-invalid={v.inv?.fEneed}
                      aria-describedby="e-need1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Sponsor
                    <input
                      type="text"
                      id="sp1546"
                      value={v.f?.sp}
                      onChange={v.sf?.sp}
                      aria-invalid={v.inv?.fEsp}
                      aria-describedby="e-sp1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Maintainer
                    <input
                      type="text"
                      id="mt1546"
                      value={v.f?.mt}
                      onChange={v.sf?.mt}
                      aria-invalid={v.inv?.fEmt}
                      aria-describedby="e-mt1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Backup maintainer
                    <input
                      type="text"
                      id="bk1546"
                      value={v.f?.bk}
                      onChange={v.sf?.bk}
                      aria-invalid={v.inv?.fEbk}
                      aria-describedby="e-bk1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Who has owned it
                    <input
                      type="text"
                      id="own1546"
                      value={v.f?.own}
                      onChange={v.sf?.own}
                      aria-invalid={v.inv?.fEown}
                      aria-describedby="e-own1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Licences of parts it uses
                    <input
                      type="text"
                      id="li1546"
                      value={v.f?.li}
                      onChange={v.sf?.li}
                      aria-invalid={v.inv?.fEli}
                      aria-describedby="e-li1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Rights to its data
                    <input
                      type="text"
                      id="da1546"
                      value={v.f?.da}
                      onChange={v.sf?.da}
                      aria-invalid={v.inv?.fEda}
                      aria-describedby="e-da1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Supported until (YYYY-MM-DD)
                    <input
                      type="text"
                      id="su1546"
                      value={v.f?.su}
                      onChange={v.sf?.su}
                      aria-invalid={v.inv?.fEsu}
                      aria-describedby="e-su1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Conflicts of interest
                    <input
                      type="text"
                      id="co1546"
                      value={v.f?.co}
                      onChange={v.sf?.co}
                      aria-invalid={v.inv?.fEco}
                      aria-describedby="e-co1546"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.fEneed ? (
                  <p role="alert" id="e-need1546" style={st.fieldError}>
                    {v.fEneed}
                  </p>
                ) : null}
                {v.fEsp ? (
                  <p role="alert" id="e-sp1546" style={st.fieldError}>
                    {v.fEsp}
                  </p>
                ) : null}
                {v.fEmt ? (
                  <p role="alert" id="e-mt1546" style={st.fieldError}>
                    {v.fEmt}
                  </p>
                ) : null}
                {v.fEbk ? (
                  <p role="alert" id="e-bk1546" style={st.fieldError}>
                    {v.fEbk}
                  </p>
                ) : null}
                {v.fEown ? (
                  <p role="alert" id="e-own1546" style={st.fieldError}>
                    {v.fEown}
                  </p>
                ) : null}
                {v.fEli ? (
                  <p role="alert" id="e-li1546" style={st.fieldError}>
                    {v.fEli}
                  </p>
                ) : null}
                {v.fEda ? (
                  <p role="alert" id="e-da1546" style={st.fieldError}>
                    {v.fEda}
                  </p>
                ) : null}
                {v.fEsu ? (
                  <p role="alert" id="e-su1546" style={st.fieldError}>
                    {v.fEsu}
                  </p>
                ) : null}
                {v.fEco ? (
                  <p role="alert" id="e-co1546" style={st.fieldError}>
                    {v.fEco}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" onClick={v.dGo} style={st.buttonPrimary}>
                    Send the draft for review
                  </button>
                  <button type="button" onClick={v.dCl} style={st.button}>
                    Close the draft
                  </button>
                </div>
              </div>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Rehearse what happens after acceptance</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <p style={st.smallMuted}>
              Uses a copy of an accepted build, digest 4e1a…. Each step shows the proposed effect. A mockup cannot prove that installs or
              runs stop.
            </p>
            <div style={st.row}>
              <button type="button" onClick={v.ev?.m} style={st.button}>
                Maintainer leaves
              </button>
              <button type="button" onClick={v.ev?.d} style={st.button}>
                Licence is disputed
              </button>
              <button type="button" onClick={v.ev?.s} style={st.button}>
                Dispute is settled
              </button>
              <button type="button" onClick={v.ev?.r} style={st.button}>
                Build is recalled
              </button>
              <button type="button" onClick={v.ev?.e} style={st.button}>
                Support ends
              </button>
              <button type="button" onClick={v.ev?.o} style={st.button}>
                Start over
              </button>
            </div>
            <p id="rh1546" tabIndex={-1} role="status" style={st.answer}>
              {v.hT}
            </p>
            {v.wide ? (
              <table className={css.table} style={st.tableClip}>
                <caption style={st.caption}>What changes</caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("40%")}>
                      Area
                    </th>
                    <th scope="col" style={st.columnHead("60%")}>
                      Proposed effect
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.rh ?? []).map((r: Values, i0: number) => (
                    <tr key={i0}>
                      <th scope="row" style={st.cellHead}>
                        {r?.a}
                      </th>
                      <td className={css.num} style={st.cell}>
                        {r?.b}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {v.narrow ? (
              <div style={st.stack8}>
                <div style={st.strong14}>What changes</div>
                <ul style={st.plainList}>
                  {(v.rh ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.a}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Proposed effect</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.b}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.box}>
                <h4 style={st.h14}>Runs checked against this build</h4>
                <ul style={st.plainListTight}>
                  {(v.runs ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5" }}>
                      {r?.t}
                    </li>
                  ))}
                </ul>
              </div>
              <div style={st.box}>
                <h4 style={st.h14}>Effort for each request</h4>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 130px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Support time, minutes
                    <input
                      type="text"
                      inputMode="decimal"
                      id="mi1546"
                      value={v.mi}
                      onChange={v.setMi}
                      aria-invalid={v.inv?.eMi}
                      aria-describedby="e-mi1546"
                      style={st.input}
                    />
                  </label>
                  <label style={st.fieldLabel}>
                    Requests for it
                    <input
                      type="text"
                      inputMode="decimal"
                      id="rq1546"
                      value={v.rq}
                      onChange={v.setRq}
                      aria-invalid={v.inv?.eRq}
                      aria-describedby="e-rq1546"
                      style={st.input}
                    />
                  </label>
                </div>
                {v.eMi ? (
                  <p role="alert" id="e-mi1546" style={st.fieldError}>
                    {v.eMi}
                  </p>
                ) : null}
                {v.eRq ? (
                  <p role="alert" id="e-rq1546" style={st.fieldError}>
                    {v.eRq}
                  </p>
                ) : null}
                <p id="ef1546" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.eT}
                </p>
              </div>
            </div>
          </section>
          <ul style={st.plainList}>
            <li style={st.disclosure}>
              <button type="button" id={v.src?.id} aria-expanded={v.src?.exp} onClick={v.src?.tog} style={st.disclosureButton}>
                <span style={st.disclosureText}>
                  <span style={st.stackMin}>
                    <span style={st.strong14}>Where these figures come from</span>
                    <span style={st.tinyMutedAny}>Main values, proposed field names and sources</span>
                  </span>
                  <span style={{ fontSize: "13px", fontWeight: "600", color: v.src?.col }}>{v.src?.st}</span>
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
                  style={{ flex: "none", transform: `rotate(${v.src?.rot})` }}
                >
                  <path d="M4 7l5 5 5-5" />
                </svg>
              </button>
              {v.src?.open ? (
                <div style={st.disclosureBody}>
                  <p style={st.smallMuted}>
                    The field names come from #1905, which is on main as an offline reference. Nothing in the product calls it.
                  </p>
                  {v.wide ? (
                    <table className={css.table} style={st.tableClip}>
                      <caption style={st.caption}>Values and sources</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("38%")}>
                            Value
                          </th>
                          <th scope="col" style={st.columnHead("32%")}>
                            Proposed field
                          </th>
                          <th scope="col" style={st.columnHead("30%")}>
                            Source
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.srcs ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Values and sources</div>
                      <ul style={st.plainList}>
                        {(v.srcs ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Proposed field</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Source</dt>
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
                </div>
              ) : null}
            </li>
          </ul>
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
            <h3 style={st.h18}>The rights decision was recorded</h3>
          </div>
          <p style={st.lead}>
            Version 1.1 may use data made from DS-031 for synthetic evaluation only, and may not pass it on. 11 of 12 checks are decided. A
            mockup cannot prove that the decision was saved.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              View the 12 checks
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
            <h3 style={st.h18}>No submissions yet</h3>
          </div>
          <p style={st.lead}>Submissions open once a project sponsors a missing capability and the catalogue hold ends.</p>
        </div>
      ) : null}
      {v.is?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Loading the submission</h3>
          </div>
          <p style={st.lead}>Versions, checks and reviewers. No version is shown as accepted while this loads.</p>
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
            <h3 style={st.h18}>This draft is private</h3>
          </div>
          <p style={st.lead}>Version 0.9 exists, but only its author can open it until it is sent for review.</p>
        </div>
      ) : null}
      {v.is?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>The build uses a part that is not declared</h3>
          </div>
          <p style={st.lead}>
            Version 1.1 now uses tzfeed 2.1, which is not in its list of parts. It cannot be accepted. The author must send a new version,
            and earlier decisions do not carry over.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See what this blocks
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
            <h3 style={st.h18}>Version 1.3 gave two different builds</h3>
          </div>
          <p style={st.lead}>The two results do not match, so it cannot be tested or accepted. Version 1.2 stays withdrawn.</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open version 1.3
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1546() {
  return <IssueScreen issue={1546} screen={Screen} context={Context} view={View} />;
}
