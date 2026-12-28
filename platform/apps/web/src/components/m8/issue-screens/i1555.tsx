"use client";
// #1555 Obligation register, controls and remediation case
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1555.mjs";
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
        <div style={st.tinyNote}>/governance</div>
        <h2 style={st.title}>Obligations and controls{v.h1N}</h2>
        <p style={st.intro}>
          What each clause asks for, who owns the control, and which dates come next. This page records what named people decided. It does
          not say which rules apply, and it is not a certificate. The rules are proposed, nothing is stored, and all data is fictional.
        </p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.k1l} value={v.k1} note={v.k1s} />
          <Kpi label="Evidence requests open" value={v.k2} note={v.k2s} />
          <Kpi label="Evidence not valid" value={v.k3} note={v.k3s} />
          <Kpi label="Accepted exceptions" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.den ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>You cannot open this register</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <p id="den1555" tabIndex={-1} role="status" style={st.answer}>
                P. Renner (demo), auditor, no longer has access.
              </p>
              <p style={st.text}>Nothing is shown, not even a count. Ask A. Okafor, who owns the project.</p>
              <div style={st.row}>
                <button type="button" onClick={v.undeny} style={st.button}>
                  Go back as A. Okafor (demo)
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What needs action before its date?</h3>
                  <span style={st.pill}>Today in this demo: {v.today}</span>
                </div>
                <p id="hd1555" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.dueY ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Dates to meet, earliest first</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("13%")}>
                              Date
                            </th>
                            <th scope="col" style={st.columnHead("43%")}>
                              What is needed
                            </th>
                            <th scope="col" style={st.columnHead("16%")}>
                              Who
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              Where it stands
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.due ?? []).map((r: Values, i0: number) => (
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
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Dates to meet, earliest first</div>
                        <ul style={st.plainList}>
                          {(v.due ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>What is needed</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Who</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Where it stands</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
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
                {v.lkY ? (
                  <>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.lkP} onClick={v.lkF} style={st.choice}>
                        If nothing more is recorded: {v.lkT}
                      </button>
                    </div>
                    {v.lkO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Look ahead. Nothing here is recorded.</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("13%")}>
                                  From
                                </th>
                                <th scope="col" style={st.columnHead("10%")}>
                                  Has a gap
                                </th>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Evidence not valid
                                </th>
                                <th scope="col" style={st.columnHead("12%")}>
                                  Requests late
                                </th>
                                <th scope="col" style={st.columnHead("12%")}>
                                  Exceptions
                                </th>
                                <th scope="col" style={st.columnHead("35%")}>
                                  What changes that day
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.look ?? []).map((r: Values, i0: number) => (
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
                                  <td className={css.num} style={st.cell}>
                                    {r?.e}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.f}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Look ahead. Nothing here is recorded.</div>
                            <ul style={st.plainList}>
                              {(v.look ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Has a gap</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Evidence not valid</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Requests late</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Exceptions</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.e}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>What changes that day</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.f}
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
                  </>
                ) : null}
                <p style={st.tinyMutedText}>
                  Evidence, exceptions and access stop counting at the start of their end date. A due date is late only from the next day.
                  Evidence is listed here from 90 days before it ends.
                </p>
              </section>
              {v.csY ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>{v.csT}</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  {v.csM ? (
                    <div role="group" aria-label="Case shown" style={st.wrap8}>
                      {(v.css ?? []).map((o: Values, i0: number) => (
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
                  <p id="cs1555" tabIndex={-1} role="status" style={st.answer}>
                    {v.csH}
                  </p>
                  <ol
                    aria-label="Steps of this case"
                    style={{
                      listStyle: "none",
                      margin: "0",
                      padding: "0",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                      gap: "8px",
                    }}
                  >
                    {(v.trk ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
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
                        }}
                      >
                        <strong>{x?.a}</strong>
                        <span>{x?.b}</span>
                        <span style={st.muted}>{x?.c}</span>
                      </li>
                    ))}
                  </ol>
                  <div style={st.columns}>
                    <div style={st.stack12min}>
                      {v.stY ? (
                        <div style={st.boxStrong}>
                          <h4 style={st.h14}>{v.stH}</h4>
                          <p style={st.smallMuted}>{v.stP}</p>
                          {v.aC?.no ? <p style={st.small}>{v.aC?.t}</p> : null}
                          {v.stX ? (
                            <>
                              <label style={st.fieldStack}>
                                {v.stL}
                                <textarea
                                  id="tx1555"
                                  rows={2}
                                  maxLength={2000}
                                  value={v.tx}
                                  onChange={v.setTx}
                                  aria-invalid={v.inv?.err?.tx}
                                  aria-describedby="e-tx1555"
                                  style={st.textarea}
                                />
                              </label>
                              {v.err?.tx ? (
                                <p role="alert" id="e-tx1555" style={st.fieldError}>
                                  {v.err?.tx}
                                </p>
                              ) : null}
                            </>
                          ) : null}
                          {v.stR ? (
                            <>
                              <div
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))",
                                  gap: "12px",
                                  alignItems: "end",
                                }}
                              >
                                <label style={st.fieldLabel}>
                                  Items checked
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    id="rn1555"
                                    value={v.rn}
                                    onChange={v.setRn}
                                    aria-invalid={v.inv?.err?.rn}
                                    aria-describedby="e-rn1555"
                                    style={st.input}
                                  />
                                </label>
                                <label style={st.fieldLabel}>
                                  Items that failed
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    id="rf1555"
                                    value={v.rf}
                                    onChange={v.setRf}
                                    aria-invalid={v.inv?.err?.rf}
                                    aria-describedby="e-rf1555"
                                    style={st.input}
                                  />
                                </label>
                              </div>
                              {v.err?.rn ? (
                                <p role="alert" id="e-rn1555" style={st.fieldError}>
                                  {v.err?.rn}
                                </p>
                              ) : null}
                              {v.err?.rf ? (
                                <p role="alert" id="e-rf1555" style={st.fieldError}>
                                  {v.err?.rf}
                                </p>
                              ) : null}
                            </>
                          ) : null}
                          {v.stN ? (
                            <>
                              <label style={st.fieldLabel}>
                                New deadline<span style={st.lightMuted}>{v.dw?.nd}</span>
                                <input
                                  type="date"
                                  id="nd1555"
                                  value={v.nd}
                                  onChange={v.setNd}
                                  aria-invalid={v.inv?.err?.nd}
                                  aria-describedby="e-nd1555"
                                  style={st.input}
                                />
                              </label>
                              {v.err?.nd ? (
                                <p role="alert" id="e-nd1555" style={st.fieldError}>
                                  {v.err?.nd}
                                </p>
                              ) : null}
                            </>
                          ) : null}
                          {v.stD ? (
                            <>
                              <label style={st.fieldLabel}>
                                Date of this step (simulated)<span style={st.lightMuted}>{v.dw?.dt}</span>
                                <input
                                  type="date"
                                  id="dt1555"
                                  value={v.dt}
                                  onChange={v.setDt}
                                  aria-invalid={v.inv?.err?.dt}
                                  aria-describedby="e-dt1555"
                                  style={st.input}
                                />
                              </label>
                              {v.err?.dt ? (
                                <p role="alert" id="e-dt1555" style={st.fieldError}>
                                  {v.err?.dt}
                                </p>
                              ) : null}
                            </>
                          ) : null}
                          <div style={st.row}>
                            {v.aC?.no ? (
                              <button type="button" onClick={v.aC?.sw} style={st.button}>
                                {v.aC?.b}
                              </button>
                            ) : null}
                            <button type="button" onClick={v.stGo} style={st.buttonPrimary}>
                              {v.stB}
                            </button>
                            {v.dmY ? (
                              <button type="button" onClick={v.dmGo} style={st.button}>
                                Use the demo text
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {v.mCase ? (
                        <p id="mcase1555" tabIndex={-1} role="status" style={st.callout}>
                          {v.mCase}
                        </p>
                      ) : null}
                      {v.csN ? <p style={st.small}>{v.csN}</p> : null}
                      <h4 style={st.h14}>History, oldest first</h4>
                      <ol style={st.plainListTight}>
                        {(v.hist ?? []).map((x: Values, i0: number) => (
                          <li
                            key={i0}
                            className={css.num}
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
                    </div>
                    <div style={st.stack12min}>
                      <h4 style={st.h14}>About this case</h4>
                      <dl style={st.factList}>
                        {(v.csD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <p style={st.tinyMutedText}>
                        The owner makes the fix, so someone else has to retest it and someone else has to close it. The same person may do
                        both; the history names them.
                      </p>
                    </div>
                  </div>
                </section>
              ) : null}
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
                      <h3 style={st.h15}>In scope: {v.nIn}</h3>
                      <span style={st.pill}>Calculated here, proposed rules</span>
                    </div>
                    <p style={st.smallMuted}>{v.inP}</p>
                    <ul style={st.plainList}>
                      {(v.ins ?? []).map((r: Values, i0: number) => (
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
                              {r?.jn ? <p style={st.small}>{r?.jn}</p> : null}
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    {v.fmY ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Record something on {v.fmC}</h4>
                        {v.fmA ? (
                          <div role="group" aria-label="What to record" style={st.wrap8}>
                            {(v.fms ?? []).map((o: Values, i0: number) => (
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
                        {v.fm?.ev ? (
                          <>
                            <p style={st.smallMuted}>{v.evP}</p>
                            {v.aE?.no ? (
                              <>
                                <p style={st.small}>{v.aE?.t}</p>
                                <div style={st.row}>
                                  <button type="button" onClick={v.aE?.sw} style={st.button}>
                                    {v.aE?.b}
                                  </button>
                                </div>
                              </>
                            ) : null}
                            {v.aE?.may ? (
                              <>
                                <label style={st.fieldLabel}>
                                  It is valid until, not including<span style={st.lightMuted}>{v.dw?.un}</span>
                                  <input
                                    type="date"
                                    id="un1555"
                                    value={v.un}
                                    onChange={v.setUn}
                                    aria-invalid={v.inv?.err?.un}
                                    aria-describedby="e-un1555"
                                    style={st.input}
                                  />
                                </label>
                                {v.err?.un ? (
                                  <p role="alert" id="e-un1555" style={st.fieldError}>
                                    {v.err?.un}
                                  </p>
                                ) : null}
                              </>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.evGo} style={st.buttonPrimary}>
                                {v.evB}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.fm?.test ? (
                          <>
                            <p style={st.smallMuted}>{v.tsP}</p>
                            {v.aT?.no ? (
                              <>
                                <p style={st.small}>{v.aT?.t}</p>
                                <div style={st.row}>
                                  <button type="button" onClick={v.aT?.sw} style={st.button}>
                                    {v.aT?.b}
                                  </button>
                                </div>
                              </>
                            ) : null}
                            {v.aT?.may ? (
                              <>
                                <p style={st.tinyMutedText}>{v.tsN}</p>
                                <div
                                  style={{
                                    display: "grid",
                                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))",
                                    gap: "12px",
                                    alignItems: "end",
                                  }}
                                >
                                  <label style={st.fieldLabel}>
                                    Items checked
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      id="sn1555"
                                      value={v.sn}
                                      onChange={v.setSn}
                                      aria-invalid={v.inv?.err?.sn}
                                      aria-describedby="e-sn1555"
                                      style={st.input}
                                    />
                                  </label>
                                  <label style={st.fieldLabel}>
                                    Items that failed
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      id="sb1555"
                                      value={v.sb}
                                      onChange={v.setSb}
                                      aria-invalid={v.inv?.err?.sb}
                                      aria-describedby="e-sb1555"
                                      style={st.input}
                                    />
                                  </label>
                                </div>
                                {v.err?.sn ? (
                                  <p role="alert" id="e-sn1555" style={st.fieldError}>
                                    {v.err?.sn}
                                  </p>
                                ) : null}
                                {v.err?.sb ? (
                                  <p role="alert" id="e-sb1555" style={st.fieldError}>
                                    {v.err?.sb}
                                  </p>
                                ) : null}
                              </>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.tsGo} style={st.buttonPrimary}>
                                Record the test
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.fm?.case ? (
                          <>
                            <p style={st.smallMuted}>
                              The last test failed. A case names who limits the harm, who fixes it and by when. The control owner owns the
                              case.
                            </p>
                            {v.aO?.no ? (
                              <>
                                <p style={st.small}>{v.aO?.t}</p>
                                <div style={st.row}>
                                  <button type="button" onClick={v.aO?.sw} style={st.button}>
                                    {v.aO?.b}
                                  </button>
                                </div>
                              </>
                            ) : null}
                            {v.aO?.may ? (
                              <>
                                <label style={st.fieldLabel}>
                                  How serious is it?
                                  <select
                                    value={v.mt}
                                    onChange={v.setMt}
                                    id="mt1555"
                                    aria-invalid={v.inv?.err?.mt}
                                    aria-describedby="e-mt1555"
                                    style={st.input}
                                  >
                                    <option value="">Choose a level</option>
                                    <option value="high">High</option>
                                    <option value="medium">Medium</option>
                                    <option value="low">Low</option>
                                  </select>
                                </label>
                                {v.err?.mt ? (
                                  <p role="alert" id="e-mt1555" style={st.fieldError}>
                                    {v.err?.mt}
                                  </p>
                                ) : null}
                                <label style={st.fieldLabel}>
                                  Deadline<span style={st.lightMuted}>{v.dw?.cd}</span>
                                  <input
                                    type="date"
                                    id="cd1555"
                                    value={v.cd}
                                    onChange={v.setCd}
                                    aria-invalid={v.inv?.err?.cd}
                                    aria-describedby="e-cd1555"
                                    style={st.input}
                                  />
                                </label>
                                {v.err?.cd ? (
                                  <p role="alert" id="e-cd1555" style={st.fieldError}>
                                    {v.err?.cd}
                                  </p>
                                ) : null}
                              </>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.ocGo} style={st.buttonPrimary}>
                                Open a case
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.fm?.exc ? (
                          <>
                            <p style={st.smallMuted}>An exception accepts a gap for a limited time. It never removes the gap.</p>
                            {v.aX?.no ? (
                              <>
                                <p style={st.small}>{v.aX?.t}</p>
                                <div style={st.row}>
                                  <button type="button" onClick={v.aX?.sw} style={st.button}>
                                    {v.aX?.b}
                                  </button>
                                </div>
                              </>
                            ) : null}
                            {v.aX?.may ? (
                              <>
                                <p style={st.tinyMutedText}>{v.xuP}</p>
                                <label style={st.fieldStack}>
                                  Reason
                                  <textarea
                                    id="xw1555"
                                    rows={2}
                                    maxLength={2000}
                                    value={v.xw}
                                    onChange={v.setXw}
                                    aria-invalid={v.inv?.err?.xw}
                                    aria-describedby="e-xw1555"
                                    style={st.textarea}
                                  />
                                </label>
                                {v.err?.xw ? (
                                  <p role="alert" id="e-xw1555" style={st.fieldError}>
                                    {v.err?.xw}
                                  </p>
                                ) : null}
                                <label style={st.fieldLabel}>
                                  It ends on<span style={st.lightMuted}>{v.dw?.xu}</span>
                                  <input
                                    type="date"
                                    id="xu1555"
                                    value={v.xu}
                                    onChange={v.setXu}
                                    aria-invalid={v.inv?.err?.xu}
                                    aria-describedby="e-xu1555"
                                    style={st.input}
                                  />
                                </label>
                                {v.err?.xu ? (
                                  <p role="alert" id="e-xu1555" style={st.fieldError}>
                                    {v.err?.xu}
                                  </p>
                                ) : null}
                              </>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.exGo} style={st.buttonPrimary}>
                                Accept this exception
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.fm?.off ? (
                          <>
                            <p style={st.smallMuted}>{v.offP}</p>
                            {v.aF?.no ? (
                              <>
                                <p style={st.small}>{v.aF?.t}</p>
                                <div style={st.row}>
                                  <button type="button" onClick={v.aF?.sw} style={st.button}>
                                    {v.aF?.b}
                                  </button>
                                </div>
                              </>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.offGo} id="off1555" style={st.buttonPrimary}>
                                Move it to past exceptions
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.fmN ? <p style={st.smallMuted}>{v.fmN}</p> : null}
                      </div>
                    ) : null}
                    {v.mCtl ? (
                      <p id="mctl1555" tabIndex={-1} role="status" style={st.callout}>
                        {v.mCtl}
                      </p>
                    ) : null}
                  </section>
                  {v.poY ? (
                    <section style={st.panel}>
                      <div style={st.rowBetween}>
                        <h3 style={st.h15}>A policy is revised</h3>
                        <span style={st.pill}>Simulated here</span>
                      </div>
                      <p style={st.smallMuted}>
                        A new version reopens the cases under that policy, and no others. An excluded clause reopens nothing. Every earlier
                        step stays in the history.
                      </p>
                      <label style={st.fieldLabel}>
                        Policy
                        <select value={v.pl} onChange={v.setPl} id="pl1555" style={st.input}>
                          <option value="POL-BCP">POL-BCP, third-party continuity</option>
                          <option value="POL-MDL">POL-MDL, model challenge</option>
                          <option value="POL-ACC">POL-ACC, access review</option>
                          <option value="POL-CHG">POL-CHG, change approval</option>
                        </select>
                      </label>
                      <p style={st.small}>{v.plP}</p>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          New version
                          <input
                            type="text"
                            id="pv1555"
                            value={v.pv}
                            onChange={v.setPv}
                            aria-invalid={v.inv?.err?.pv}
                            aria-describedby="e-pv1555"
                            style={st.input}
                          />
                        </label>
                        <label style={st.fieldLabel}>
                          From (simulated)<span style={st.lightMuted}>{v.dw?.pd}</span>
                          <input
                            type="date"
                            id="pd1555"
                            value={v.pd}
                            onChange={v.setPd}
                            aria-invalid={v.inv?.err?.pd}
                            aria-describedby="e-pd1555"
                            style={st.input}
                          />
                        </label>
                      </div>
                      {v.err?.pv ? (
                        <p role="alert" id="e-pv1555" style={st.fieldError}>
                          {v.err?.pv}
                        </p>
                      ) : null}
                      {v.err?.pd ? (
                        <p role="alert" id="e-pd1555" style={st.fieldError}>
                          {v.err?.pd}
                        </p>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" onClick={v.plGo} style={st.buttonPrimary}>
                          Bring in this version
                        </button>
                      </div>
                      {v.mPol ? (
                        <p id="mpol1555" tabIndex={-1} role="status" style={st.callout}>
                          {v.mPol}
                        </p>
                      ) : null}
                    </section>
                  ) : null}
                </div>
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Unknown, applicability not settled: {v.nUn}</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p style={st.smallMuted}>Not counted as in scope and not counted as excluded.</p>
                    {v.unN ? <p style={st.small}>{v.unN}</p> : null}
                    <ul style={st.plainList}>
                      {(v.uns ?? []).map((x: Values, i0: number) => (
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
                            gap: "2px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <strong>{x?.t}</strong>
                          <span>{x?.a}</span>
                          <span style={st.muted}>{x?.b}</span>
                          {x?.c ? <span>{x?.c}</span> : null}
                        </li>
                      ))}
                    </ul>
                    {v.canA ? (
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.scP} onClick={v.scF} style={st.choice}>
                          Record K. Osei’s judgement: {v.scT}
                        </button>
                        <button type="button" aria-pressed={v.rbP} onClick={v.rbF} style={st.choice}>
                          Add a rulebook: {v.rbT}
                        </button>
                      </div>
                    ) : null}
                    {v.scO ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Record a judgement about scope</h4>
                        {v.scN ? <p style={st.smallMuted}>{v.scNT}</p> : null}
                        {v.scY ? (
                          <>
                            <p style={st.smallMuted}>K. Osei decides outside this page. GeFi only records the answer.</p>
                            <p style={st.smallMuted}>{v.scNT}</p>
                            {v.aS?.no ? (
                              <>
                                <p style={st.small}>{v.aS?.t}</p>
                                <div style={st.row}>
                                  <button type="button" onClick={v.aS?.sw} style={st.button}>
                                    {v.aS?.b}
                                  </button>
                                </div>
                              </>
                            ) : null}
                            {v.aS?.may ? (
                              <>
                                <div role="group" aria-label="Clause" style={st.wrap8}>
                                  {(v.scs ?? []).map((o: Values, i0: number) => (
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
                                {v.err?.sc ? (
                                  <p role="alert" id="e-sc1555" style={st.fieldError}>
                                    {v.err?.sc}
                                  </p>
                                ) : null}
                                {v.scJ ? <p style={st.smallMuted}>{v.scJ}</p> : null}
                                {v.scB ? <p style={st.small}>Excluded is not possible yet. {v.scB}</p> : null}
                                <label style={st.fieldLabel}>
                                  Judgement
                                  <select
                                    value={v.sa}
                                    onChange={v.setSa}
                                    id="sa1555"
                                    aria-invalid={v.inv?.err?.sa}
                                    aria-describedby="e-sa1555"
                                    style={st.input}
                                  >
                                    <option value="">Choose</option>
                                    <option value="in_scope">In scope</option>
                                    <option value="excluded">Excluded</option>
                                  </select>
                                </label>
                                {v.err?.sa ? (
                                  <p role="alert" id="e-sa1555" style={st.fieldError}>
                                    {v.err?.sa}
                                  </p>
                                ) : null}
                                <label style={st.fieldStack}>
                                  Reason
                                  <textarea
                                    id="sw1555"
                                    rows={2}
                                    maxLength={2000}
                                    value={v.sw}
                                    onChange={v.setSw}
                                    aria-invalid={v.inv?.err?.sw}
                                    aria-describedby="e-sw1555"
                                    style={st.textarea}
                                  />
                                </label>
                                {v.err?.sw ? (
                                  <p role="alert" id="e-sw1555" style={st.fieldError}>
                                    {v.err?.sw}
                                  </p>
                                ) : null}
                                <label style={st.fieldLabel}>
                                  Next review<span style={st.lightMuted}>{v.dw?.sx}</span>
                                  <input
                                    type="date"
                                    id="sx1555"
                                    value={v.sx}
                                    onChange={v.setSx}
                                    aria-invalid={v.inv?.err?.sx}
                                    aria-describedby="e-sx1555"
                                    style={st.input}
                                  />
                                </label>
                                {v.err?.sx ? (
                                  <p role="alert" id="e-sx1555" style={st.fieldError}>
                                    {v.err?.sx}
                                  </p>
                                ) : null}
                              </>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.scGo} style={st.buttonPrimary}>
                                Record this judgement
                              </button>
                            </div>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                    {v.rbO ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Add a rulebook for one company</h4>
                        <p style={st.smallMuted}>It starts as not settled. It never applies to every company by itself.</p>
                        <label style={st.fieldLabel}>
                          Rulebook
                          <select value={v.rb} onChange={v.setRb} id="rb1555" style={st.input}>
                            <option value="FW-C">Rulebook C (demo)</option>
                            <option value="FW-A">Rulebook A (demo)</option>
                            <option value="FW-B">Rulebook B (demo)</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Company
                          <select
                            value={v.co}
                            onChange={v.setCo}
                            id="co1555"
                            aria-invalid={v.inv?.err?.co}
                            aria-describedby="e-co1555"
                            style={st.input}
                          >
                            <option value="">Choose one company</option>
                            <option value="P">Northwind Analytics (parent)</option>
                            <option value="U">Northwind US Operations</option>
                            <option value="E">Northwind Europe</option>
                            <option value="K">Northwind UK</option>
                          </select>
                        </label>
                        {v.err?.co ? (
                          <p role="alert" id="e-co1555" style={st.fieldError}>
                            {v.err?.co}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.rbGo} style={st.buttonPrimary}>
                            Add it as not settled
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.mScope ? (
                      <p id="mscope1555" tabIndex={-1} role="status" style={st.callout}>
                        {v.mScope}
                      </p>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Excluded, with a reason: {v.nEx}</h3>
                      <span style={st.pill}>Calculated here, proposed rules</span>
                    </div>
                    {v.exN ? <p style={st.small}>{v.exN}</p> : null}
                    <ul style={st.plainList}>
                      {(v.exs ?? []).map((x: Values, i0: number) => (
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
                            gap: "2px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <strong>{x?.t}</strong>
                          <span>{x?.a}</span>
                          <span>{x?.b}</span>
                          <span style={st.muted}>{x?.c}</span>
                          {x?.e ? <span style={st.muted}>{x?.e}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Accepted exceptions: {v.nXc}</h3>
                      <span style={st.pill}>Calculated here, proposed rules</span>
                    </div>
                    <p style={st.smallMuted}>Each one accepts a gap until a date. The gap stays a gap.</p>
                    {v.xcN ? <p style={st.small}>{v.xcN}</p> : null}
                    <ul style={st.plainList}>
                      {(v.xcs ?? []).map((x: Values, i0: number) => (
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
                            gap: "2px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <strong>{x?.t}</strong>
                          <span>{x?.a}</span>
                          <span>{x?.b}</span>
                          <span style={st.muted}>{x?.c}</span>
                        </li>
                      ))}
                    </ul>
                    {v.pxY ? (
                      <>
                        <h4 style={st.h14}>Past exceptions, kept</h4>
                        <ul style={st.plainList}>
                          {(v.pxs ?? []).map((x: Values, i0: number) => (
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
                                gap: "2px",
                                overflowWrap: "anywhere",
                              }}
                            >
                              <strong>{x?.t}</strong>
                              <span>{x?.a}</span>
                              <span style={st.muted}>{x?.b}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                    {v.canA ? <p style={st.tinyMutedText}>To accept another, open its control above.</p> : null}
                  </section>
                </div>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Control matrix and evidence index</h3>
                  <span style={st.pill}>Preview only</span>
                </div>
                {v.canA ? (
                  <div role="group" aria-label="Whose view" style={st.wrap8}>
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
                ) : null}
                <p id="au1555" tabIndex={-1} role="status" style={st.answer}>
                  {v.auT}
                </p>
                <p style={st.smallMuted}>{v.auP}</p>
                {v.mxY ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Control matrix, {v.auD}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("22%")}>
                              Clause
                            </th>
                            <th scope="col" style={st.columnHead("16%")}>
                              Reference
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              Control and owner
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              What is not settled
                            </th>
                            <th scope="col" style={st.columnHead("24%")}>
                              Result, and what came before
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.mx ?? []).map((r: Values, i0: number) => (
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
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span> {r?.f}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Control matrix, {v.auD}</div>
                        <ul style={st.plainList}>
                          {(v.mx ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Reference</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Control and owner</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>What is not settled</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Result, and what came before</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span> {r?.f}
                                  </dd>
                                </div>
                              </dl>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Evidence index, by the day it was collected</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("17%")}>
                              Collected
                            </th>
                            <th scope="col" style={st.columnHead("38%")}>
                              Evidence
                            </th>
                            <th scope="col" style={st.columnHead("14%")}>
                              Control
                            </th>
                            <th scope="col" style={st.columnHead("17%")}>
                              Ends
                            </th>
                            <th scope="col" style={st.columnHead("14%")}>
                              State
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.ix ?? []).map((r: Values, i0: number) => (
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
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Evidence index, by the day it was collected</div>
                        <ul style={st.plainList}>
                          {(v.ix ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Evidence</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Control</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Ends</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>State</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
                                  </dd>
                                </div>
                              </dl>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <p style={st.tinyMutedText}>{v.fpT}</p>
                  </>
                ) : null}
                {v.mxN ? <p style={st.text}>Nothing is shown: no clause, no control, no evidence and no count.</p> : null}
                {v.canA ? (
                  <>
                    {v.rvY ? (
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
                            Remove the auditor’s access from<span style={st.lightMuted}>{v.dw?.rv}</span>
                            <input
                              type="date"
                              id="rv1555"
                              value={v.rv}
                              onChange={v.setRv}
                              aria-invalid={v.inv?.err?.rv}
                              aria-describedby="e-rv1555"
                              style={st.input}
                            />
                          </label>
                          <div style={st.row}>
                            <button type="button" onClick={v.rvGo} style={st.button}>
                              Remove access
                            </button>
                          </div>
                        </div>
                        {v.err?.rv ? (
                          <p role="alert" id="e-rv1555" style={st.fieldError}>
                            {v.err?.rv}
                          </p>
                        ) : null}
                      </>
                    ) : null}
                    {v.mAud ? (
                      <p id="maud1555" tabIndex={-1} role="status" style={st.callout}>
                        {v.mAud}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="hs1555" style={st.buttonHeld}>
                        ⊘ Send this to the auditor
                      </button>
                    </div>
                    <p id="hs1555" style={st.tinyMuted}>
                      Unavailable. Giving an outside person access or a file is held in the pilot. This is a preview inside the page.
                    </p>
                  </>
                ) : null}
              </section>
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
            <div style={st.stack16min}>
              {v.canL ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Not available in GeFi</h3>
                    <span style={st.pill}>Unavailable</span>
                  </div>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="ha1555" style={st.buttonHeld}>
                      ⊘ Decide that a rulebook applies
                    </button>
                  </div>
                  <p id="ha1555" style={st.tinyMuted}>
                    Held for a qualified reviewer. GeFi records the answer and its reason.
                  </p>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hb1555" style={st.buttonHeld}>
                      ⊘ Send an evidence request
                    </button>
                  </div>
                  <p id="hb1555" style={st.tinyMuted}>
                    Requests are demo data. Nobody is notified.
                  </p>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hc1555" style={st.buttonHeld}>
                      ⊘ Attach a file
                    </button>
                  </div>
                  <p id="hc1555" style={st.tinyMuted}>
                    Evidence here is a name, a version and dates. No file is stored.
                  </p>
                </section>
              ) : null}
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
                          <strong>Clause, company, reason, reviewer, next review</strong>
                          <br />
                          entityId, activity, region, framework, frameworkVersion, applicability, rationale, reviewer, nextReviewOn
                          <br />
                          <span style={st.muted}>
                            Demo data. Rules from control-register.ts, revision 81f0d7739, merged in pull request #1892 as an
                            offline reference. Nothing in the product calls it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Control, evidence dates, test, exception</strong>
                          <br />
                          dueOn, collectedOn, validUntil, sampled, failed, expiresOn
                          <br />
                          <span style={st.muted}>Same pull request</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Case steps and who may take them</strong>
                          <br />
                          contain, remediate, retest, close, policy_revised
                          <br />
                          <span style={st.muted}>Same pull request. Calculated on this page.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            An open case or a partial test counts as a gap, an exception covers only the gaps it was accepted for, no case
                            closes while the latest test has failed, late cases, new deadlines, earlier tests and judgements, which cases a
                            revision reopens, when a clause can be excluded, who may accept an exception and for how long
                          </strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed on this page only. The pull request does not have these rules.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Evidence requests and removal of access</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed. No stored record or screen exists for them.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Check code</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Worked out on this page to show that the content changed. It is not a security seal.</span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div style={st.stack16min}>
              <section aria-label="Demo conditions" style={st.dashedPanel}>
                <h4 style={st.h14}>Demo conditions</h4>
                <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
                <label style={st.fieldLabel}>
                  Viewing as
                  <select value={v.who} onChange={v.setWho} id="who1555" style={st.input}>
                    <option value="AO">A. Okafor, treasurer and owner</option>
                    <option value="RL">R. Lindqvist, analyst, control owner</option>
                    <option value="MH">M. Haddad, reviewer</option>
                    <option value="TW">T. Weber, independent validator</option>
                    <option value="KO">K. Osei, independent reviewer</option>
                    <option value="JP">J. Park, read-only</option>
                    <option value="PR">P. Renner (demo), auditor, limited view</option>
                  </select>
                </label>
                {v.canL ? (
                  <>
                    <label style={st.checkRow}>
                      <input type="checkbox" checked={!!v.fail} onChange={v.setFail} style={st.checkbox} />
                      The next record does not save
                    </label>
                    {v.tcY ? (
                      <>
                        <div style={st.row}>
                          <button type="button" onClick={v.tcGo} style={st.button}>
                            Try to close {v.tcN} now
                          </button>
                        </div>
                        {v.mTry ? (
                          <p id="mtry1555" tabIndex={-1} role="status" style={st.callout}>
                            {v.mTry}
                          </p>
                        ) : null}
                      </>
                    ) : null}
                  </>
                ) : null}
              </section>
              {v.canL ? (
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
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>The fix is recorded. M. Haddad retests it next</h3>
          </div>
          <p style={st.lead}>
            On 20 Jan 2027 (simulated) R. Lindqvist recorded a fix on CASE-031. The gap has not changed: it stays under EXC-004 until
            someone else retests the fix and closes the case. Nothing here is stored, and a mockup cannot show that a fix worked.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the case as M. Haddad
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
            <h3 style={st.h18}>No clause is listed yet</h3>
          </div>
          <p style={st.lead}>
            No reviewed scope of activities and countries exists, so nothing is in scope, excluded or waiting. A rulebook is never added by
            default. It is added for one company and starts as not settled.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              See the empty register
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
            <h3 style={st.h18}>Loading the register</h3>
          </div>
          <p style={st.lead}>
            Clauses, controls, evidence dates and case history are being read. No figure is shown until all of them are here.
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
            <h3 style={st.h18}>You cannot open this register</h3>
          </div>
          <p style={st.lead}>
            The auditor’s access to this register was removed. Nothing is shown, not even a count. Ask A. Okafor, who owns the project.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              See it as P. Renner (demo)
            </button>
          </div>
        </div>
      ) : null}
      {v.noT ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>{v.noH}</h3>
          </div>
          <p style={st.lead}>{v.noP_}</p>
        </div>
      ) : null}
      {v.is?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>A new policy version reopened CASE-031</h3>
          </div>
          <p style={st.lead}>
            POL-BCP r4 came in on 10 Feb 2027 (simulated). CASE-031 was closed on 28 Jan 2027 and is open again. Its earlier fix, retest and
            closure stay in the history. No exception covers the gap now.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Open the reopened case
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
            <h3 style={st.h18}>The evidence did not save</h3>
          </div>
          <p style={st.lead}>
            M. Haddad tried to put EVD-013 on file, and the save failed (simulated). EVD-013 is still missing and OBL-012 still has a gap.
            The end date typed is kept, so it can be tried again.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Try again as M. Haddad
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1555() {
  return <IssueScreen issue={1555} screen={Screen} context={Context} view={View} />;
}
