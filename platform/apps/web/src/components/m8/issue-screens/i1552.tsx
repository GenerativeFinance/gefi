"use client";
// #1552 Versioned board and committee report builder
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1552.mjs";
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
        <div style={st.tinyNote}>
          {v.hdP ? <>Reports / RPT-0042</> : null}
          {v.noP ? <>Reports</> : null}
        </div>
        <h2 style={st.title}>
          {v.hdP ? <>Investment committee memo RPT-0042</> : null}
          {v.noP ? <>Report</> : null}
        </h2>
        <p style={st.intro}>
          See whether the memo can be released, read its pages, trace any number and check a saved version. Today in this demo is 15 Dec
          2026. All data is fictional.
        </p>
      </div>
      {v.is?.primary && v.hasR ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.k1l} value={v.k1} note={v.k1s} />
          <Kpi label="Sections included" value={v.k2} note={v.k2s} />
          <Kpi label="Post-money value" value={v.k3} note={v.k3s} />
          <Kpi label="Closing cash, Dec 2028" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.mt ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Can this memo go to the committee?</h3>
              </div>
              <p id="ansE" tabIndex={-1} role="status" style={st.answerLarge}>
                No. PRJ-014 has no run with an approved review in this example, so there is nothing to build.
              </p>
              <p style={st.text}>A valuation or a runway must be reviewed first. Nothing is shown as zero.</p>
              <div style={st.row}>
                <button type="button" onClick={v.ldR} style={st.buttonPrimary}>
                  Load the demo runs
                </button>
              </div>
            </section>
          ) : null}
          {v.hasR ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Can this memo go to the committee?</h3>
                  <span style={st.pill}>Rules calculated here; release is proposed</span>
                </div>
                <p id="ans" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.aT}
                </p>
                {v.dV ? (
                  <>
                    <div
                      style={{
                        border: v.db?.bd,
                        background: v.db?.bg,
                        borderRadius: "6px",
                        padding: "8px 12px",
                        fontSize: "14px",
                        lineHeight: "1.45",
                        fontWeight: "700",
                        color: "var(--tx)",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.db?.t}
                    </div>
                    {v.hasI ? (
                      <>
                        <p style={st.text}>{v.isH}</p>
                        <ul style={st.plainList}>
                          {(v.iss ?? []).map((r: Values, i0: number) => (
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
                              {r?.t}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                    {v.mis ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.retry} style={st.buttonPrimary}>
                          Load the Nov 2028 value again
                        </button>
                      </div>
                    ) : null}
                  </>
                ) : null}
                <p style={st.text}>{v.stand}</p>
                <div style={st.row}>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      fontWeight: "600",
                      flex: "0 1 340px",
                      minWidth: "0",
                    }}
                  >
                    Signed in as (demo)
                    <select value={v.who} onChange={v.setWho} id="who" style={st.input}>
                      <option value="R. Lindqvist">R. Lindqvist, analyst, prepares this report</option>
                      <option value="M. Haddad">M. Haddad, reviewer</option>
                      <option value="K. Osei">K. Osei, independent reviewer</option>
                      <option value="A. Okafor">A. Okafor, treasurer and committee chair</option>
                      <option value="T. Weber">T. Weber, independent validator</option>
                      <option value="J. Park">J. Park, read-only</option>
                    </select>
                  </label>
                  {v.pv ? <p style={st.smallMuted}>J. Park reads approved issues only. A. Okafor grants access.</p> : null}
                </div>
                {v.dV ? (
                  <>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      {v.dIn ? (
                        <div style={st.box}>
                          <h4 style={st.h14}>Leave the downside out</h4>
                          <label style={st.fieldLabel}>
                            Reason, printed in the memo
                            <input
                              type="text"
                              id="why"
                              value={v.why}
                              onChange={v.setWhy}
                              aria-invalid={v.inv?.err?.why}
                              aria-describedby="e-why"
                              style={st.input}
                            />
                          </label>
                          {v.err?.why ? (
                            <p role="alert" id="e-why" style={st.fieldError}>
                              {v.err?.why}
                            </p>
                          ) : null}
                          <div style={st.row}>
                            <button type="button" onClick={v.goOut} style={st.buttonPrimary}>
                              Leave it out with this reason
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {v.dOut ? (
                        <div style={st.box}>
                          <h4 style={st.h14}>The downside is left out</h4>
                          <p style={st.small}>Reason printed in the memo: “{v.rs}”</p>
                          <div style={st.row}>
                            <button type="button" onClick={v.goIn} style={st.button}>
                              Put the downside back in
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {v.canS ? (
                        <div style={st.box}>
                          <h4 style={st.h14}>Save as version {v.nv}</h4>
                          <label style={st.fieldLabel}>
                            {v.corT}
                            <input
                              type="text"
                              id="corr"
                              value={v.corr}
                              onBlur={v.endT}
                              onChange={v.setCorr}
                              aria-invalid={v.inv?.eCorr}
                              aria-describedby="e-corr"
                              style={st.input}
                            />
                          </label>
                          {v.eCorr ? (
                            <p role="alert" id="e-corr" style={st.fieldError}>
                              {v.eCorr}
                            </p>
                          ) : null}
                          {v.cfm ? (
                            <div style={st.row}>
                              <button type="button" onClick={v.cfmGo} style={st.button}>
                                Keep this text for version {v.cv0}
                              </button>
                            </div>
                          ) : null}
                          <p style={st.smallMuted}>{v.svN}</p>
                          {v.svB ? (
                            <div style={st.row}>
                              <button type="button" onClick={v.save} style={st.buttonPrimary}>
                                Save version {v.nv}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      {v.pend ? (
                        <div style={st.box}>
                          <h4 style={st.h14}>Approve version {v.pn}</h4>
                          <p style={st.smallMuted}>{v.apN}</p>
                          <label style={st.fieldLabel}>
                            Reason, kept with the approval
                            <input
                              type="text"
                              id="ar"
                              value={v.ar}
                              onChange={v.setAr}
                              aria-invalid={v.inv?.err?.ar}
                              aria-describedby="e-ar"
                              style={st.input}
                            />
                          </label>
                          {v.err?.ar ? (
                            <p role="alert" id="e-ar" style={st.fieldError}>
                              {v.err?.ar}
                            </p>
                          ) : null}
                          <div style={st.row}>
                            <button type="button" onClick={v.appr} style={st.buttonPrimary}>
                              Approve version {v.pn}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                    {v.mA ? (
                      <p id="mA" tabIndex={-1} role="status" style={st.callout}>
                        {v.mA}
                      </p>
                    ) : null}
                  </>
                ) : null}
                {v.dV ? (
                  <>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.wiX} onClick={v.wiF} style={st.choice}>
                        What would it take to include the downside? {v.wiS}
                      </button>
                    </div>
                    {v.wiO ? (
                      <div style={st.box}>
                        <p style={st.smallMuted}>A what-if on REV-0131. It is for looking only: the draft and the review do not change.</p>
                        <div role="group" aria-label="What-if on REV-0131" style={st.wrap8}>
                          {(v.wis ?? []).map((o: Values, i0: number) => (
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
                        <p id="wiR" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.wiT}
                        </p>
                        <p style={st.smallMuted}>{v.wiD}</p>
                        <p style={st.small}>
                          REV-0131 covers the board cash section only. This committee memo needs its own review, also when REV-0131 is
                          approved.
                        </p>
                      </div>
                    ) : null}
                  </>
                ) : null}
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hSend" style={st.buttonHeld}>
                    ⊘ Send to the committee
                  </button>
                </div>
                <p id="hSend" style={st.tinyMuted}>
                  Unavailable: nothing is sent or published in the pilot. Copies for named people outside are a separate proposal, #1553
                  report copies for one recipient, open.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Read the memo, page by page</h3>
                  <span style={st.pill}>Preview, no PDF is made</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "24px", alignItems: "flex-end" }}>
                  {v.dV ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                      <p style={st.tinyMutedText}>Audience of this preview</p>
                      <div role="group" aria-label="Audience of this preview" style={st.wrap8}>
                        {(v.auds ?? []).map((o: Values, i0: number) => (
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
                  ) : null}
                  <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                    <p style={st.tinyMutedText}>Document</p>
                    <div role="group" aria-label="Document" style={st.wrap8}>
                      {(v.docs ?? []).map((o: Values, i0: number) => (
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
                </div>
                <p style={st.small}>{v.dN}</p>
                <div style={st.row}>
                  <button type="button" onClick={v.pPrev} style={st.button}>
                    Previous page
                  </button>
                  <button type="button" onClick={v.pNext} style={st.button}>
                    Next page
                  </button>
                  <p
                    id="pgS"
                    tabIndex={-1}
                    role="status"
                    style={{
                      margin: "0",
                      fontSize: "13px",
                      lineHeight: "1.5",
                      color: "var(--tx)",
                      fontWeight: "600",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {v.pgT}
                  </p>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      fontWeight: "600",
                      flex: "0 0 150px",
                      minWidth: "0",
                    }}
                  >
                    Table rows on a page
                    <select value={v.per} onChange={v.setPer} id="per" style={st.input}>
                      <option value="8">8 rows</option>
                      <option value="10">10 rows</option>
                      <option value="25">25 rows</option>
                    </select>
                  </label>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <article
                    className={css.paper}
                    aria-label={v.pg?.lab}
                    style={{
                      background: "var(--pcard)",
                      color: "var(--ptx)",
                      borderRadius: "4px",
                      padding: v.ppd,
                      boxShadow: "0 0 0 1px var(--pln2), 6px 6px 0 0 var(--ln)",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                      minWidth: "0",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        gap: "2px 12px",
                        fontSize: "12px",
                        lineHeight: "1.5",
                        color: "var(--pmu)",
                        borderBottom: "1px solid var(--pln2)",
                        paddingBottom: "6px",
                      }}
                    >
                      <span>RPT-0042 · Northwind Analytics (demo) · {v.pg?.aud}</span>
                      <span className={css.num}>
                        Page {v.pg?.no} of {v.pg?.of}
                      </span>
                    </div>
                    <div
                      style={{
                        border: v.pb?.bd,
                        background: v.pb?.bg,
                        borderRadius: "6px",
                        padding: "8px 12px",
                        fontSize: "13px",
                        lineHeight: "1.45",
                        fontWeight: "700",
                        color: "var(--ptx)",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.pb?.t}
                    </div>
                    <h4 id="pgH" tabIndex={-1} style={{ margin: "0", fontSize: "18px", lineHeight: "1.3", color: "var(--ptx)" }}>
                      {v.pg?.title}
                    </h4>
                    {v.pg?.blk ? (
                      <p
                        style={{
                          margin: "0",
                          border: "1px dashed var(--pbad)",
                          padding: "8px 10px",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          color: "var(--pbad)",
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.pg?.blk}
                      </p>
                    ) : null}
                    {v.pg?.sum ? (
                      <>
                        <p
                          style={{
                            margin: "0",
                            fontSize: "12px",
                            lineHeight: "1.5",
                            color: "var(--pmu)",
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.pg?.d0}
                        </p>
                        <p
                          style={{
                            margin: "0",
                            fontSize: "12px",
                            lineHeight: "1.5",
                            color: "var(--pmu)",
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.pg?.d1}
                        </p>
                        <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                          {(v.pg?.cl ?? []).map((r: Values, i0: number) => (
                            <li key={i0}>
                              <button
                                type="button"
                                id={r?.id}
                                aria-label={r?.al}
                                onClick={r?.go}
                                className={css.num}
                                style={{
                                  minHeight: "44px",
                                  width: "100%",
                                  padding: "0",
                                  border: "0",
                                  background: "transparent",
                                  color: "var(--plinkh)",
                                  font: "inherit",
                                  fontSize: "13px",
                                  lineHeight: "1.5",
                                  textAlign: "left",
                                  textDecoration: "underline",
                                  textDecorationStyle: "dotted",
                                  textUnderlineOffset: "3px",
                                  cursor: "pointer",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.t}
                              </button>
                            </li>
                          ))}
                        </ul>
                        <p
                          style={{
                            margin: "0",
                            fontSize: "13px",
                            lineHeight: "1.5",
                            color: "var(--ptx)",
                            fontWeight: "700",
                            overflowWrap: "anywhere",
                          }}
                        >
                          Dates
                        </p>
                        <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "0px" }}>
                          {(v.pg?.fa ?? []).map((r: Values, i0: number) => (
                            <li key={i0}>
                              <button
                                type="button"
                                id={r?.id}
                                aria-label={r?.al}
                                onClick={r?.go}
                                className={css.num}
                                style={{
                                  minHeight: "44px",
                                  width: "100%",
                                  padding: "0",
                                  border: "0",
                                  background: "transparent",
                                  color: "var(--plinkh)",
                                  font: "inherit",
                                  fontSize: "13px",
                                  lineHeight: "1.5",
                                  textAlign: "left",
                                  textDecoration: "underline",
                                  textDecorationStyle: "dotted",
                                  textUnderlineOffset: "3px",
                                  cursor: "pointer",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.t}
                              </button>
                            </li>
                          ))}
                        </ul>
                        {v.pg?.cor ? (
                          <p
                            style={{
                              margin: "0",
                              fontSize: "13px",
                              lineHeight: "1.5",
                              color: "var(--ptx)",
                              fontWeight: "600",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {v.pg?.cor}
                          </p>
                        ) : null}
                        <p
                          style={{
                            margin: "0",
                            fontSize: "13px",
                            lineHeight: "1.5",
                            color: "var(--ptx)",
                            fontWeight: "700",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.pg?.inc}
                        </p>
                        <ul style={st.plainList}>
                          {(v.pg?.ex ?? []).map((r: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                fontSize: "13px",
                                lineHeight: "1.5",
                                borderLeft: "3px solid var(--pwa)",
                                paddingLeft: "8px",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {r?.t}
                            </li>
                          ))}
                        </ul>
                        <p
                          style={{
                            margin: "0",
                            fontSize: "12px",
                            lineHeight: "1.5",
                            color: "var(--pmu)",
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.pg?.sc}
                        </p>
                      </>
                    ) : null}
                    {v.pg?.ch ? (
                      <>
                        <div role="img" aria-label={v.pg?.alt} style={st.stack6}>
                          <div
                            style={{
                              position: "relative",
                              height: "220px",
                              borderBottom: "2px solid var(--ptx)",
                              borderLeft: "1px solid var(--pln2)",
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
                                y1={v.pg?.my}
                                y2={v.pg?.my}
                                stroke="var(--pwa)"
                                strokeWidth="2"
                                strokeDasharray="6 4"
                                vectorEffect="non-scaling-stroke"
                              />
                              <path d={v.pg?.cd} stroke="var(--plink)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                            </svg>
                            <span
                              style={{
                                position: "absolute",
                                right: "8px",
                                top: "8px",
                                fontSize: "12px",
                                color: "var(--plink)",
                                fontWeight: "700",
                              }}
                            >
                              Month-end cash, solid line
                            </span>
                            <span
                              style={{
                                position: "absolute",
                                left: "8px",
                                bottom: v.pg?.mb,
                                fontSize: "12px",
                                lineHeight: "16px",
                                color: "var(--pwa)",
                                fontWeight: "700",
                              }}
                            >
                              {v.minT}
                            </span>
                          </div>
                          <div
                            className={css.num}
                            style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--pmu)" }}
                          >
                            <span>{v.pg?.c0}</span>
                            <span style={{ textAlign: "right" }}>{v.pg?.c1}</span>
                          </div>
                        </div>
                        <p
                          style={{
                            margin: "0",
                            fontSize: "13px",
                            lineHeight: "1.5",
                            color: "var(--ptx)",
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.pg?.alt}
                        </p>
                        <p
                          style={{
                            margin: "0",
                            fontSize: "12px",
                            lineHeight: "1.5",
                            color: "var(--pmu)",
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.pg?.nx}
                        </p>
                      </>
                    ) : null}
                    {v.pg?.t3 ? (
                      <table
                        className={css.num}
                        style={{
                          width: "100%",
                          tableLayout: "fixed",
                          borderCollapse: "collapse",
                          fontSize: v.nfs,
                          lineHeight: "1.45",
                          color: "var(--ptx)",
                        }}
                      >
                        <caption style={{ textAlign: "left", fontSize: "12px", color: "var(--pmu)", padding: "0 4px 4px" }}>
                          {v.pg?.src}
                        </caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                width: "28%",
                                textAlign: "left",
                                verticalAlign: "bottom",
                                padding: "6px 4px",
                                fontSize: "12px",
                                fontWeight: "700",
                                color: "var(--ptx)",
                                borderBottom: "2px solid var(--ptx)",
                              }}
                            >
                              Month
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "34%",
                                textAlign: "right",
                                verticalAlign: "bottom",
                                padding: "6px 4px",
                                fontSize: "12px",
                                fontWeight: "700",
                                color: "var(--ptx)",
                                borderBottom: "2px solid var(--ptx)",
                              }}
                            >
                              Change, USD
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "38%",
                                textAlign: "right",
                                verticalAlign: "bottom",
                                padding: "6px 4px",
                                fontSize: "12px",
                                fontWeight: "700",
                                color: "var(--ptx)",
                                borderBottom: "2px solid var(--ptx)",
                              }}
                            >
                              Month-end cash, USD
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.pg?.rows ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  padding: "4px",
                                  fontWeight: "500",
                                  borderBottom: "1px solid var(--pln2)",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.a}
                                {r?.mk}
                              </th>
                              <td style={{ padding: "0 2px", textAlign: "right", borderBottom: "1px solid var(--pln2)" }}>
                                {r?.h1 ? (
                                  <button
                                    type="button"
                                    id={r?.x1?.id}
                                    aria-label={r?.x1?.al}
                                    onClick={r?.x1?.go}
                                    className={css.num}
                                    style={{
                                      minHeight: "44px",
                                      width: "100%",
                                      padding: "0",
                                      border: "0",
                                      background: "transparent",
                                      color: "var(--plinkh)",
                                      font: "inherit",
                                      fontSize: v.nfs,
                                      lineHeight: "1.5",
                                      textAlign: "right",
                                      whiteSpace: "nowrap",
                                      textDecoration: "underline",
                                      textDecorationStyle: "dotted",
                                      textUnderlineOffset: "3px",
                                      cursor: "pointer",
                                      overflowWrap: "anywhere",
                                    }}
                                  >
                                    {r?.x1?.t}
                                  </button>
                                ) : null}
                                {r?.n1 ? <span style={{ fontSize: "12px", color: "var(--pmu)" }}>none</span> : null}
                              </td>
                              <td style={{ padding: "0 2px", textAlign: "right", borderBottom: "1px solid var(--pln2)" }}>
                                <button
                                  type="button"
                                  id={r?.x2?.id}
                                  aria-label={r?.x2?.al}
                                  onClick={r?.x2?.go}
                                  className={css.num}
                                  style={{
                                    minHeight: "44px",
                                    width: "100%",
                                    padding: "0",
                                    border: "0",
                                    background: "transparent",
                                    color: "var(--plinkh)",
                                    font: "inherit",
                                    fontSize: v.nfs,
                                    lineHeight: "1.5",
                                    textAlign: "right",
                                    whiteSpace: "nowrap",
                                    textDecoration: "underline",
                                    textDecorationStyle: "dotted",
                                    textUnderlineOffset: "3px",
                                    cursor: "pointer",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {r?.x2?.t}
                                </button>
                              </td>
                            </tr>
                          ))}
                          {v.pg?.tot ? (
                            <tr>
                              <th
                                scope="row"
                                style={{ textAlign: "left", padding: "4px", fontWeight: "700", borderTop: "2px solid var(--ptx)" }}
                              >
                                {v.pg?.totL}
                              </th>
                              <td />
                              <td style={{ padding: "0 4px", textAlign: "right", fontWeight: "700", borderTop: "2px solid var(--ptx)" }}>
                                <button
                                  type="button"
                                  id={v.pg?.t?.id}
                                  aria-label={v.pg?.t?.al}
                                  onClick={v.pg?.t?.go}
                                  className={css.num}
                                  style={{
                                    minHeight: "44px",
                                    width: "100%",
                                    padding: "0",
                                    border: "0",
                                    background: "transparent",
                                    color: "var(--plinkh)",
                                    font: "inherit",
                                    fontSize: v.nfs,
                                    lineHeight: "1.5",
                                    textAlign: "right",
                                    whiteSpace: "nowrap",
                                    textDecoration: "underline",
                                    textDecorationStyle: "dotted",
                                    textUnderlineOffset: "3px",
                                    cursor: "pointer",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {v.pg?.t?.t}
                                </button>
                              </td>
                            </tr>
                          ) : null}
                        </tbody>
                      </table>
                    ) : null}
                    {v.pg?.t2 ? (
                      <table
                        className={css.num}
                        style={{
                          width: "100%",
                          tableLayout: "fixed",
                          borderCollapse: "collapse",
                          fontSize: v.nfs,
                          lineHeight: "1.45",
                          color: "var(--ptx)",
                        }}
                      >
                        <caption style={{ textAlign: "left", fontSize: "12px", color: "var(--pmu)", padding: "0 4px 4px" }}>
                          {v.pg?.src}
                        </caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              style={{
                                width: "52%",
                                textAlign: "left",
                                verticalAlign: "bottom",
                                padding: "6px 4px",
                                fontSize: "12px",
                                fontWeight: "700",
                                color: "var(--ptx)",
                                borderBottom: "2px solid var(--ptx)",
                              }}
                            >
                              Item
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "48%",
                                textAlign: "right",
                                verticalAlign: "bottom",
                                padding: "6px 4px",
                                fontSize: "12px",
                                fontWeight: "700",
                                color: "var(--ptx)",
                                borderBottom: "2px solid var(--ptx)",
                              }}
                            >
                              Amount, USD
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.pg?.rows ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  padding: "4px",
                                  fontWeight: "500",
                                  borderBottom: "1px solid var(--pln2)",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.a}
                                {r?.mk}
                              </th>
                              <td style={{ padding: "0 2px", textAlign: "right", borderBottom: "1px solid var(--pln2)" }}>
                                <button
                                  type="button"
                                  id={r?.x1?.id}
                                  aria-label={r?.x1?.al}
                                  onClick={r?.x1?.go}
                                  className={css.num}
                                  style={{
                                    minHeight: "44px",
                                    width: "100%",
                                    padding: "0",
                                    border: "0",
                                    background: "transparent",
                                    color: "var(--plinkh)",
                                    font: "inherit",
                                    fontSize: v.nfs,
                                    lineHeight: "1.5",
                                    textAlign: "right",
                                    whiteSpace: "nowrap",
                                    textDecoration: "underline",
                                    textDecorationStyle: "dotted",
                                    textUnderlineOffset: "3px",
                                    cursor: "pointer",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {r?.x1?.t}
                                </button>
                              </td>
                            </tr>
                          ))}
                          {v.pg?.tot ? (
                            <tr>
                              <th
                                scope="row"
                                style={{ textAlign: "left", padding: "4px", fontWeight: "700", borderTop: "2px solid var(--ptx)" }}
                              >
                                {v.pg?.totL}
                              </th>
                              <td style={{ padding: "0 4px", textAlign: "right", fontWeight: "700", borderTop: "2px solid var(--ptx)" }}>
                                <button
                                  type="button"
                                  id={v.pg?.t?.id}
                                  aria-label={v.pg?.t?.al}
                                  onClick={v.pg?.t?.go}
                                  className={css.num}
                                  style={{
                                    minHeight: "44px",
                                    width: "100%",
                                    padding: "0",
                                    border: "0",
                                    background: "transparent",
                                    color: "var(--plinkh)",
                                    font: "inherit",
                                    fontSize: v.nfs,
                                    lineHeight: "1.5",
                                    textAlign: "right",
                                    whiteSpace: "nowrap",
                                    textDecoration: "underline",
                                    textDecorationStyle: "dotted",
                                    textUnderlineOffset: "3px",
                                    cursor: "pointer",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {v.pg?.t?.t}
                                </button>
                              </td>
                            </tr>
                          ) : null}
                        </tbody>
                      </table>
                    ) : null}
                    {v.pg?.carry ? (
                      <p
                        style={{
                          margin: "0",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          color: "var(--ptx)",
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.pg?.carry}
                      </p>
                    ) : null}
                    {v.pg?.hasN ? (
                      <div
                        style={{
                          borderTop: "1px solid var(--pln2)",
                          paddingTop: "8px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                        }}
                      >
                        {(v.pg?.notes ?? []).map((r: Values, i0: number) => (
                          <p
                            key={i0}
                            style={{
                              margin: "0",
                              fontSize: "12px",
                              lineHeight: "1.5",
                              color: "var(--pmu)",
                              fontWeight: "400",
                              overflowWrap: "anywhere",
                            }}
                          >
                            [{r?.n}] {r?.t}
                          </p>
                        ))}
                      </div>
                    ) : null}
                  </article>
                  <div style={st.stack12min}>
                    <div style={st.box}>
                      <h4 id="trH" tabIndex={-1} style={{ margin: "0", fontSize: "14px", lineHeight: "1.4", overflowWrap: "anywhere" }}>
                        Where this comes from: {v.trT}
                      </h4>
                      {v.trOk ? (
                        <>
                          <span
                            className={css.num}
                            style={{ fontSize: "16px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                          >
                            {v.trV}
                          </span>
                          <dl style={st.factList}>
                            {(v.trL ?? []).map((d: Values, i0: number) => (
                              <div key={i0} style={st.factRow}>
                                <dt style={st.factLabel}>{d?.k}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {d?.v}
                                </dd>
                              </div>
                            ))}
                          </dl>
                          {v.trHC ? (
                            <>
                              <p style={st.small}>Notes that go with it</p>
                              <ul style={st.plainList}>
                                {(v.trC ?? []).map((r: Values, i0: number) => (
                                  <li
                                    key={i0}
                                    style={{
                                      borderLeft: "3px solid var(--mu)",
                                      paddingLeft: "10px",
                                      fontSize: "14px",
                                      lineHeight: "1.5",
                                      overflowWrap: "anywhere",
                                    }}
                                  >
                                    {r?.t}
                                  </li>
                                ))}
                              </ul>
                            </>
                          ) : null}
                          <div style={st.row}>
                            <button type="button" onClick={v.trB} style={st.button}>
                              Back to it on the page
                            </button>
                          </div>
                        </>
                      ) : null}
                      {v.trNo ? (
                        <p style={st.smallMuted}>
                          This document does not contain that figure. Choose another underlined figure or sentence on the page.
                        </p>
                      ) : null}
                    </div>
                    <div style={st.box}>
                      <h4 style={st.h14}>About {v.docN}</h4>
                      <dl style={st.factList}>
                        {(v.df ?? []).map((d: Values, i0: number) => (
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
                </div>
              </section>
              {v.dV ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What this report is, and what it leaves out</h3>
                    <span style={st.pill}>Definition and templates are proposed</span>
                  </div>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Sections of the open draft</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("16%")}>
                            Section
                          </th>
                          <th scope="col" style={st.columnHead("26%")}>
                            Source and review
                          </th>
                          <th scope="col" style={st.columnHead("38%")}>
                            In the memo
                          </th>
                          <th scope="col" style={st.columnHead("20%", "right")}>
                            Total, USD
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.secs ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th
                              scope="row"
                              style={{
                                overflowWrap: "anywhere",
                                textAlign: "left",
                                verticalAlign: "top",
                                padding: "10px 12px",
                                fontWeight: "600",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cell}>
                              {r?.b}
                            </td>
                            <td className={css.num} style={st.cell}>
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
                      <div style={st.strong14}>Sections of the open draft</div>
                      <ul style={st.plainList}>
                        {(v.secs ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={{ overflowWrap: "anywhere", fontWeight: "600", fontSize: "14px" }}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Source and review</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>In the memo</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Total, USD</dt>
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
                  <p style={st.smallMuted}>Section totals are never added together: a valuation and a cash balance do not make one sum.</p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Committee template
                      <select value={v.tpl} onChange={v.setTpl} id="tpl" style={st.input}>
                        <option value="IC-r2">IC-r2: each sentence must match its source</option>
                        <option value="IC-r1">IC-r1: sentences typed by hand (old)</option>
                      </select>
                    </label>
                    <p style={st.smallMuted}>{v.tpls}</p>
                  </div>
                  {v.mC ? (
                    <p id="mC" tabIndex={-1} role="status" style={st.callout}>
                      {v.mC}
                    </p>
                  ) : null}
                </section>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Versions, and a check that nothing changed</h3>
                  <span style={st.pill}>Simulated here; proposed for the product</span>
                </div>
                <ul style={st.plainList}>
                  {(v.vl ?? []).map((v_0: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                      }}
                    >
                      <div
                        style={{
                          border: v_0?.b?.bd,
                          background: v_0?.b?.bg,
                          borderRadius: "6px",
                          padding: "8px 12px",
                          fontSize: "14px",
                          lineHeight: "1.45",
                          fontWeight: "700",
                          color: "var(--tx)",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v_0?.b?.t}
                      </div>
                      <p style={st.small}>{v_0?.p}</p>
                      {v_0?.c ? (
                        <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                          {v_0?.c}
                        </p>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" onClick={v_0?.read} style={st.button}>
                          Read version {v_0?.n}
                        </button>
                        <p style={st.tinyMutedText}>Demo fingerprint {v_0?.f}</p>
                      </div>
                    </li>
                  ))}
                </ul>
                {v.dV ? (
                  <p style={st.smallMuted}>
                    Borders: dashed with stripes for a draft, dotted while waiting, solid for an approved issue, double for a corrected
                    issue, thin and grey when replaced, out of date or no longer open to approval.
                  </p>
                ) : null}
                <div style={st.box}>
                  <h4 style={st.h14}>Reopen a saved version and check it</h4>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end" }}>
                    <div role="group" aria-label="Version to reopen" style={st.wrap8}>
                      {(v.cvs ?? []).map((o: Values, i0: number) => (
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
                    <label
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "4px",
                        fontSize: "13px",
                        fontWeight: "600",
                        flex: "0 1 380px",
                        minWidth: "0",
                      }}
                    >
                      Change something first
                      <select value={v.ckk} onChange={v.setCkk} id="ckk" style={st.input}>
                        <option value="none">Nothing: check it as saved</option>
                        <option value="byte">One digit in the table file</option>
                        <option value="chart">The chart, swapped for the downside chart</option>
                        <option value="chart2">The swapped chart, and a rewritten contents list</option>
                        <option value="manifest">The contents list</option>
                        <option value="missing">The table file, removed</option>
                        <option value="extra">An extra file, added</option>
                        <option value="dup">The table file, added twice</option>
                        <option value="aud">Another audience: opened as a board report</option>
                        <option value="oldap">The approval, taken from another version</option>
                        <option value="inputs">The approval, after the source inputs changed</option>
                      </select>
                    </label>
                    <button type="button" onClick={v.ckGo} style={st.buttonPrimary}>
                      Reopen version {v.cvN} and check
                    </button>
                  </div>
                  {v.ckO ? (
                    <div
                      id="ckR"
                      tabIndex={-1}
                      role="status"
                      style={{
                        border: `1px solid ${v.ckC}`,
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
                      <strong>{v.ckT}</strong>
                      <ul style={st.plainList}>
                        {(v.ckL ?? []).map((r: Values, i0: number) => (
                          <li
                            key={i0}
                            style={{
                              borderLeft: `3px solid ${r?.c}`,
                              paddingLeft: "10px",
                              fontSize: "14px",
                              lineHeight: "1.5",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {r?.t}
                          </li>
                        ))}
                      </ul>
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
                      <p style={st.smallMuted}>{v.ckE}</p>
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.cfX} onClick={v.cfF} style={st.choice}>
                          {v.cfB}
                        </button>
                      </div>
                      {v.cfO ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>Contents list of version {v.cvN}, file by file</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("22%")}>
                                    File
                                  </th>
                                  <th scope="col" style={st.columnHead("27%")}>
                                    Fingerprint recorded
                                  </th>
                                  <th scope="col" style={st.columnHead("27%")}>
                                    Fingerprint found
                                  </th>
                                  <th scope="col" style={st.columnHead("24%")}>
                                    Result
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.cf ?? []).map((r: Values, i0: number) => (
                                  <tr key={i0}>
                                    <th
                                      scope="row"
                                      style={{
                                        overflowWrap: "anywhere",
                                        textAlign: "left",
                                        verticalAlign: "top",
                                        padding: "10px 12px",
                                        fontWeight: "600",
                                        borderBottom: "1px solid var(--ln)",
                                      }}
                                    >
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
                              <div style={st.strong14}>Contents list of version {v.cvN}, file by file</div>
                              <ul style={st.plainList}>
                                {(v.cf ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={{ overflowWrap: "anywhere", fontWeight: "600", fontSize: "14px" }}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Fingerprint recorded</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Fingerprint found</dt>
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
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Do the report data, table file and pages agree?</h3>
                  <span style={st.pill}>Simulated here; proposed for the product</span>
                </div>
                <p id="rcA" tabIndex={-1} role="status" style={st.answer}>
                  {v.rcT}
                </p>
                <div role="group" aria-label="Try a fault in one output" style={st.wrap8}>
                  {(v.flt ?? []).map((o: Values, i0: number) => (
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
                  <button type="button" aria-pressed={v.rcP} onClick={v.rcF} style={st.choice}>
                    {v.rcB}
                  </button>
                  <button type="button" aria-pressed={v.tfX} onClick={v.tfF} style={st.choice}>
                    {v.tfB}
                  </button>
                </div>
                {v.rcO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.rcC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("25%")}>
                              Check
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Report data
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Table file
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Pages
                            </th>
                            <th scope="col" style={st.columnHead("15%")}>
                              Result
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.rc ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  overflowWrap: "anywhere",
                                  textAlign: "left",
                                  verticalAlign: "top",
                                  padding: "10px 12px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                {r?.n}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.j}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.c}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.g}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.r}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>{v.rcC}</div>
                        <ul style={st.plainList}>
                          {(v.rc ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={{ overflowWrap: "anywhere", fontWeight: "600", fontSize: "14px" }}>{r?.n}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Report data</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.j}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Table file</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Pages</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.g}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Result</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.r}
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
                {v.tfO ? (
                  <>
                    {v.wide ? (
                      <table
                        className={css.table}
                        style={{
                          width: "100%",
                          tableLayout: "fixed",
                          borderCollapse: "separate",
                          borderSpacing: "0",
                          border: "1px solid var(--ln)",
                          borderRadius: "10px",
                          fontSize: "13px",
                          lineHeight: "1.45",
                          color: "var(--tx)",
                        }}
                      >
                        <caption style={st.caption}>{v.tfC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("28%")}>
                              Row in the table file
                            </th>
                            <th scope="col" style={st.columnHead("20%", "right")}>
                              Amount
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Status
                            </th>
                            <th scope="col" style={st.columnHead("32%")}>
                              Run or recorded digest
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.tf ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  overflowWrap: "anywhere",
                                  textAlign: "left",
                                  verticalAlign: "top",
                                  padding: "10px 12px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cellRight}>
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
                        <div style={st.strong14}>{v.tfC}</div>
                        <ul style={st.plainList}>
                          {(v.tf ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={{ overflowWrap: "anywhere", fontWeight: "600", fontSize: "14px" }}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Amount</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Status</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Run or recorded digest</dt>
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
                {v.dV ? (
                  <>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Label of the investment row in the valuation
                        <input
                          type="text"
                          id="lb"
                          value={v.lb}
                          onBlur={v.endT}
                          onChange={v.setLb}
                          aria-invalid={v.inv?.eLb}
                          aria-describedby="e-lb"
                          style={st.input}
                        />
                      </label>
                      <div
                        style={{
                          border: "1px solid var(--ln)",
                          borderRadius: "8px",
                          padding: "12px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          minWidth: "0",
                        }}
                      >
                        <p style={st.tinyMutedText}>Written to the table file as</p>
                        <span
                          className={css.num}
                          style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                        >
                          {v.lbC}
                        </span>
                        <p style={st.tinyMutedText}>{v.lbN}</p>
                      </div>
                    </div>
                    {v.eLb ? (
                      <p role="alert" id="e-lb" style={st.fieldError}>
                        {v.eLb}
                      </p>
                    ) : null}
                    {v.mF ? (
                      <p id="mF" tabIndex={-1} role="status" style={st.callout}>
                        {v.mF}
                      </p>
                    ) : null}
                  </>
                ) : null}
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hPdf" style={st.buttonHeld}>
                    ⊘ Make the PDF and workbook files
                  </button>
                </div>
                <p id="hPdf" style={st.tinyMuted}>
                  Unavailable: no tagged PDF or workbook is made anywhere in GeFi for this memo. The pages and the table file are calculated
                  here to show the checks.
                </p>
              </section>
              {v.dV ? (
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
                          <strong>Pre-money value, new investment, post-money value</strong>
                          <br />
                          RUN-2301: impliedPreMoneyMinor, investmentMinor, impliedPostMoneyMinor
                          <br />
                          <span style={st.muted}>Demo valuation run, reviewed in REV-0118. Exact cents.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Opening cash, monthly changes, month-end cash</strong>
                          <br />
                          RUN-2302: openingCashMinor, periods, closingMinor
                          <br />
                          <span style={st.muted}>Demo runway run, reviewed in REV-0118. 24 months from Jan 2027.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>First month-end below the minimum</strong>
                          <br />
                          RUN-2302: thresholdCrossing
                          <br />
                          <span style={st.muted}>Strictly below USD 1,000,000. Equal to it is not below.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Downside opening cash, net change and closing cash</strong>
                          <br />
                          RUN-2292: A-01, netCashFlow, cash
                          <br />
                          <span style={st.muted}>Demo run on ASM-0007 v4, in review as REV-0131, scope: board cash section.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Reasons that keep a memo a draft</strong>
                          <br />
                          blocked
                          <br />
                          <span style={st.muted}>
                            Rules for figures: open pull request #1861, not merged. Proposed on this board as well: a left-out section needs
                            a reason, a missing value blocks approval, a sentence must match its source, and a correction must say what was
                            wrong.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Versions, named approver, approval of the report, charts and pages in a package</strong>
                          <br />
                          version, approver, approval, chart, pages
                          <br />
                          <span style={st.muted}>
                            Proposed here. They exist nowhere in the product. Open pull request #1861 proposes a data file, a table file and
                            a readable page with charts, and checks all three.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Demo fingerprint</strong>
                          <br />
                          fingerprint
                          <br />
                          <span style={st.muted}>
                            Calculated on this page from the content. It shows that something changed. It is not a security digest.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Template names IC-r1, IC-r2, BC-r1, RR-r1; dates of version 1; reasons</strong>
                          <br />
                          template, savedAt, approvedAt
                          <br />
                          <span style={st.muted}>New demo values.</span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
              {v.pv ? (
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
                          <strong>Pre-money value, new investment, post-money value</strong>
                          <br />
                          RUN-2301: impliedPreMoneyMinor, investmentMinor, impliedPostMoneyMinor
                          <br />
                          <span style={st.muted}>Demo valuation run, reviewed in REV-0118. Exact cents.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Opening cash, monthly changes, month-end cash</strong>
                          <br />
                          RUN-2302: openingCashMinor, periods, closingMinor
                          <br />
                          <span style={st.muted}>Demo runway run, reviewed in REV-0118. 24 months from Jan 2027.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>First month-end below the minimum</strong>
                          <br />
                          RUN-2302: thresholdCrossing
                          <br />
                          <span style={st.muted}>Strictly below USD 1,000,000. Equal to it is not below.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Versions, named approver, approval of the report, charts and pages in a package</strong>
                          <br />
                          version, approver, approval, chart, pages
                          <br />
                          <span style={st.muted}>
                            Proposed here. They exist nowhere in the product. Open pull request #1861 proposes a data file, a table file and
                            a readable page with charts, and checks all three.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Demo fingerprint</strong>
                          <br />
                          fingerprint
                          <br />
                          <span style={st.muted}>
                            Calculated on this page from the content. It shows that something changed. It is not a security digest.
                          </span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
              <section aria-label="Demo conditions" style={st.dashedPanel}>
                <h4 style={st.h14}>Demo conditions</h4>
                <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
                <div style={st.row}>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                      fontWeight: "600",
                      flex: "0 1 380px",
                      minWidth: "0",
                    }}
                  >
                    What happened to the sources
                    <select value={v.cond} onChange={v.setCond} id="cond" style={st.input}>
                      <option value="none">Nothing: as recorded</option>
                      <option value="inputs">Series B dilution changed from 20% to 25%</option>
                      <option value="cad">The new investment was supplied in CAD</option>
                      <option value="missing">The value for Nov 2028 could not be loaded</option>
                    </select>
                  </label>
                </div>
                {v.cdN ? <p style={st.smallMuted}>{v.cdN}</p> : null}
              </section>
              {v.dV ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? (
                    <p style={st.smallMuted}>
                      Nothing yet. Changes to the draft, saves, approvals, checks and refusals are listed here. Reading is not.
                    </p>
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
              {v.pv ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.resP} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  <p style={st.smallMuted}>The list of actions is not shown to a read-only person.</p>
                </section>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Version 2 is saved and waits for approval</h3>
          </div>
          <p style={st.lead}>
            It leaves the downside out, with the reason printed, and corrects one wrong month in version 1. M. Haddad is the named approver
            and gives a reason. This is a demo: it is saved on this page only and nothing is sent.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the approval as M. Haddad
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
            <h3 style={st.h18}>No approved runs to report</h3>
          </div>
          <p style={st.lead}>
            PRJ-014 has no run with an approved review in this example. A valuation or a runway must be reviewed before a memo can be built.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page without approved runs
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
            <h3 style={st.h18}>Building the report</h3>
          </div>
          <p style={st.lead}>
            Reading the approved runs and their reviews. Totals appear only when every value of a section is there. This state is for the
            demo; the calculation itself is instant.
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
            <h3 style={st.h18}>You cannot view this report</h3>
          </div>
          <p style={st.lead}>
            This page shows no title, amount or reason to someone without access. A. Okafor grants access. In this demo, J. Park can read
            approved issues only.
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimaryBase}>
              See the page as J. Park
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
            <h3 style={st.h18}>The source inputs changed</h3>
          </div>
          <p style={st.lead}>
            Series B dilution is now 25%, not 20%. REV-0118 approved the earlier inputs, so the draft is blocked and the approval of version
            1 is out of date. The amounts shown still come from the earlier inputs. M. Haddad reviews the changed pair, then R. Lindqvist
            saves a new version.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See what is blocked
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
            <h3 style={st.h18}>One value could not be loaded</h3>
          </div>
          <p style={st.lead}>
            The value for Nov 2028 is missing. The cash runway stays in the memo, marked as blocked, and its total says Incomplete. A
            missing value is never shown as zero. R. Lindqvist can load it again.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the incomplete section
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1552() {
  return <IssueScreen issue={1552} screen={Screen} context={Context} view={View} />;
}
