"use client";
// #1567 Official notice drawer and freshness
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1567.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · Funding</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/funding (notice drawer, proposed)</div>
        <h2 style={st.title}>Official grant notices</h2>
        <p style={st.intro}>
          Read a notice, see what changed, and see whether it can be relied on today. This is a proposed screen with fictional data. It
          reads no live source and contacts no issuer.
        </p>
      </div>
      {v.is?.primary ? <></> : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.okO ? (
            <>
              {v.simO ? (
                <div
                  style={{
                    border: "1px dashed var(--wa)",
                    borderRadius: "10px",
                    padding: "12px 14px",
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "10px",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <span
                    className={css.num}
                    style={{ flex: "1 1 240px", minWidth: "0", fontSize: "14px", lineHeight: "1.5", overflowWrap: "anywhere" }}
                  >
                    {v.simT}
                  </span>
                  <button type="button" onClick={v.simX} style={st.button}>
                    Back to 15 Dec 2026, 11:00 UTC
                  </button>
                </div>
              ) : null}
              <div style={st.kpiGrid}>
                <Kpi label="Closes" value={v.k1} note={v.k1s} />
                <Kpi label="Award range" value={v.k2} note={v.k2s} />
                <Kpi label="Last complete refresh" value={v.k3} note={v.k3s} />
                <Kpi label="Revision" value={v.k4} note={v.k4s} />
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>{v.qT}</h3>
                  <span style={st.pill}>Demo data. The link to export is proposed</span>
                </div>
                <p
                  id="out1567"
                  tabIndex={-1}
                  role="status"
                  style={{
                    margin: "0",
                    fontSize: "20px",
                    lineHeight: "1.5",
                    color: "var(--tx)",
                    fontWeight: "700",
                    overflowWrap: "anywhere",
                  }}
                >
                  {v.oH}
                </p>
                <p style={st.text}>{v.oP}</p>
                {v.oCO ? <p style={st.text}>{v.oC}</p> : null}
                {v.oBO ? (
                  <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>{v.oB}</p>
                ) : null}
                <p style={st.text}>{v.oN}</p>
                <h4 style={st.h14}>Why export is on hold: two separate locks</h4>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                    gap: "10px",
                    alignItems: "start",
                  }}
                >
                  <div
                    style={{
                      border: "1px solid var(--ln)",
                      borderTop: `4px solid ${v.l1c}`,
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      minWidth: "0",
                    }}
                  >
                    <span style={st.tinyLabel}>Lock 1. Freshness: is the notice confirmed and still open?</span>
                    <span id="l11567" style={{ fontSize: "16px", lineHeight: "1.4", fontWeight: "700", color: v.l1c }}>
                      {v.l1a}
                    </span>
                    <span className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                      {v.l1b}
                    </span>
                  </div>
                  <div
                    style={{
                      border: "1px solid var(--ln)",
                      borderTop: `4px solid ${v.l2c}`,
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      minWidth: "0",
                    }}
                  >
                    <span style={st.tinyLabel}>Lock 2. Policy: is the step allowed at all?</span>
                    <span id="l21567" style={{ fontSize: "16px", lineHeight: "1.4", fontWeight: "700", color: v.l2c }}>
                      {v.l2a}
                    </span>
                    <span className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                      {v.l2b}
                    </span>
                  </div>
                </div>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hx1567" style={st.buttonHeld}>
                    ⊘ Export for an application
                  </button>
                </div>
                <p id="hx1567" style={st.tinyMuted}>
                  POL-FUND r3 does not allow this step outside this demo. {v.xWhy}
                </p>
              </section>
              <div style={{ display: "grid", gridTemplateColumns: v.cols, gap: "16px", alignItems: "start" }}>
                {v.lO ? (
                  <div style={st.stack16min}>
                    <section style={st.panel}>
                      <div style={st.rowBetween}>
                        <h3 style={st.h15}>Notices</h3>
                        <span style={st.pill}>Demo data</span>
                      </div>
                      <p
                        id="lh1567"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          color: "var(--mu)",
                          fontWeight: "400",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.lsT}
                      </p>
                      <div role="group" aria-label="Show notices" style={st.wrap8}>
                        {(v.fls ?? []).map((o: Values, i0: number) => (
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
                      {v.lsNo ? <p style={st.small}>{v.lsNoT}</p> : null}
                      <ul style={st.plainList}>
                        {(v.ns ?? []).map((n: Values, i0: number) => (
                          <li key={i0}>
                            <button
                              type="button"
                              id={n?.id}
                              aria-current={n?.on}
                              onClick={n?.go}
                              style={{
                                width: "100%",
                                minHeight: "48px",
                                padding: "9px 12px",
                                borderRadius: "8px",
                                border: n?.bd,
                                background: n?.bg,
                                color: "var(--tx)",
                                font: "inherit",
                                textAlign: "left",
                                display: "flex",
                                flexDirection: "column",
                                gap: "2px",
                                cursor: "pointer",
                              }}
                            >
                              <span style={st.strong14}>{n?.t}</span>
                              <span style={{ fontSize: "13px", fontWeight: "600", color: n?.c, overflowWrap: "anywhere" }}>{n?.st}</span>
                              <span
                                className={css.num}
                                style={{ fontSize: "12px", lineHeight: "1.45", color: "var(--mu)", overflowWrap: "anywhere" }}
                              >
                                {n?.s}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      {v.lsHid ? <p style={st.tinyMutedText}>{v.sid} is open here, but this filter hides it from the list.</p> : null}
                    </section>
                    <section style={st.panel}>
                      <div style={st.rowBetween}>
                        <h3 style={st.h15}>The two demo sources</h3>
                        <span style={st.pill}>Demo data</span>
                      </div>
                      <ul style={st.plainList}>
                        {(v.feeds ?? []).map((f: Values, i0: number) => (
                          <li
                            key={i0}
                            id={f?.id}
                            tabIndex={-1}
                            style={{
                              borderTop: "1px solid var(--ln)",
                              paddingTop: "8px",
                              display: "flex",
                              flexDirection: "column",
                              gap: "3px",
                              fontSize: "13px",
                              lineHeight: "1.5",
                              overflowWrap: "anywhere",
                            }}
                          >
                            <strong>{f?.t}</strong>
                            <span className={css.num}>{f?.a}</span>
                            {f?.bO ? <span style={{ color: "var(--wa)" }}>{f?.b}</span> : null}
                          </li>
                        ))}
                      </ul>
                      <p style={st.tinyMutedText}>Live import is off. This board replays saved demo pages.</p>
                    </section>
                  </div>
                ) : null}
                {v.dO ? (
                  <section
                    id="dr1567"
                    role="region"
                    aria-labelledby="dh1567"
                    onKeyDown={v.dEsc}
                    style={{
                      border: "1px solid var(--control-border)",
                      background: "var(--s1)",
                      borderRadius: "10px",
                      padding: "14px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "14px",
                      minWidth: "0",
                    }}
                  >
                    <div style={{ display: "flex", gap: "12px", justifyContent: "space-between", alignItems: "flex-start" }}>
                      <div style={{ minWidth: "0", display: "flex", flexDirection: "column", gap: "2px" }}>
                        <h3
                          id="dh1567"
                          tabIndex={-1}
                          style={{ margin: "0", fontSize: "18px", lineHeight: "1.35", overflowWrap: "anywhere" }}
                        >
                          {v.dT}
                        </h3>
                        <span style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>{v.dS}</span>
                      </div>
                      <div style={st.noShrink}>
                        <button type="button" onClick={v.dClose} aria-label={`Close ${v.sid} and go back to the list`} style={st.button}>
                          Close
                        </button>
                      </div>
                    </div>
                    <div
                      style={{
                        borderLeft: `4px solid ${v.dlC}`,
                        padding: "2px 0 2px 12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "2px",
                      }}
                    >
                      <span style={st.tinyLabel}>{v.dlL}</span>
                      <span
                        className={css.num}
                        style={{ fontSize: "18px", lineHeight: "1.4", fontWeight: "700", overflowWrap: "anywhere" }}
                      >
                        {v.dlA}
                      </span>
                      <span
                        className={css.num}
                        style={{ fontSize: "16px", lineHeight: "1.4", fontWeight: "600", color: v.dlC, overflowWrap: "anywhere" }}
                      >
                        {v.dlB}
                      </span>
                      <span style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>{v.dlN}</span>
                    </div>
                    {v.zO ? (
                      <>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="hz1567" style={st.buttonHeld}>
                            ⊘ Ask the issuer for the missing part
                          </button>
                        </div>
                        <p id="hz1567" style={st.tinyMuted}>
                          GeFi does not contact issuers. {v.zW}
                        </p>
                      </>
                    ) : null}
                    {v.polO ? (
                      <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                        {v.polT}
                      </p>
                    ) : null}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <dl style={st.factList}>
                        {(v.d1 ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <dl style={st.factList}>
                        {(v.d2 ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    {v.misO ? <p style={st.small}>{v.misT}</p> : null}
                    {v.cmO ? (
                      <div style={st.stack12min}>
                        <h4 style={st.h14}>What changed between revisions</h4>
                        {v.cpMany ? (
                          <div role="group" aria-label="Revisions to compare" style={st.wrap8}>
                            {(v.cpP ?? []).map((o: Values, i0: number) => (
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
                        ) : null}
                        <p id="cs1567" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.cpS}
                        </p>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>{v.cpC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("20%")}>
                                  Field
                                </th>
                                <th scope="col" style={st.columnHead("28%")}>
                                  Revision {v.cpA}
                                </th>
                                <th scope="col" style={st.columnHead("28%")}>
                                  Revision {v.cpB}
                                </th>
                                <th scope="col" style={st.columnHead("24%")}>
                                  What changed
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.cps ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>{v.cpC}</div>
                            <ul style={st.plainList}>
                              {(v.cps ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Revision {v.cpA}</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Revision {v.cpB}</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>What changed</dt>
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
                        <div style={st.row}>
                          <button type="button" aria-pressed={v.sameP} onClick={v.sameF} style={st.choice}>
                            {v.sameT}
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.cmNo ? <p style={st.smallMuted}>Revision 1 is the only one, so there is nothing to compare yet.</p> : null}
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>Reading note</h4>
                      {v.ntO ? (
                        <div
                          id="nt1567"
                          tabIndex={-1}
                          role="status"
                          style={{ fontSize: "14px", lineHeight: "1.5", display: "flex", flexDirection: "column", gap: "4px" }}
                        >
                          {(v.nts ?? []).map((q: Values, i0: number) => (
                            <span key={i0} className={css.num} style={st.anywhere}>
                              {q?.t}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {v.ntB ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.ntGo} style={st.buttonPrimary}>
                            {v.ntBT}
                          </button>
                        </div>
                      ) : null}
                      <p style={st.tinyMutedText}>
                        A note is simulated here. It does not make a notice fresh and approves nothing. It counts until a new revision
                        arrives.
                      </p>
                    </div>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>Saved history</h4>
                      <ul style={st.plainList}>
                        {(v.hs ?? []).map((v_0: Values, i0: number) => (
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
                              </div>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      <p style={st.tinyMutedText}>Nothing is deleted or written over when a revision is replaced or a call is withdrawn.</p>
                    </div>
                  </section>
                ) : null}
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>When is a closing time certain?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p style={st.text}>
                  The issuer’s own words are always kept. A UTC time is given only when there is exactly one. Otherwise the notice goes on
                  hold, with the reason.
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                    gap: "10px",
                    alignItems: "start",
                  }}
                >
                  {(v.unc ?? []).map((u: Values, i0: number) => (
                    <div
                      key={i0}
                      style={{
                        border: "1px solid var(--ln)",
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        minWidth: "0",
                      }}
                    >
                      <h4 style={st.h14}>{u?.t}</h4>
                      <p style={st.text}>{u?.a}</p>
                      <p style={st.smallMuted}>{u?.b}</p>
                      <div style={st.row}>
                        <button type="button" onClick={u?.go} style={st.button}>
                          Open {u?.id}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.ckC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("48%")}>
                              The issuer wrote
                            </th>
                            <th scope="col" style={st.columnHead("52%")}>
                              Closing time in UTC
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>{v.ckC}</div>
                        <ul style={st.plainList}>
                          {(v.cks ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Closing time in UTC</dt>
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
                    <div style={st.row}>
                      <button type="button" onClick={v.ckF} style={st.button}>
                        {v.ckT}
                      </button>
                    </div>
                  </div>
                  <div style={st.box}>
                    <h4 style={st.h14}>Try a date</h4>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Date as the issuer wrote it
                        <input
                          type="text"
                          id="dt1567"
                          value={v.dt}
                          onChange={v.setDt}
                          aria-invalid={v.inv?.eD}
                          aria-describedby="e-dt1567"
                          style={st.input}
                        />
                      </label>
                      <label style={st.fieldLabel}>
                        Time zone
                        <select value={v.dz} onChange={v.setDz} id="dz1567" style={st.input}>
                          <option value="NY">New York time</option>
                          <option value="BX">Brussels time</option>
                          <option value="no">Not given</option>
                          <option value="xx">A zone that is not recognised</option>
                        </select>
                      </label>
                    </div>
                    {v.eD ? (
                      <p role="alert" id="e-dt1567" style={st.fieldError}>
                        {v.eD}
                      </p>
                    ) : null}
                    <p id="dr21567" tabIndex={-1} role="status" style={st.answer}>
                      {v.dtA}
                    </p>
                    <p style={st.small}>{v.dtB}</p>
                    <p style={st.tinyMutedText}>
                      Examples: 14 Mar 2027, 02:30 or 2027-03-30 or 2027-02-26 17:00+01:00. This is a test. It changes no notice.
                    </p>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What can a refresh change, and what can it not?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p style={st.text}>
                  Only the issuer’s own revision can withdraw, reopen or change a notice. A notice that is missing, or a refresh that stops,
                  never counts as a cancellation.
                </p>
                <label style={st.fieldLabel}>
                  Choose what the next refresh brings
                  <select value={v.cs} onChange={v.setCs} id="cr1567" style={st.input}>
                    <option value="now">Start: the last refresh of 15 Dec 2026, 06:00 UTC</option>
                    <option value="incomplete">The refresh stops after page 4 of 9</option>
                    <option value="outage">The source does not answer at all</option>
                    <option value="resumed">The stopped refresh is continued and finishes</option>
                    <option value="absent">A complete refresh leaves out NTC-0912</option>
                    <option value="old">No new refresh for more than 24 hours</option>
                    <option value="revision4">The issuer publishes revision 4 of NTC-0912</option>
                    <option value="lateOld">Only the old revision 2 of NTC-0912 arrives</option>
                    <option value="conflict">Revision 3 comes again with another maximum</option>
                    <option value="sameTime">Two revisions carry the same issue time</option>
                    <option value="zoneAdded">The issuer adds a time zone to NTC-0930</option>
                    <option value="reopened">The issuer reopens NTC-0877</option>
                    <option value="cleared">A good refresh follows a problem</option>
                    <option value="noeu">The EU source has not been read yet</option>
                    <option value="lastSecond">One second before NTC-0912 closes</option>
                    <option value="deadline">The moment NTC-0912 closes</option>
                  </select>
                </label>
                <p id="cx1567" tabIndex={-1} role="status" style={st.answer}>
                  {v.cxH}
                </p>
                <p style={st.text}>{v.cxP}</p>
                {v.cxMO ? (
                  <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>{v.cxM}</p>
                ) : null}
                {v.fixO ? (
                  <div style={st.row}>
                    <button type="button" id="go1567" onClick={v.fixGo} style={st.buttonPrimary}>
                      {v.fixT}
                    </button>
                  </div>
                ) : null}
                <div style={st.row}>
                  <button type="button" aria-pressed={v.tlP} onClick={v.tlF} style={st.choice}>
                    {v.tlB}
                  </button>
                  <button type="button" aria-pressed={v.liP} onClick={v.liF} style={st.choice}>
                    {v.liT}
                  </button>
                </div>
                {v.tlO ? (
                  <>
                    <h4 style={st.h14}>{v.tlH}</h4>
                    <ol
                      style={{
                        listStyle: "none",
                        margin: "0",
                        padding: "0",
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 150px), 1fr))",
                        gap: "8px",
                      }}
                    >
                      {(v.tl ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            border: `1px ${x?.b}`,
                            borderRadius: "8px",
                            padding: "8px 10px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                            fontSize: "12px",
                            lineHeight: "1.45",
                            minWidth: "0",
                          }}
                        >
                          <span style={st.muted}>{x?.p}</span>
                          <span className={css.num} style={{ fontWeight: "600", overflowWrap: "anywhere" }}>
                            {x?.r}
                          </span>
                          <span style={{ color: x?.c }}>{x?.s}</span>
                        </li>
                      ))}
                    </ol>
                  </>
                ) : null}
                {v.chO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Answers that differ from 15 Dec 2026, 11:00 UTC</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("20%")}>
                              Notice
                            </th>
                            <th scope="col" style={st.columnHead("38%")}>
                              Before
                            </th>
                            <th scope="col" style={st.columnHead("42%")}>
                              After
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.chs ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Answers that differ from 15 Dec 2026, 11:00 UTC</div>
                        <ul style={st.plainList}>
                          {(v.chs ?? []).map((r: Values, i0: number) => (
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
                              </dl>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {v.chNo ? <p style={st.small}>No notice has a different answer than at 15 Dec 2026, 11:00 UTC.</p> : null}
                {v.liO ? (
                  <ul style={st.bulletList}>
                    <li>GeFi cannot tell that a source left something out, unless the notice was known before.</li>
                    <li>
                      One stopped refresh puts every open call of that source on hold, also those already read. The other source is not
                      affected.
                    </li>
                    <li>
                      Withdrawn, forecast and tender are reported even when the refresh is old. A later revision could have changed them.
                    </li>
                    <li>
                      The hold after a refused refresh is a proposed rule. The offline rule would keep the old answer until 24 hours have
                      passed.
                    </li>
                    <li>The 24-hour limit is a demo value. No limit has been approved.</li>
                  </ul>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>How would a live import work?</h3>
                  <span style={st.pill}>Proposed, not in the product</span>
                </div>
                <p id="rg1567" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.rgA}
                </p>
                <p style={st.small}>{v.rgB}</p>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hl1567" style={st.buttonHeld}>
                    ⊘ Switch on a live source
                  </button>
                </div>
                <p id="hl1567" style={st.tinyMuted}>
                  No live source exists. The pilot review must first choose a market, and the rights must be on file.
                </p>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.rcP} onClick={v.rcF} style={st.choice}>
                    {v.rcT}
                  </button>
                  <button type="button" aria-pressed={v.rjP} onClick={v.rjF} style={st.choice}>
                    {v.rjT}
                  </button>
                </div>
                {v.rcO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Checks needed for each source</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("44%")}>
                              Check
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              US source
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              EU source
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.rgs ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Checks needed for each source</div>
                        <ul style={st.plainList}>
                          {(v.rgs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>US source</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>EU source</dt>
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
                  </>
                ) : null}
                {v.rjO ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                      gap: "10px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.box}>
                      <label style={st.fieldLabel}>
                        Try a run of 9 pages
                        <select value={v.rd} onChange={v.setRd} id="rd1567" style={st.input}>
                          <option value="ok">Every page answers</option>
                          <option value="two">Page 5 fails twice, then answers</option>
                          <option value="four">Page 5 fails four times</option>
                          <option value="out">The source does not answer</option>
                          <option value="cont">Continue at page 5 after a stop</option>
                        </select>
                      </label>
                      <p id="rr1567" tabIndex={-1} role="status" style={st.textStrong}>
                        {v.rdA}
                      </p>
                      <p style={st.small}>{v.rdB}</p>
                      <p style={st.tinyMutedText}>
                        Rules: one refresh a day, at 06:00 UTC for the US source and 06:05 UTC for the EU source. Groups of 3 pages, one
                        request every 3 seconds, and up to 3 repeats after 30, 60 and 120 seconds. The position is saved after each page. A
                        stopped run may continue for 30 minutes, then it starts at page 1.
                      </p>
                    </div>
                    <div style={st.box}>
                      <label style={st.fieldLabel}>
                        Test what a job, a record or a refresh may carry
                        <select value={v.bd} onChange={v.setBd} id="bd1567" style={st.input}>
                          <option value="job">A job with source, page, try and position</option>
                          <option value="jobx">A job that also carries a project, search words and a key</option>
                          <option value="dup">The same refresh sent a second time</option>
                          <option value="older">An older refresh sent later</option>
                          <option value="url">An address with ?project=1 at the end</option>
                          <option value="site">An address on another site</option>
                          <option value="rng">Minimum award above the maximum</option>
                          <option value="neg">A negative award</option>
                          <option value="dec">An award with a part of a cent</option>
                          <option value="bps">Co-financing above 100%</option>
                          <option value="fut">A revision dated in the future</option>
                          <option value="app">A record with an extra applicant field</option>
                        </select>
                      </label>
                      <p id="br1567" tabIndex={-1} role="status" style={st.textStrong}>
                        {v.bdA}
                      </p>
                      <p style={st.small}>{v.bdB}</p>
                    </div>
                  </div>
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
                        <strong>Notice, revision and issuer</strong>
                        <br />
                        notice.source, notice.originalId, notice.revision, notice.contentCheck, notice.issuer
                        <br />
                        <span style={st.muted}>
                          Invented demo records. The rules come from an offline reference on main,
                          platform/evaluation/grant_notice_reference.py (#1731). It has no route, storage or screen.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Opening and closing</strong>
                        <br />
                        notice.opens, notice.closes, notice.sourceTimeZone, notice.closesUtc
                        <br />
                        <span style={st.muted}>Calculated here with the offline rule from the issuer’s text and time zone.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Award range, co-financing, who may apply</strong>
                        <br />
                        notice.awardMin, notice.awardMax, notice.currency, notice.coFinancing, notice.applicantTypes
                        <br />
                        <span style={st.muted}>
                          Demo records. Empty stays “Not stated”. The reference keeps 20% as a share and does not say of what; the words “of
                          the amount requested” are from the demo call.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Last complete refresh and answer</strong>
                        <br />
                        source.lastCompleteRefresh, source.lastAttempt, notice.answer
                        <br />
                        <span style={st.muted}>Calculated here with the offline rule. The hold after a refused refresh is proposed.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Comparison, reading note, page reader, rights checks</strong>
                        <br />
                        comparison.changes, note.revision, reader.position, source.rights
                        <br />
                        <span style={st.muted}>Proposed. They exist only on this screen.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Export for an application</strong>
                        <br />
                        export.freshnessLock, export.policyLock
                        <br />
                        <span style={st.muted}>
                          Proposed in open pull requests #1896 (6bab03412) and #1986 (99eea88a7). Neither reads the freshness answer yet.
                          Checked on 24 Dec 2026.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Policy</strong>
                        <br />
                        policy.revision, policy.allows
                        <br />
                        <span style={st.muted}>
                          POL-FUND r3 (demo), board #1566. It allows reading and reviewing demo notices, from 1 Dec 2026 to 31 Mar 2027.
                        </span>
                      </li>
                    </ul>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {v.den ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Official grant notices</h3>
              </div>
              <p id="den1567" tabIndex={-1} role="status" style={st.answerLarge}>
                There is nothing to show here.
              </p>
              <p style={st.text}>
                POL-FUND r3 covers the analyst, the reviewer and the owner. It does not cover a read-only member. Only a new policy decision
                changes that.
              </p>
            </section>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <label style={st.fieldLabel}>
              Look at this page as
              <select value={v.who} onChange={v.setWho} id="who1567" style={st.input}>
                <option value="RL">R. Lindqvist, analyst</option>
                <option value="MH">M. Haddad, reviewer</option>
                <option value="AO">A. Okafor, treasurer and owner</option>
                <option value="JP">J. Park, read-only</option>
              </select>
            </label>
            {v.den ? (
              <div style={st.row}>
                <button type="button" onClick={v.rsD} style={st.button}>
                  Reset demo
                </button>
              </div>
            ) : null}
          </section>
          {v.okO ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What you did in this demo</h3>
                <button type="button" onClick={v.reset} style={st.button}>
                  Reset demo
                </button>
              </div>
              {v.logNone ? (
                <p style={st.smallMuted}>
                  Nothing yet. Reading notes, simulated refreshes and changes of person are listed here. Looking around is not.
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
        </div>
      ) : null}
      {v.tb?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>The change is read. Compare it with the project’s need next</h3>
          </div>
          <p style={st.lead}>
            R. Lindqvist noted that they read revision 3 of NTC-0912 (simulated). The note counts until a new revision arrives. The next
            step is board #1569, where shortlist SHL-0003 already uses revision 3 for PRJ-023. The note approves nothing, and export stays
            on hold.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              See the note on revision 3
            </button>
          </div>
        </div>
      ) : null}
      {v.tb?.empty ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ○
            </span>
            <h3 style={st.h18}>No notices have been read from this source yet</h3>
          </div>
          <p style={st.lead}>
            The EU notice source (demo) has not had its first refresh in this example. That does not mean it has no notices. The US source
            is not affected.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              See the source without a refresh
            </button>
          </div>
        </div>
      ) : null}
      {v.tb?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Loading the notice</h3>
          </div>
          <p style={st.lead}>
            The newest revision, its history and the last refresh are being read. No deadline and no amount is shown until all of them are
            here.
          </p>
          <div aria-hidden="true" style={st.skeleton92} />
          <div aria-hidden="true" style={st.skeleton76} />
          <div aria-hidden="true" style={st.skeleton84} />
          <div aria-hidden="true" style={st.skeleton60} />
        </div>
      ) : null}
      {v.tb?.denied ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>There is nothing to show here</h3>
          </div>
          <p style={st.lead}>
            POL-FUND r3 covers the analyst, the reviewer and the owner. It does not cover a read-only member. Only a new policy decision
            changes that.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              See it as J. Park, read-only
            </button>
          </div>
        </div>
      ) : null}
      {v.tb?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>The last refresh did not finish</h3>
          </div>
          <p style={st.lead}>
            A refresh of the US source started at 10:55 UTC and stopped after page 4 of 9 (simulated). NTC-0912 is on hold. It is not
            cancelled. The last complete refresh is still the one of 06:00 UTC.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See NTC-0912 on hold
            </button>
          </div>
        </div>
      ) : null}
      {v.tb?.recovery ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ↺
            </span>
            <h3 style={st.h18}>The source did not answer</h3>
          </div>
          <p style={st.lead}>
            The US source did not answer from 10:55 UTC, and four tries on page 1 failed (simulated). The stored revisions are kept, and the
            open US calls are on hold. No page was read, so the refresh starts again at page 1.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Go to the step that continues it
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1567() {
  return <IssueScreen issue={1567} screen={Screen} context={Context} view={View} />;
}
