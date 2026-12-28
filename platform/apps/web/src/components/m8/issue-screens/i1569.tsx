"use client";
// #1569 Grant discovery and private shortlist
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1569.mjs";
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
        <div style={st.tinyNote}>/funding</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <p style={st.intro}>{v.inT}All data is fictional. Nothing is stored or sent, and this screen is a proposal.</p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label="Needed before payroll" value={v.k1} note={v.k1s} />
          <Kpi label="NTC-0912" value={v.k2} note={v.k2s} />
          <Kpi label="NTC-0955" value={v.k3} note={v.k3s} />
          <Kpi label="First payment, NTC-0912" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.den ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing to show</h3>
              </div>
              <p id="den1569" tabIndex={-1} role="status" style={st.answer}>
                {v.nothing}
              </p>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which of these two calls fits the need before payroll, and what still needs a person?</h3>
                  <span style={st.pill}>{v.today}</span>
                </div>
                <p id="hd1569" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.part ? (
                  <div style={st.boxStrong}>
                    <p style={st.text}>{v.ptT}</p>
                    {v.aR?.no ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center" }}>
                        <span style={{ fontSize: "13px", lineHeight: "1.5", minWidth: "0", overflowWrap: "anywhere" }}>{v.aR?.t}</span>
                        {v.aR?.can ? (
                          <button type="button" onClick={v.aR?.sw} style={st.button}>
                            {v.aR?.b}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {v.aR?.may ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.rfGo} style={st.buttonPrimary}>
                          Try the refresh again (simulated)
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {v.mTop ? (
                  <p id="mtop1569" tabIndex={-1} role="status" style={st.callout}>
                    {v.mTop}
                  </p>
                ) : null}
                <h4 style={st.h14}>What still needs a person</h4>
                <ol style={st.plainList}>
                  {(v.todo ?? []).map((x: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        borderLeft: "3px solid var(--prit)",
                        padding: "2px 0 2px 10px",
                        fontSize: "14px",
                        lineHeight: "1.5",
                        overflowWrap: "anywhere",
                      }}
                    >
                      <strong>{x?.w}</strong> {x?.t}
                    </li>
                  ))}
                </ol>
                <p style={st.smallMuted}>{v.gapP}</p>
                <p style={st.small}>
                  POL-FUND r3 allows reading and reviewing demo grant notices. Saving, asking and deciding run here only as a simulation.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>The two calls side by side</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p style={st.smallMuted}>{v.used}</p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  {(v.calls ?? []).map((x: Values, i0: number) => (
                    <div
                      key={i0}
                      style={{
                        border: x?.bd,
                        borderRadius: "10px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                        minWidth: "0",
                      }}
                    >
                      <h4 style={st.h15}>{x?.t}</h4>
                      <p style={st.smallMuted}>{x?.s}</p>
                      <span
                        style={{
                          display: "inline-flex",
                          gap: "8px",
                          alignItems: "center",
                          alignSelf: "flex-start",
                          border: x?.v?.bd,
                          borderRadius: x?.v?.rad,
                          padding: "3px 10px",
                          fontSize: "13px",
                          fontWeight: "700",
                          color: x?.v?.col,
                        }}
                      >
                        <span aria-hidden="true">{x?.v?.i}</span>
                        {x?.v?.t}
                      </span>
                      <p style={st.small}>{x?.c}</p>
                      <dl style={st.factList}>
                        {(x?.d ?? []).map((d: Values, i2: number) => (
                          <div key={i2} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
                {v.reY ? (
                  <div style={st.boxStrong}>
                    <p style={st.text}>{v.reT}</p>
                    {v.aC?.no ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center" }}>
                        <span style={{ fontSize: "13px", lineHeight: "1.5", minWidth: "0", overflowWrap: "anywhere" }}>{v.aC?.t}</span>
                        {v.aC?.can ? (
                          <button type="button" onClick={v.aC?.sw} style={st.button}>
                            {v.aC?.b}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {v.aC?.may && v.reB ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.ckGo} id="ck1569" style={st.buttonPrimary}>
                          {v.reL}
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {v.mCmp ? (
                  <p id="mcmp1569" tabIndex={-1} role="status" style={st.callout}>
                    {v.mCmp}
                  </p>
                ) : null}
                <h4 style={st.h14}>Condition by condition: open one to read the clause and the project fact</h4>
                <ul style={st.plainListTight}>
                  {(v.conds ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button
                        type="button"
                        id={r?.id}
                        aria-expanded={r?.exp}
                        onClick={r?.tog}
                        style={{
                          width: "100%",
                          minHeight: "46px",
                          padding: "8px 12px",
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
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "6px 16px",
                            alignItems: "center",
                            flex: "1 1 auto",
                            minWidth: "0",
                          }}
                        >
                          <span style={{ flex: "1 1 110px", minWidth: "0" }}>
                            <span style={st.strong14}>{r?.t}</span>
                          </span>
                          <span style={{ flex: "3 1 220px", minWidth: "0" }}>
                            <span style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                              <span style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "center" }}>
                                <span style={st.tinyNote}>{r?.a?.id}</span>
                                <span
                                  style={{
                                    display: "inline-flex",
                                    gap: "8px",
                                    alignItems: "center",
                                    alignSelf: "flex-start",
                                    border: r?.a?.bd,
                                    borderRadius: r?.a?.rad,
                                    padding: "3px 10px",
                                    fontSize: "13px",
                                    fontWeight: "700",
                                    color: r?.a?.col,
                                  }}
                                >
                                  <span aria-hidden="true">{r?.a?.i}</span>
                                  {r?.a?.t}
                                </span>
                              </span>
                              {r?.a?.chg ? <strong style={{ fontSize: "12px" }}>{r?.a?.chgT}</strong> : null}
                              {r?.a?.whyS ? (
                                <span style={{ fontSize: "12px", lineHeight: "1.45", fontWeight: "400", color: "var(--mu)" }}>
                                  {r?.a?.whyS}
                                </span>
                              ) : null}
                            </span>
                          </span>
                          <span style={{ flex: "3 1 220px", minWidth: "0" }}>
                            <span style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                              <span style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "center" }}>
                                <span style={st.tinyNote}>{r?.b?.id}</span>
                                <span
                                  style={{
                                    display: "inline-flex",
                                    gap: "8px",
                                    alignItems: "center",
                                    alignSelf: "flex-start",
                                    border: r?.b?.bd,
                                    borderRadius: r?.b?.rad,
                                    padding: "3px 10px",
                                    fontSize: "13px",
                                    fontWeight: "700",
                                    color: r?.b?.col,
                                  }}
                                >
                                  <span aria-hidden="true">{r?.b?.i}</span>
                                  {r?.b?.t}
                                </span>
                              </span>
                              {r?.b?.chg ? <strong style={{ fontSize: "12px" }}>{r?.b?.chgT}</strong> : null}
                              {r?.b?.whyS ? (
                                <span style={{ fontSize: "12px", lineHeight: "1.45", fontWeight: "400", color: "var(--mu)" }}>
                                  {r?.b?.whyS}
                                </span>
                              ) : null}
                            </span>
                          </span>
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
                        <div style={{ borderTop: "1px solid var(--ln)", padding: "12px" }}>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                              gap: "16px",
                              alignItems: "start",
                            }}
                          >
                            <div style={st.boxStrong}>
                              <h4 style={st.h14}>
                                {r?.a?.id}, {r?.a?.cn}
                              </h4>
                              <p style={st.text}>{r?.a?.ct}</p>
                              <dl style={st.factList}>
                                {(r?.a?.dl ?? []).map((d: Values, i2: number) => (
                                  <div key={i2} style={st.factRow}>
                                    <dt style={st.factLabel}>{d?.k}</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {d?.v}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </div>
                            <div style={st.boxStrong}>
                              <h4 style={st.h14}>
                                {r?.b?.id}, {r?.b?.cn}
                              </h4>
                              <p style={st.text}>{r?.b?.ct}</p>
                              <dl style={st.factList}>
                                {(r?.b?.dl ?? []).map((d: Values, i2: number) => (
                                  <div key={i2} style={st.factRow}>
                                    <dt style={st.factLabel}>{d?.k}</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {d?.v}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "center" }}>
                  <p
                    style={{
                      margin: "0",
                      flex: "1 1 190px",
                      minWidth: "0",
                      fontSize: "12px",
                      lineHeight: "1.5",
                      color: "var(--mu)",
                      overflowWrap: "anywhere",
                    }}
                  >
                    Unknown: an answer is missing. Excluded by the notice: the notice rules this project out. No score or chance of an award
                    is given.
                  </p>
                  <button type="button" aria-expanded={v.dsP} onClick={v.dsF} style={st.choice}>
                    {v.dsT}
                  </button>
                </div>
                {v.dsO ? (
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Dispute a condition</h4>
                    <p style={st.smallMuted}>
                      A disputed “met” counts as unknown. A disputed “not met” stays not met, so a dispute never improves a result.
                    </p>
                    {v.aD?.no ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center" }}>
                        <span style={{ fontSize: "13px", lineHeight: "1.5", minWidth: "0", overflowWrap: "anywhere" }}>{v.aD?.t}</span>
                        {v.aD?.can ? (
                          <button type="button" onClick={v.aD?.sw} style={st.button}>
                            {v.aD?.b}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {v.aD?.may ? (
                      <>
                        <div role="group" aria-label="Call" style={st.wrap8}>
                          {(v.dcs ?? []).map((o: Values, i0: number) => (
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
                        <label style={st.fieldLabel}>
                          Condition
                          <select
                            value={v.dk}
                            onChange={v.setDk}
                            id="dk1569"
                            aria-invalid={v.inv?.err?.dk}
                            aria-describedby="e-dk1569"
                            style={st.input}
                          >
                            <option value="">Choose</option>
                            <option value="form">Legal form</option>
                            <option value="place">Place</option>
                            <option value="sector">Sector</option>
                            <option value="role">Applicant role</option>
                            <option value="start">Start date</option>
                            <option value="award">Award range</option>
                            <option value="match">Co-financing</option>
                          </select>
                        </label>
                        {v.err?.dk ? (
                          <p role="alert" id="e-dk1569" style={st.fieldError}>
                            {v.err?.dk}
                          </p>
                        ) : null}
                        <label style={st.fieldStack}>
                          Reason
                          <textarea
                            id="dr1569"
                            rows={2}
                            maxLength={2000}
                            value={v.dr}
                            onChange={v.setDr}
                            aria-invalid={v.inv?.err?.dr}
                            aria-describedby="e-dr1569"
                            style={st.textarea}
                          />
                        </label>
                        {v.err?.dr ? (
                          <p role="alert" id="e-dr1569" style={st.fieldError}>
                            {v.err?.dr}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.dsGo} style={st.buttonPrimary}>
                            Record the dispute
                          </button>
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : null}
                <ul style={st.plainList}>
                  {(v.dsl ?? []).map((x: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                        padding: "10px 12px",
                        fontSize: "13px",
                        lineHeight: "1.5",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        overflowWrap: "anywhere",
                      }}
                    >
                      <strong>{x?.t}</strong>
                      <span>{x?.w}</span>
                      <span style={st.muted}>{x?.n}</span>
                      {x?.b ? (
                        <div style={st.row}>
                          <button type="button" onClick={x?.go} style={st.button}>
                            Withdraw this dispute
                          </button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {v.mDsp ? (
                  <p id="mdsp1569" tabIndex={-1} role="status" style={st.callout}>
                    {v.mDsp}
                  </p>
                ) : null}
              </section>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Co-financing question QST-0011</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p id="qs1569" tabIndex={-1} role="status" style={st.answer}>
                      {v.qS}
                    </p>
                    <p style={st.text}>“{v.qTx}”</p>
                    <dl style={st.factList}>
                      {(v.qD ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {v.aA?.may ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>{v.anH}</h4>
                        <p style={st.smallMuted}>
                          Enter only an amount that is confirmed. Otherwise leave the question open. Enter 0 only if there is no
                          co-financing.
                        </p>
                        <label style={st.fieldLabel}>
                          Confirmed co-financing, USD
                          <input
                            type="text"
                            inputMode="decimal"
                            id="an1569"
                            value={v.an}
                            onChange={v.setAn}
                            aria-invalid={v.inv?.err?.an}
                            aria-describedby="e-an1569"
                            style={st.input}
                          />
                        </label>
                        {v.err?.an ? (
                          <p role="alert" id="e-an1569" style={st.fieldError}>
                            {v.err?.an}
                          </p>
                        ) : null}
                        <label style={st.fieldLabel}>
                          Where it comes from, or why there is none
                          <input
                            type="text"
                            id="as1569"
                            value={v.as}
                            onChange={v.setAs}
                            aria-invalid={v.inv?.err?.as}
                            aria-describedby="e-as1569"
                            style={st.input}
                          />
                        </label>
                        {v.err?.as ? (
                          <p role="alert" id="e-as1569" style={st.fieldError}>
                            {v.err?.as}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.anGo} style={st.buttonPrimary}>
                            Record the answer
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.aQ?.may ? (
                      <div style={st.row}>
                        <button type="button" aria-expanded={v.quP} onClick={v.quF} style={st.choice}>
                          {v.quT}
                        </button>
                        <button type="button" onClick={v.swA} style={st.button}>
                          Answer as A. Okafor (demo)
                        </button>
                      </div>
                    ) : null}
                    {v.quY ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>{v.asH}</h4>
                        <p style={st.smallMuted}>
                          The task stays inside GeFi. Nobody outside is told. A. Okafor confirms the project’s own money.
                        </p>
                        <label style={st.fieldLabel}>
                          Answer due <span style={st.lightMuted}>{v.dw?.qd}</span>
                          <input
                            type="date"
                            max="9999-12-31"
                            id="qd1569"
                            value={v.qd}
                            onChange={v.setQd}
                            aria-invalid={v.inv?.err?.qd}
                            aria-describedby="e-qd1569"
                            style={st.input}
                          />
                        </label>
                        {v.err?.qd ? (
                          <p role="alert" id="e-qd1569" style={st.fieldError}>
                            {v.err?.qd}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.asGo} style={st.buttonPrimary}>
                            {v.asB}
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.qNo ? (
                      <>
                        <p style={st.small}>{v.qNoT}</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.swA} style={st.button}>
                            Continue as A. Okafor (demo)
                          </button>
                          <button type="button" onClick={v.swR} style={st.button}>
                            Continue as R. Lindqvist (demo)
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.mQst ? (
                      <p id="mqst1569" tabIndex={-1} role="status" style={st.callout}>
                        {v.mQst}
                      </p>
                    ) : null}
                    {v.qhY ? (
                      <>
                        <h4 style={st.h14}>History of the question</h4>
                        <ol style={st.plainListTight}>
                          {(v.qH ?? []).map((x: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                fontSize: "13px",
                                lineHeight: "1.5",
                                borderLeft: "2px solid var(--control-border)",
                                paddingLeft: "10px",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {x?.t}
                            </li>
                          ))}
                        </ol>
                      </>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Project facts used, PRF-023 version {v.pv}</h3>
                      <span style={st.pill}>Demo data</span>
                    </div>
                    <dl
                      style={{
                        margin: "0",
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 125px), 1fr))",
                        gap: "8px 16px",
                        fontSize: "13px",
                        lineHeight: "1.45",
                      }}
                    >
                      {(v.pf ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={{ minWidth: "0" }}>
                          <dt style={st.tinyNote}>{d?.k}</dt>
                          <dd className={css.num} style={{ margin: "0", overflowWrap: "anywhere" }}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "center" }}>
                      <p
                        style={{
                          margin: "0",
                          flex: "1 1 190px",
                          minWidth: "0",
                          fontSize: "12px",
                          lineHeight: "1.5",
                          color: "var(--mu)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        Only these eight facts are used. Matching runs in this workspace, and no project fact goes to an issuer.
                      </p>
                      <button type="button" aria-expanded={v.pfP} onClick={v.pfF} style={st.choice}>
                        {v.pfT}
                      </button>
                    </div>
                    {v.pfO ? (
                      <div style={st.boxStrong}>
                        <p style={st.smallMuted}>
                          This makes a new profile version and ends the checks of both calls. APP-0021 does not change.
                        </p>
                        {v.aP?.no ? (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center" }}>
                            <span style={{ fontSize: "13px", lineHeight: "1.5", minWidth: "0", overflowWrap: "anywhere" }}>{v.aP?.t}</span>
                            {v.aP?.can ? (
                              <button type="button" onClick={v.aP?.sw} style={st.button}>
                                {v.aP?.b}
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                        {v.aP?.may ? (
                          <>
                            <label style={st.fieldLabel}>
                              Amount requested, USD
                              <input
                                type="text"
                                inputMode="decimal"
                                id="rq1569"
                                value={v.rq}
                                onChange={v.setRq}
                                aria-invalid={v.inv?.err?.rq}
                                aria-describedby="e-rq1569"
                                style={st.input}
                              />
                            </label>
                            {v.err?.rq ? (
                              <p role="alert" id="e-rq1569" style={st.fieldError}>
                                {v.err?.rq}
                              </p>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.pfGo} style={st.buttonPrimary}>
                                Save as a new version
                              </button>
                            </div>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                    {v.mPrf ? (
                      <p id="mprf1569" tabIndex={-1} role="status" style={st.callout}>
                        {v.mPrf}
                      </p>
                    ) : null}
                    {v.pfO ? (
                      <>
                        <h4 style={st.h14}>Versions</h4>
                        <ul style={st.plainListTight}>
                          {(v.pvs ?? []).map((x: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                fontSize: "13px",
                                lineHeight: "1.5",
                                borderLeft: "2px solid var(--control-border)",
                                paddingLeft: "10px",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {x?.t}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </section>
                </div>
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Decision on each call</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <ul style={st.plainList}>
                      {(v.dcl ?? []).map((x: Values, i0: number) => (
                        <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                          <strong>
                            {x?.id}: {x?.t}
                          </strong>{" "}
                          {x?.s}
                        </li>
                      ))}
                    </ul>
                    {v.aX?.no ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center" }}>
                        <span style={{ fontSize: "13px", lineHeight: "1.5", minWidth: "0", overflowWrap: "anywhere" }}>{v.aX?.t}</span>
                        {v.aX?.can ? (
                          <button type="button" onClick={v.aX?.sw} style={st.button}>
                            {v.aX?.b}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {v.aX?.may ? (
                      <>
                        <div role="group" aria-label="Call to decide on" style={st.wrap8}>
                          {(v.xcs ?? []).map((o: Values, i0: number) => (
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
                        <div id="xh1569" tabIndex={-1}>
                          <div role="group" aria-label="Decision" style={st.wrap8}>
                            {(v.xch ?? []).map((o: Values, i0: number) => (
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
                        </div>
                        {v.err?.xh ? (
                          <p role="alert" id="e-xh1569" style={st.fieldError}>
                            {v.err?.xh}
                          </p>
                        ) : null}
                        <p style={st.smallMuted}>{v.xN}</p>
                        <label style={st.fieldStack}>
                          Reason
                          <textarea
                            id="xr1569"
                            rows={2}
                            maxLength={2000}
                            value={v.xr}
                            onChange={v.setXr}
                            aria-invalid={v.inv?.err?.xr}
                            aria-describedby="e-xr1569"
                            style={st.textarea}
                          />
                        </label>
                        {v.err?.xr ? (
                          <p role="alert" id="e-xr1569" style={st.fieldError}>
                            {v.err?.xr}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.xGo} style={st.buttonPrimary}>
                            Record the decision
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.mDec ? (
                      <p id="mdec1569" tabIndex={-1} role="status" style={st.callout}>
                        {v.mDec}
                      </p>
                    ) : null}
                    {v.xpY ? (
                      <>
                        <h4 style={st.h14}>Earlier decisions, kept</h4>
                        <ul style={st.plainListTight}>
                          {(v.xp ?? []).map((x: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                fontSize: "13px",
                                lineHeight: "1.5",
                                borderLeft: "2px solid var(--control-border)",
                                paddingLeft: "10px",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {x?.t}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Private shortlist SHL-0003</h3>
                      <span style={st.pill}>Simulated, storage proposed</span>
                    </div>
                    <p id="sl1569" tabIndex={-1} role="status" style={st.answer}>
                      {v.slS}
                    </p>
                    <p style={st.smallMuted}>Owner R. Lindqvist. Answer due {v.slDue}. Private to this project.</p>
                    {v.aS?.may ? (
                      <>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                            gap: "10px",
                            alignItems: "start",
                          }}
                        >
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                            <label style={st.fieldStack}>
                              Note on NTC-0912
                              <textarea
                                id="n11569"
                                rows={3}
                                maxLength={2000}
                                value={v.n1}
                                onChange={v.setN1}
                                aria-invalid={v.inv?.err?.n1}
                                aria-describedby="e-n11569"
                                style={st.textarea}
                              />
                            </label>
                            {v.err?.n1 ? (
                              <p role="alert" id="e-n11569" style={st.fieldError}>
                                {v.err?.n1}
                              </p>
                            ) : null}
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                            <label style={st.fieldStack}>
                              Note on NTC-0955
                              <textarea
                                id="n21569"
                                rows={3}
                                maxLength={2000}
                                value={v.n2}
                                onChange={v.setN2}
                                aria-invalid={v.inv?.err?.n2}
                                aria-describedby="e-n21569"
                                style={st.textarea}
                              />
                            </label>
                            {v.err?.n2 ? (
                              <p role="alert" id="e-n21569" style={st.fieldError}>
                                {v.err?.n2}
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <div style={st.row}>
                          <button type="button" onClick={v.slGo} style={st.buttonPrimary}>
                            Save shortlist
                          </button>
                          <button type="button" aria-expanded={v.vsP} onClick={v.vsF} style={st.choice}>
                            {v.vsT}
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.aS?.no ? (
                      <>
                        <p style={st.small}>NTC-0912: {v.sn1}</p>
                        <p style={st.small}>NTC-0955: {v.sn2}</p>
                      </>
                    ) : null}
                    {v.aS?.no ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 14px", alignItems: "center" }}>
                        <span style={{ fontSize: "13px", lineHeight: "1.5", minWidth: "0", overflowWrap: "anywhere" }}>{v.aS?.t}</span>
                        {v.aS?.can ? (
                          <button type="button" onClick={v.aS?.sw} style={st.button}>
                            {v.aS?.b}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {v.aS?.no ? (
                      <div style={st.row}>
                        <button type="button" aria-expanded={v.vsP} onClick={v.vsF} style={st.choice}>
                          {v.vsT}
                        </button>
                      </div>
                    ) : null}
                    {v.mSl ? (
                      <p id="msl1569" tabIndex={-1} role="status" style={st.callout}>
                        {v.mSl}
                      </p>
                    ) : null}
                    {v.vsO ? (
                      <>
                        <h4 style={st.h14}>Saved versions, newest first</h4>
                        <ul style={st.plainList}>
                          {(v.vers ?? []).map((r: Values, i0: number) => (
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
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Checks of the rules</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "center" }}>
                      <p
                        style={{
                          margin: "0",
                          flex: "1 1 190px",
                          minWidth: "0",
                          fontSize: "12px",
                          lineHeight: "1.5",
                          color: "var(--mu)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.trT}
                      </p>
                      <button type="button" aria-expanded={v.trP} onClick={v.trF} style={st.choice}>
                        {v.trO}
                      </button>
                    </div>
                    {v.trY ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Run on the demo data of 15 Dec 2026</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("28%")}>
                                  Case
                                </th>
                                <th scope="col" style={st.columnHead("29%")}>
                                  Expected
                                </th>
                                <th scope="col" style={st.columnHead("29%")}>
                                  Actual
                                </th>
                                <th scope="col" style={st.columnHead("14%")}>
                                  Result
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.trs ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Run on the demo data of 15 Dec 2026</div>
                            <ul style={st.plainList}>
                              {(v.trs ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Expected</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Actual</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Result</dt>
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
                        <p style={st.tinyMutedText}>These run in this page only. They do not prove storage or access in a product.</p>
                      </>
                    ) : null}
                  </section>
                </div>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Payment date against payroll</h3>
                  <span style={st.pill}>Demo data, what-if simulated</span>
                </div>
                <p id="pay1569" tabIndex={-1} role="status" style={st.answer}>
                  {v.pyT}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "16px" }}>
                  <div style={{ flex: "1 1 260px", minWidth: "0" }}>
                    <div style={st.stack12min}>
                      <div role="img" aria-label={v.chartAlt} style={st.stack6}>
                        <div
                          style={{
                            position: "relative",
                            height: "150px",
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
                            <line
                              x1="0"
                              x2="100"
                              y1={v.zy}
                              y2={v.zy}
                              stroke="var(--mu)"
                              strokeWidth="1"
                              vectorEffect="non-scaling-stroke"
                            />
                            <line
                              x1="0"
                              x2="100"
                              y1={v.ry}
                              y2={v.ry}
                              stroke="var(--wa)"
                              strokeWidth="1.5"
                              strokeDasharray="2 4"
                              vectorEffect="non-scaling-stroke"
                            />
                            <line
                              x1={v.px}
                              x2={v.px}
                              y1="0"
                              y2="100"
                              stroke="var(--bad)"
                              strokeWidth="1.5"
                              vectorEffect="non-scaling-stroke"
                            />
                            <line
                              x1={v.fx}
                              x2={v.fx}
                              y1="0"
                              y2="100"
                              stroke="var(--mu)"
                              strokeWidth="1.5"
                              strokeDasharray="6 4"
                              vectorEffect="non-scaling-stroke"
                            />
                            <polyline
                              points={v.ptW}
                              stroke="var(--tx)"
                              strokeWidth="2"
                              strokeDasharray="7 5"
                              vectorEffect="non-scaling-stroke"
                            />
                            <polyline points={v.ptB} stroke="var(--prit)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                          </svg>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--mu)" }}>
                          <span>{v.x0}</span>
                          <span>{v.x1}</span>
                        </div>
                      </div>
                      <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                        <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                          <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                            <line x1="0" x2="34" y1="3" y2="3" stroke="var(--prit)" strokeWidth="3" strokeDasharray="" />
                          </svg>
                          <span className={css.num}>Balance, CALC-0118, no grant</span>
                        </li>
                        <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                          <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                            <line x1="0" x2="34" y1="3" y2="3" stroke="var(--wa)" strokeWidth="3" strokeDasharray="2 4" />
                          </svg>
                          <span className={css.num}>Reserve {v.resT}</span>
                        </li>
                        <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                          <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                            <line x1="0" x2="34" y1="3" y2="3" stroke="var(--bad)" strokeWidth="3" strokeDasharray="" />
                          </svg>
                          <span className={css.num}>Payroll {v.payD}</span>
                        </li>
                        <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                          <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                            <line x1="0" x2="34" y1="3" y2="3" stroke="var(--mu)" strokeWidth="3" strokeDasharray="6 4" />
                          </svg>
                          <span className={css.num}>NTC-0912 first payment {v.fpD}</span>
                        </li>
                        {v.wiL ? (
                          <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                            <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                              <line x1="0" x2="34" y1="3" y2="3" stroke="var(--tx)" strokeWidth="3" strokeDasharray="7 5" />
                            </svg>
                            <span className={css.num}>What if, an assumption</span>
                          </li>
                        ) : null}
                      </ul>
                    </div>
                  </div>
                  <div style={{ flex: "2 1 min(100%, 520px)", minWidth: "0" }}>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Dates against payroll{v.dtC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("18%")}>
                              Date
                            </th>
                            <th scope="col" style={st.columnHead("45%")}>
                              What happens
                            </th>
                            <th scope="col" style={st.columnHead("19%", "right")}>
                              USD
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Balance, USD
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.dts ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.b}
                              </td>
                              <td className={css.num} style={st.cellRight}>
                                {r?.c}
                              </td>
                              <td className={css.num} style={st.cellRight}>
                                {r?.d}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Dates against payroll{v.dtC}</div>
                        <ul style={st.plainList}>
                          {(v.dts ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>What happens</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>USD</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Balance, USD</dt>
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
                  </div>
                </div>
                <p style={st.small}>{v.needT}</p>
                <p style={st.smallMuted}>
                  {v.payC} NTC-0912 is an opportunity, not an award: it adds USD 0.00. Its lowest award is large enough, but it comes too
                  late.
                </p>
                <div style={st.row}>
                  <button type="button" aria-expanded={v.wiP} onClick={v.wiF} style={st.choice}>
                    {v.wiT}
                  </button>
                  <button type="button" aria-expanded={v.rtP} onClick={v.rtF} style={st.choice}>
                    {v.rtT}
                  </button>
                </div>
                {v.wiO ? (
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>What if, an assumption and never a forecast</h4>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Assumed payment, USD
                        <input
                          type="text"
                          inputMode="decimal"
                          id="wa1569"
                          value={v.wa}
                          onChange={v.setWa}
                          aria-invalid={v.inv?.err?.wa}
                          aria-describedby="e-wa1569"
                          style={st.input}
                        />
                      </label>
                      <label style={st.fieldLabel}>
                        Assumed day <span style={st.lightMuted}>{v.dw?.wd}</span>
                        <input
                          type="date"
                          max="9999-12-31"
                          id="wd1569"
                          value={v.wd}
                          onChange={v.setWd}
                          aria-invalid={v.inv?.err?.wd}
                          aria-describedby="e-wd1569"
                          style={st.input}
                        />
                      </label>
                    </div>
                    {v.err?.wa ? (
                      <p role="alert" id="e-wa1569" style={st.fieldError}>
                        {v.err?.wa}
                      </p>
                    ) : null}
                    {v.err?.wd ? (
                      <p role="alert" id="e-wd1569" style={st.fieldError}>
                        {v.err?.wd}
                      </p>
                    ) : null}
                    <p
                      id="wi1569"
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
                      {v.wiR}
                    </p>
                    <p style={st.tinyMutedText}>NTC-0912 states {v.fpD}. No award exists. Nothing here changes CALC-0118.</p>
                  </div>
                ) : null}
                {v.rtO ? (
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Exchange rate, an assumption you type</h4>
                    <p style={st.smallMuted}>
                      No reviewed rate is on record. A rate typed here never changes the result: the award range stays unknown and the
                      exclusion stays.
                    </p>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        US dollars for one euro
                        <input
                          type="text"
                          inputMode="decimal"
                          id="ra1569"
                          value={v.ra}
                          onChange={v.setRa}
                          aria-invalid={v.inv?.err?.ra}
                          aria-describedby="e-ra1569"
                          style={st.input}
                        />
                      </label>
                      <label style={st.fieldLabel}>
                        Where the rate comes from
                        <input
                          type="text"
                          id="rs1569"
                          value={v.rs}
                          onChange={v.setRs}
                          aria-invalid={v.inv?.err?.rs}
                          aria-describedby="e-rs1569"
                          style={st.input}
                        />
                      </label>
                      <label style={st.fieldLabel}>
                        Day of the rate <span style={st.lightMuted}>{v.dw?.rd}</span>
                        <input
                          type="date"
                          max="9999-12-31"
                          id="rd1569"
                          value={v.rd}
                          onChange={v.setRd}
                          aria-invalid={v.inv?.err?.rd}
                          aria-describedby="e-rd1569"
                          style={st.input}
                        />
                      </label>
                    </div>
                    {v.err?.ra ? (
                      <p role="alert" id="e-ra1569" style={st.fieldError}>
                        {v.err?.ra}
                      </p>
                    ) : null}
                    {v.err?.rs ? (
                      <p role="alert" id="e-rs1569" style={st.fieldError}>
                        {v.err?.rs}
                      </p>
                    ) : null}
                    {v.err?.rd ? (
                      <p role="alert" id="e-rd1569" style={st.fieldError}>
                        {v.err?.rd}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.rtGo} style={st.buttonPrimary}>
                        Compare with this rate
                      </button>
                    </div>
                    {v.rtR ? (
                      <p id="rt1569" tabIndex={-1} role="status" style={st.callout}>
                        {v.rtR}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </section>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Find calls</h3>
                      <span style={st.pill}>Programme and date filters proposed</span>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 128px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Place
                        <select value={v.f1} onChange={v.setF1} id="f11569" style={st.input}>
                          <option value="">Any</option>
                          <option value="US">United States</option>
                          <option value="EEA">European Economic Area</option>
                          <option value="CA">Canada</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        Programme
                        <select value={v.f2} onChange={v.setF2} id="f21569" style={st.input}>
                          <option value="">Any</option>
                          <option value="Climate data">Climate data</option>
                          <option value="Climate methods">Climate methods</option>
                          <option value="Coastal research">Coastal research</option>
                          <option value="Water">Water</option>
                          <option value="Rivers">Rivers</option>
                          <option value="Port services">Port services</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        Instrument
                        <select value={v.f3} onChange={v.setF3} id="f31569" style={st.input}>
                          <option value="">Any</option>
                          <option value="grant">Grant</option>
                          <option value="services contract">Services contract</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        Closes from <span style={st.lightMuted}>{v.dw?.f4}</span>
                        <input
                          type="date"
                          max="9999-12-31"
                          id="f41569"
                          value={v.f4}
                          onChange={v.setF4}
                          aria-invalid={v.inv?.err?.f4}
                          aria-describedby="e-f41569"
                          style={st.input}
                        />
                      </label>
                      <label style={st.fieldLabel}>
                        Closes by <span style={st.lightMuted}>{v.dw?.f5}</span>
                        <input
                          type="date"
                          max="9999-12-31"
                          id="f51569"
                          value={v.f5}
                          onChange={v.setF5}
                          aria-invalid={v.inv?.err?.f5}
                          aria-describedby="e-f51569"
                          style={st.input}
                        />
                      </label>
                    </div>
                    {v.err?.f4 ? (
                      <p role="alert" id="e-f41569" style={st.fieldError}>
                        {v.err?.f4}
                      </p>
                    ) : null}
                    {v.err?.f5 ? (
                      <p role="alert" id="e-f51569" style={st.fieldError}>
                        {v.err?.f5}
                      </p>
                    ) : null}
                    <p id="fr1569" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.frT}
                    </p>
                    {v.frU ? <p style={st.smallMuted}>{v.frU}</p> : null}
                    {v.frC ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.frGo} style={st.button}>
                          Clear filters
                        </button>
                      </div>
                    ) : null}
                    <ul style={st.plainList}>
                      {(v.res ?? []).map((r: Values, i0: number) => (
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
                              <p style={st.small}>{r?.n}</p>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    <p style={st.small}>
                      Order: earliest known closing time first, then source, then notice number. Calls without a certain closing time come
                      last. The issuer’s name and any payment are not read, so sponsorship cannot buy a place. The first row is not a
                      recommendation.
                    </p>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "center" }}>
                      <p
                        style={{
                          margin: "0",
                          flex: "1 1 190px",
                          minWidth: "0",
                          fontSize: "12px",
                          lineHeight: "1.5",
                          color: "var(--mu)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <strong>Saved search QRY-0007.</strong> {v.qrT}
                      </p>
                      <button type="button" aria-expanded={v.qrP} onClick={v.qrF} style={st.choice}>
                        {v.qrO}
                      </button>
                    </div>
                    {v.qrY ? (
                      <>
                        <p id="qr1569" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.qrR}
                        </p>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Then and now</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("34%")}>
                                  When
                                </th>
                                <th scope="col" style={st.columnHead("66%")}>
                                  Results
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.qrs ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Then and now</div>
                            <ul style={st.plainList}>
                              {(v.qrs ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Results</dt>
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
                        {v.qrU ? <p style={st.smallMuted}>{v.qrU}</p> : null}
                      </>
                    ) : null}
                  </section>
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
                            <strong>Legal form, place, currency and co-financing results</strong>
                            <br />
                            outcome, clause, projectFact
                            <br />
                            <span style={st.muted}>
                              Demo data. The rule is reference code on main, revision eb048075c, checked on 24 Dec 2026. No route, storage
                              or screen uses it.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Sector, applicant role, start date and award range results</strong>
                            <br />
                            outcome
                            <br />
                            <span style={st.muted}>Proposed. Calculated on this page only.</span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Clause numbers and clause texts</strong>
                            <br />
                            clauseNo, clauseText
                            <br />
                            <span style={st.muted}>
                              Demo wording, also clause 5.2 on the first payment. The code on main holds no clause text and no payment date.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Co-financing base</strong>
                            <br />
                            amountRequested
                            <br />
                            <span style={st.muted}>
                              The rule calls the base “budget”. It fits the clause only with the amount requested. Co-financing above that
                              amount is answered with unknown.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Needed before payroll and balances</strong>
                            <br />
                            shortfallMinor, firstBreachOn
                            <br />
                            <span style={st.muted}>
                              CALC-0118, demo data. Needed = the reserve minus the lowest balance. A shortfall is a balance below the
                              reserve. Same rule as the project funding gap on main. For money on payroll day the order is not known, so a
                              range is given (proposed). Open pull request #1896, revision 6bab03412, counts only money expected before that
                              day. Weekends and 15 Feb 2027, a US bank holiday, are refused.
                            </span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>Search order, place and instrument filters</strong>
                            <br />
                            closesAt, source, noticeId
                            <br />
                            <span style={st.muted}>Same reference code on main. The list never reads the profile.</span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>24 hour limit on the age of a refresh</strong>
                            <br />
                            maximumAge
                            <br />
                            <span style={st.muted}>A value from the tests on main, not an approved policy.</span>
                          </li>
                          <li style={st.logEntry}>
                            <strong>
                              Shortlist, notes, decisions, question, saved search, profile versions, disputes, programme and date filters,
                              ending a check when the profile changes
                            </strong>
                            <br />
                            None yet
                            <br />
                            <span style={st.muted}>
                              Proposed. Open pull request #1986, revision 99eea88a7, lists applications of a project, which is not this
                              shortlist. Checked on 24 Dec 2026.
                            </span>
                          </li>
                        </ul>
                      </>
                    ) : null}
                  </div>
                </div>
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What changed, and which checks ended</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p style={st.small}>
                      A new notice revision or profile version ends a check. Ended checks stay readable and are never used again.
                    </p>
                    {v.r4Y ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>NTC-0912, revision 3 to 4 (simulated)</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("23%")}>
                                  Term
                                </th>
                                <th scope="col" style={st.columnHead("24%")}>
                                  Before
                                </th>
                                <th scope="col" style={st.columnHead("26%")}>
                                  After
                                </th>
                                <th scope="col" style={st.columnHead("27%")}>
                                  Effect
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.r34 ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>NTC-0912, revision 3 to 4 (simulated)</div>
                            <ul style={st.plainList}>
                              {(v.r34 ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Before</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>After</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Effect</dt>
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
                      </>
                    ) : null}
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>NTC-0912, revision 2 to 3</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("23%")}>
                              Term
                            </th>
                            <th scope="col" style={st.columnHead("24%")}>
                              Before
                            </th>
                            <th scope="col" style={st.columnHead("26%")}>
                              After
                            </th>
                            <th scope="col" style={st.columnHead("27%")}>
                              Effect
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.r23 ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>NTC-0912, revision 2 to 3</div>
                        <ul style={st.plainList}>
                          {(v.r23 ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Before</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>After</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Effect</dt>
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
                    <h4 style={st.h14}>Checks, newest first</h4>
                    <ul style={st.plainList}>
                      {(v.cks ?? []).map((r: Values, i0: number) => (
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
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Not available</h3>
                      <span style={st.pill}>Unavailable</span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "center" }}>
                      <button type="button" aria-disabled="true" aria-describedby="h11569" style={st.buttonHeld}>
                        ⊘ Apply or submit
                      </button>
                      <p id="h11569" style={{ margin: "0", flex: "1 1 180px", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>
                        GeFi does not apply. POL-FUND r3 allows reading and reviewing demo notices only.
                      </p>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "center" }}>
                      <button type="button" aria-disabled="true" aria-describedby="h21569" style={st.buttonHeld}>
                        ⊘ Contact the issuer
                      </button>
                      <p id="h21569" style={{ margin: "0", flex: "1 1 180px", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>
                        Nothing leaves this workspace.
                      </p>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 12px", alignItems: "center" }}>
                      <button type="button" aria-disabled="true" aria-describedby="h31569" style={st.buttonHeld}>
                        ⊘ Share the shortlist outside
                      </button>
                      <p id="h31569" style={{ margin: "0", flex: "1 1 180px", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>
                        The shortlist is private to the project.
                      </p>
                    </div>
                    <p style={st.tinyMutedText}>Also not offered: award scores, paid placement, loans, equity, introductions.</p>
                  </section>
                </div>
              </div>
            </>
          ) : null}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. “End access” is about M. Haddad.</p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Viewing as
                  <select value={v.who} onChange={v.setWho} id="who1569" style={st.input}>
                    <option value="RL">R. Lindqvist, analyst</option>
                    <option value="AO">A. Okafor, treasurer</option>
                    <option value="MH">M. Haddad, reviewer</option>
                    <option value="JP">J. Park, read-only</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Project
                  <select value={v.pj} onChange={v.setPj} id="pj1569" style={st.input}>
                    <option value="PRJ-023">This project</option>
                    <option value="PRJ-032">Phase 2 project</option>
                  </select>
                </label>
              </div>
              {v.ok ? (
                <>
                  <div style={st.row}>
                    {v.dmN ? (
                      <button type="button" onClick={v.dmNx} style={st.button}>
                        Revision 4 arrives
                      </button>
                    ) : null}
                    {v.dmN ? (
                      <button type="button" onClick={v.dmPt} style={st.button}>
                        Stop the refresh
                      </button>
                    ) : null}
                    {v.dmE ? (
                      <button type="button" onClick={v.dmEn} style={st.button}>
                        End access
                      </button>
                    ) : null}
                  </div>
                  {v.dmL ? <p style={st.tinyMutedText}>{v.dmL}</p> : null}
                </>
              ) : null}
              {v.mDem ? (
                <p id="mdem1569" tabIndex={-1} role="status" style={st.callout}>
                  {v.mDem}
                </p>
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
                {v.logNone ? <p style={st.smallMuted}>Nothing yet. Records made on this page are listed here.</p> : null}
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
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>The co-financing is confirmed. A. Okafor decides next</h3>
          </div>
          <p style={st.lead}>
            In this example A. Okafor answered QST-0011 with USD 12,000.00 of staff time that the project pays, and R. Lindqvist checked
            both calls again (simulated). NTC-0912 now has 7 of 7 conditions met. NTC-0955 stays excluded. The first payment still comes 77
            days after payroll, so USD 45,000.00 is still missing.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the example as A. Okafor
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
            <h3 style={st.h18}>No matching calls</h3>
          </div>
          <p style={st.lead}>
            No call for the United States closes on or before 31 Dec 2026. One call, NTC-0930, is named beside the list, because its closing
            time is not certain. Clear the filters to see every call.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              See the filters with no match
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
            <h3 style={st.h18}>Checking the calls</h3>
          </div>
          <p style={st.lead}>
            The notices and the project facts are being read. No result and no count is shown until every condition has been checked.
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
            <h3 style={st.h18}>Nothing to show</h3>
          </div>
          <p style={st.lead}>There is nothing to show here.</p>
          {v.ok ? (
            <div>
              <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
                See what a person without access sees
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
            <h3 style={st.h18}>Revision 4 of NTC-0912 has arrived</h3>
          </div>
          <p style={st.lead}>
            On 16 Dec 2026, 06:00 UTC (simulated) the highest award fell from USD 150,000 to USD 55,000. ELG-0013 ended and the changed
            condition is marked. The call has to be checked again.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Open it and check again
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
            <h3 style={st.h18}>The refresh did not finish</h3>
          </div>
          <p style={st.lead}>
            The US refresh of 15 Dec 2026, 10:55 UTC stopped at page 4 of 9 (simulated). NTC-0912 has no result until it finishes. The
            shortlist, notes and question are kept.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open it and try the refresh again
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1569() {
  return <IssueScreen issue={1569} screen={Screen} context={Context} view={View} />;
}
