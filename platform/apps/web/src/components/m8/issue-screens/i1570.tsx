"use client";
// #1570 Sponsorship and bounty terms with revisions
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1570.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · {v.hdN}</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>Funding / Agreements (proposed)</div>
        <h2 style={st.title}>Sponsorship and bounty agreements</h2>
        <p style={st.intro}>
          Which terms are agreed, which work is accepted, and what is requested, documented and received. A proposal with fictional data:
          nothing is stored, sent or paid.
        </p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.k1l} value={v.k1} note={v.k1s} />
          <Kpi label={v.k2l} value={v.k2} note={v.k2s} />
          <Kpi label={v.k3l} value={v.k3} note={v.k3s} />
          <Kpi label={v.k4l} value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.den ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing is shared with you here</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <p
                id="no1570"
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
                There is nothing to show.
              </p>
              <p style={st.smallMuted}>If you expected something, ask the person who invited you.</p>
            </section>
          ) : null}
          {v.empY ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Agreements in PRJ-032</h3>
                <span style={st.pill}>Demo data</span>
              </div>
              <p id="em1570" tabIndex={-1} role="status" style={st.answerLarge}>
                {v.emT}
              </p>
              <p style={st.text}>{v.emP}</p>
              <p style={st.tinyMutedText}>{v.pol}</p>
            </section>
          ) : null}
          {v.spY ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Can SPN-003 be agreed?</h3>
                <span style={st.pill}>Demo data</span>
              </div>
              <p id="hd1570" tabIndex={-1} role="status" style={st.answerLarge}>
                {v.hT}
              </p>
              <p style={st.text}>{v.hP}</p>
              {v.hN ? <p style={st.text}>{v.hN}</p> : null}
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>{v.rvH}</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("11%")}>
                        Revision
                      </th>
                      <th scope="col" style={st.columnHead("33%")}>
                        Saved
                      </th>
                      <th scope="col" style={st.columnHead("34%")}>
                        What changed
                      </th>
                      <th scope="col" style={st.columnHead("22%")}>
                        Agreed by both parties?
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.revs ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>{v.rvH}</div>
                  <ul style={st.plainList}>
                    {(v.revs ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Saved</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>What changed</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Agreed by both parties?</dt>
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
              {v.agN ? <p style={st.small}>{v.agA?.t}</p> : null}
              <div style={st.row}>
                {v.gnY ? (
                  <button type="button" onClick={v.gnGo} style={st.buttonPrimary}>
                    {v.gnB}
                  </button>
                ) : null}
                {v.agM ? (
                  <button type="button" onClick={v.agGo} style={st.buttonPrimary}>
                    {v.agB}
                  </button>
                ) : null}
                {v.agO ? (
                  <button type="button" onClick={v.agGo} style={st.button}>
                    {v.agB}
                  </button>
                ) : null}
                {v.agNb ? (
                  <button type="button" onClick={v.agA?.go} style={st.button}>
                    {v.agA?.b}
                  </button>
                ) : null}
                <button type="button" onClick={v.rvF} aria-expanded={v.rvX} style={st.button}>
                  {v.rvT}
                </button>
                <button type="button" onClick={v.tmF} aria-expanded={v.tmX} style={st.button}>
                  {v.tmT}
                </button>
              </div>
              {v.agO && v.agD ? <p style={st.tinyMutedText}>{v.agD}</p> : null}
              {v.mAg ? (
                <p id="mag1570" tabIndex={-1} role="status" style={st.callout}>
                  {v.mAg}
                </p>
              ) : null}
              {v.tmO ? (
                <>
                  <p style={st.smallMuted}>
                    Two different types with the same twelve terms. Only a bounty has a claim rule. Every saved revision stays readable.
                  </p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 390px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    {v.spY ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Research sponsorship SPN-003</h4>
                        <div role="group" aria-label="Revision" style={st.wrap8}>
                          {(v.tmr ?? []).map((o: Values, i0: number) => (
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
                        <dl style={st.factList}>
                          {(v.tms ?? []).map((d: Values, i0: number) => (
                            <div key={i0} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : null}
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>Task bounty BNT-008</h4>
                      <dl style={st.factList}>
                        {(v.tmb ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    {v.t11Y ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Task bounty BNT-011</h4>
                        <dl style={st.factList}>
                          {(v.t11 ?? []).map((d: Values, i0: number) => (
                            <div key={i0} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : null}
                  </div>
                </>
              ) : null}
              <p style={st.tinyMutedText}>{v.pol}</p>
            </section>
          ) : null}
          {v.edY ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>{v.mgT}</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p
                id="mg1570"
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
                {v.mgP}
              </p>
              {v.mrB ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>What differs</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("13%")}>
                            Term
                          </th>
                          <th scope="col" style={st.columnHead("18%")}>
                            You opened: {v.mO}
                          </th>
                          <th scope="col" style={st.columnHead("23%")}>
                            Saved since: {v.mL}
                          </th>
                          <th scope="col" style={st.columnHead("27%")}>
                            Your draft
                          </th>
                          <th scope="col" style={st.columnHead("19%")}>
                            Goes into revision {v.nx}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.mr ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>What differs</div>
                      <ul style={st.plainList}>
                        {(v.mr ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>You opened: {v.mO}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Saved since: {v.mL}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Your draft</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.d}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Goes into revision {v.nx}</dt>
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
                </>
              ) : null}
              {v.mrS ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>What differs</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("20%")}>
                            Term
                          </th>
                          <th scope="col" style={st.columnHead("40%")}>
                            {v.mO}
                          </th>
                          <th scope="col" style={st.columnHead("40%")}>
                            Your draft
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.mr ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th scope="row" style={st.cellHead}>
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cell}>
                              {r?.b}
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
                      <div style={st.strong14}>What differs</div>
                      <ul style={st.plainList}>
                        {(v.mr ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>{v.mO}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Your draft</dt>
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
              {v.chY ? (
                <ul style={st.plainList}>
                  {(v.chs ?? []).map((x: Values, i0: number) => (
                    <li
                      key={i0}
                      id={x?.li}
                      style={{
                        border: "1px solid var(--wa)",
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                      }}
                    >
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "center" }}>
                        <h4 style={st.h14}>Your choice: {x?.t}</h4>
                        <div role="group" aria-label={x?.t} style={st.wrap8}>
                          {(x?.o ?? []).map((o: Values, i2: number) => (
                            <button
                              key={i2}
                              type="button"
                              id={o?.id}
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
                      {x?.w ? (
                        <>
                          <label style={st.fieldStack}>
                            One text for both
                            <textarea
                              id={x?.tid}
                              rows={2}
                              maxLength={2000}
                              value={x?.tx}
                              onChange={x?.set}
                              aria-invalid={x?.bad}
                              aria-describedby={x?.eid}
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
                                minHeight: "60px",
                                resize: "vertical",
                                lineHeight: "1.5",
                              }}
                            />
                          </label>
                          {x?.dm ? (
                            <div style={st.row}>
                              <button type="button" onClick={x?.dmGo} style={st.button}>
                                Use the demo text
                              </button>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      {x?.e ? (
                        <p role="alert" id={x?.eid} style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: x?.ec }}>
                          {x?.e}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {v.edO ? (
                <div style={st.boxStrong}>
                  <h4 style={st.h14}>Edit your draft</h4>
                  <p style={st.tinyMutedText}>
                    Milestones 1 and 2 already have work on them, so only milestone 3 can change here. Sponsor, contributor and reviewer
                    stay as they are: in this demo nobody else can take these roles. An amount can be at most USD 1,000,000,000.
                  </p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Requested, USD
                      <input
                        type="text"
                        inputMode="decimal"
                        id="amt1570"
                        value={v.amt}
                        onChange={v.setAmt}
                        aria-invalid={v.inv?.err?.amt}
                        aria-describedby="e-amt1570"
                        style={st.input}
                      />
                    </label>
                    <label style={st.fieldLabel}>
                      Milestone 3, USD
                      <input
                        type="text"
                        inputMode="decimal"
                        id="a31570"
                        value={v.a3}
                        onChange={v.setA3}
                        aria-invalid={v.inv?.err?.a3}
                        aria-describedby="e-a31570"
                        style={st.input}
                      />
                    </label>
                    <label style={st.fieldLabel}>
                      Milestone 3 is due<span style={st.lightMuted}>{v.dw?.due}</span>
                      <input
                        type="date"
                        id="due1570"
                        value={v.due}
                        onChange={v.setDue}
                        aria-invalid={v.inv?.err?.due}
                        aria-describedby="e-due1570"
                        style={st.input}
                      />
                    </label>
                  </div>
                  {v.err?.amt ? (
                    <p role="alert" id="e-amt1570" style={st.fieldError}>
                      {v.err?.amt}
                    </p>
                  ) : null}
                  {v.err?.a3 ? (
                    <p role="alert" id="e-a31570" style={st.fieldError}>
                      {v.err?.a3}
                    </p>
                  ) : null}
                  {v.err?.due ? (
                    <p role="alert" id="e-due1570" style={st.fieldError}>
                      {v.err?.due}
                    </p>
                  ) : null}
                  <label style={st.fieldStack}>
                    Deliverable of milestone 3
                    <textarea
                      id="d31570"
                      rows={2}
                      maxLength={2000}
                      value={v.d3}
                      onChange={v.setD3}
                      aria-invalid={v.inv?.err?.d3}
                      aria-describedby="e-d31570"
                      style={st.textarea}
                    />
                  </label>
                  {v.err?.d3 ? (
                    <p role="alert" id="e-d31570" style={st.fieldError}>
                      {v.err?.d3}
                    </p>
                  ) : null}
                  <label style={st.fieldStack}>
                    Rights
                    <textarea
                      id="rt1570"
                      rows={2}
                      maxLength={2000}
                      value={v.rt}
                      onChange={v.setRt}
                      aria-invalid={v.inv?.err?.rt}
                      aria-describedby="e-rt1570"
                      style={st.textarea}
                    />
                  </label>
                  {v.err?.rt ? (
                    <p role="alert" id="e-rt1570" style={st.fieldError}>
                      {v.err?.rt}
                    </p>
                  ) : null}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                      <label style={st.fieldStack}>
                        Withdrawal
                        <textarea
                          id="wd1570"
                          rows={2}
                          maxLength={2000}
                          value={v.wd}
                          onChange={v.setWd}
                          aria-invalid={v.inv?.err?.wd}
                          aria-describedby="e-wd1570"
                          style={st.textarea}
                        />
                      </label>
                      {v.err?.wd ? (
                        <p role="alert" id="e-wd1570" style={st.fieldError}>
                          {v.err?.wd}
                        </p>
                      ) : null}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                      <label style={st.fieldStack}>
                        Disputes
                        <textarea
                          id="dp1570"
                          rows={2}
                          maxLength={2000}
                          value={v.dp}
                          onChange={v.setDp}
                          aria-invalid={v.inv?.err?.dp}
                          aria-describedby="e-dp1570"
                          style={st.textarea}
                        />
                      </label>
                      {v.err?.dp ? (
                        <p role="alert" id="e-dp1570" style={st.fieldError}>
                          {v.err?.dp}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
              <div style={st.row}>
                {v.svM ? (
                  <button type="button" onClick={v.svGo} id="sv1570" style={st.buttonPrimary}>
                    Save as revision {v.nx}
                  </button>
                ) : null}
                {v.svL ? (
                  <button type="button" onClick={v.svGo} style={st.button}>
                    Save as revision {v.nx}
                  </button>
                ) : null}
                <button type="button" onClick={v.edF} aria-expanded={v.edX} style={st.button}>
                  {v.edB}
                </button>
                {v.drY ? (
                  <button type="button" onClick={v.dcGo} id="dd1570" style={st.button}>
                    Discard my draft
                  </button>
                ) : null}
                <p style={st.tinyMutedText}>Saving does not notify the sponsor and is not an agreement.</p>
              </div>
              {v.mMg ? (
                <p id="mmg1570" tabIndex={-1} role="status" style={st.callout}>
                  {v.mMg}
                </p>
              ) : null}
            </section>
          ) : null}
          {v.amY ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Is accepted work kept apart from any payment?</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p id="am1570" tabIndex={-1} role="status" style={st.answer}>
                {v.amT}
              </p>
              {v.spY ? (
                <>
                  <div
                    role="group"
                    aria-label={v.barA}
                    style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))", gap: "16px 28px" }}
                  >
                    <div style={st.stack8}>
                      <h4 style={st.h14}>Money, SPN-003</h4>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", alignItems: "center", fontSize: "13px" }}>
                        <span style={{ flex: "0 0 150px" }}>Requested</span>
                        <span
                          aria-hidden="true"
                          style={{
                            flex: "1 1 120px",
                            height: "18px",
                            border: "1px solid var(--control-border)",
                            borderRadius: "4px",
                            background: "var(--bg)",
                            overflow: "hidden",
                            display: "block",
                          }}
                        >
                          <span style={{ display: "block", height: "100%", width: v.b1, background: "var(--control-border)" }} />
                        </span>
                        <span className={css.num} style={{ flex: "0 0 88px", fontWeight: "600" }}>
                          {v.v1}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", alignItems: "center", fontSize: "13px" }}>
                        <span style={{ flex: "0 0 150px" }}>Documented</span>
                        <span
                          aria-hidden="true"
                          style={{
                            flex: "1 1 120px",
                            height: "18px",
                            border: "1px solid var(--control-border)",
                            borderRadius: "4px",
                            background: "var(--bg)",
                            overflow: "hidden",
                            display: "block",
                          }}
                        >
                          <span style={{ display: "block", height: "100%", width: v.b2, background: "var(--prit)" }} />
                        </span>
                        <span className={css.num} style={{ flex: "0 0 88px", fontWeight: "600" }}>
                          {v.v2}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", alignItems: "center", fontSize: "13px" }}>
                        <span style={{ flex: "0 0 150px" }}>Received</span>
                        <span
                          aria-hidden="true"
                          style={{
                            flex: "1 1 120px",
                            height: "18px",
                            border: "1px solid var(--control-border)",
                            borderRadius: "4px",
                            background: "var(--bg)",
                            overflow: "hidden",
                            display: "block",
                          }}
                        >
                          <span style={{ display: "block", height: "100%", width: v.b3, background: "var(--prit)" }} />
                        </span>
                        <span className={css.num} style={{ flex: "0 0 88px", fontWeight: "600" }}>
                          {v.v3}
                        </span>
                      </div>
                    </div>
                    <div style={st.stack8}>
                      <h4 style={st.h14}>Agreed value of the work, SPN-003. Not a payment</h4>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", alignItems: "center", fontSize: "13px" }}>
                        <span style={{ flex: "0 0 150px" }}>Accepted</span>
                        <span
                          aria-hidden="true"
                          style={{
                            flex: "1 1 120px",
                            height: "18px",
                            border: "1px solid var(--control-border)",
                            borderRadius: "4px",
                            background: "var(--bg)",
                            overflow: "hidden",
                            display: "block",
                          }}
                        >
                          <span style={{ display: "block", height: "100%", width: v.b4, background: "var(--mu)" }} />
                        </span>
                        <span className={css.num} style={{ flex: "0 0 88px", fontWeight: "600" }}>
                          {v.v4}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", alignItems: "center", fontSize: "13px" }}>
                        <span style={{ flex: "0 0 150px" }}>Disputed</span>
                        <span
                          aria-hidden="true"
                          style={{
                            flex: "1 1 120px",
                            height: "18px",
                            border: "1px solid var(--control-border)",
                            borderRadius: "4px",
                            background: "var(--bg)",
                            overflow: "hidden",
                            display: "block",
                          }}
                        >
                          <span style={{ display: "block", height: "100%", width: v.b5, background: "var(--bad)" }} />
                        </span>
                        <span className={css.num} style={{ flex: "0 0 88px", fontWeight: "600" }}>
                          {v.v5}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", alignItems: "center", fontSize: "13px" }}>
                        <span style={{ flex: "0 0 150px" }}>Not accepted</span>
                        <span
                          aria-hidden="true"
                          style={{
                            flex: "1 1 120px",
                            height: "18px",
                            border: "1px solid var(--control-border)",
                            borderRadius: "4px",
                            background: "var(--bg)",
                            overflow: "hidden",
                            display: "block",
                          }}
                        >
                          <span style={{ display: "block", height: "100%", width: v.b6, background: "var(--control-border)" }} />
                        </span>
                        <span className={css.num} style={{ flex: "0 0 88px", fontWeight: "600" }}>
                          {v.v6}
                        </span>
                      </div>
                    </div>
                  </div>
                  <p style={st.smallMuted}>{v.bnV}</p>
                  {v.momY ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>What each step on the work changed, SPN-003</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("28%")}>
                                Step
                              </th>
                              <th scope="col" style={st.columnHead("12%", "right")}>
                                Accepted
                              </th>
                              <th scope="col" style={st.columnHead("12%", "right")}>
                                Disputed
                              </th>
                              <th scope="col" style={st.columnHead("12%", "right")}>
                                Not accepted
                              </th>
                              <th scope="col" style={st.columnHead("12%", "right")}>
                                Requested
                              </th>
                              <th scope="col" style={st.columnHead("12%", "right")}>
                                Documented
                              </th>
                              <th scope="col" style={st.columnHead("12%", "right")}>
                                Received
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.mom ?? []).map((r: Values, i0: number) => (
                              <tr key={i0}>
                                <th scope="row" style={st.cellHead}>
                                  {r?.a}
                                </th>
                                <td className={css.num} style={st.cellRight}>
                                  {r?.b}
                                </td>
                                <td className={css.num} style={st.cellRight}>
                                  {r?.c}
                                </td>
                                <td className={css.num} style={st.cellRight}>
                                  {r?.d}
                                </td>
                                <td className={css.num} style={st.cellRight}>
                                  {r?.e}
                                </td>
                                <td className={css.num} style={st.cellRight}>
                                  {r?.f}
                                </td>
                                <td className={css.num} style={st.cellRight}>
                                  {r?.g}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      {v.narrow ? (
                        <div style={st.stack8}>
                          <div style={st.strong14}>What each step on the work changed, SPN-003</div>
                          <ul style={st.plainList}>
                            {(v.mom ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Accepted</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Disputed</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.c}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Not accepted</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.d}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Requested</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.e}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Documented</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.f}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Received</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.g}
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
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>The three amounts by agreement and currency</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("28%")}>
                        Agreement
                      </th>
                      <th scope="col" style={st.columnHead("20%")}>
                        Requested
                      </th>
                      <th scope="col" style={st.columnHead("28%")}>
                        Documented commitment
                      </th>
                      <th scope="col" style={st.columnHead("24%")}>
                        Received with a bank record
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.tot ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>The three amounts by agreement and currency</div>
                  <ul style={st.plainList}>
                    {(v.tot ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Requested</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Documented commitment</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Received with a bank record</dt>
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
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                  {v.gapY ? <p style={st.smallMuted}>{v.gapT}</p> : null}
                  {v.amX ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.eurF} style={st.button}>
                        {v.eurT}
                      </button>
                      <button type="button" onClick={v.rfF} aria-expanded={v.rfP} style={st.button}>
                        {v.rfT}
                      </button>
                    </div>
                  ) : null}
                </div>
                <div style={st.stack6min}>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hp1570" style={st.buttonHeld}>
                      ⊘ Pay for accepted work
                    </button>
                  </div>
                  <p id="hp1570" style={st.tinyMuted}>
                    Unavailable. Accepting work never creates a payment, a payout, a wallet entry or a receipt. Any payment happens outside
                    GeFi and is not decided here.
                  </p>
                </div>
              </div>
              {v.rfO && v.amX ? (
                <>
                  <div role="group" aria-label="Record to try" style={st.wrap8}>
                    {(v.rfs ?? []).map((o: Values, i0: number) => (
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
                  {v.mAm ? (
                    <p id="mam1570" tabIndex={-1} role="status" style={st.callout}>
                      {v.mAm}
                    </p>
                  ) : null}
                </>
              ) : null}
            </section>
          ) : null}
          {v.wkY ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>{v.wkH}</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p id="wk1570" tabIndex={-1} role="status" style={st.answer}>
                {v.wkT}
              </p>
              {v.wkP ? <p style={st.smallMuted}>{v.wkP}</p> : null}
              {v.spY ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Milestones of SPN-003, revision {v.lr}</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("11%")}>
                            Milestone
                          </th>
                          <th scope="col" style={st.columnHead("32%")}>
                            Deliverable
                          </th>
                          <th scope="col" style={st.columnHead("14%")}>
                            Agreed value
                          </th>
                          <th scope="col" style={st.columnHead("19%")}>
                            Due
                          </th>
                          <th scope="col" style={st.columnHead("24%")}>
                            State
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.ms ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Milestones of SPN-003, revision {v.lr}</div>
                      <ul style={st.plainList}>
                        {(v.ms ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Deliverable</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Agreed value</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Due</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.d}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>State</dt>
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
                </>
              ) : null}
              {v.vsY ? (
                <div role="group" aria-label="Submitted version" style={st.wrap8}>
                  {(v.vss ?? []).map((o: Values, i0: number) => (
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
              {v.vY ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "16px 24px", alignItems: "flex-start" }}>
                  <div style={{ flex: "5 1 min(100%, 500px)", minWidth: "0" }}>
                    <div style={st.stack12min}>
                      {v.cpY ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>
                                {v.cpT}: {v.cpS}
                              </caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("21%")}>
                                    Line
                                  </th>
                                  <th scope="col" style={st.columnHead("31%")}>
                                    {v.cpA}
                                  </th>
                                  <th scope="col" style={st.columnHead("31%")}>
                                    {v.cpB}
                                  </th>
                                  <th scope="col" style={st.columnHead("17%")}>
                                    Change
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.cp ?? []).map((r: Values, i0: number) => (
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
                              <div style={st.strong14}>
                                {v.cpT}: {v.cpS}
                              </div>
                              <ul style={st.plainList}>
                                {(v.cp ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>{v.cpA}</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>{v.cpB}</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.c}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Change</dt>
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
                      {v.cpN ? (
                        <>
                          <h4 style={st.h14}>{v.cpB}</h4>
                          <dl style={st.factList}>
                            {(v.vd ?? []).map((d: Values, i0: number) => (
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
                    </div>
                  </div>
                  <div style={{ flex: "3 1 min(100%, 300px)", minWidth: "0" }}>
                    <div style={st.stack12min}>
                      <h4 style={st.h14}>History of {v.cpH}</h4>
                      <ol style={st.plainListTight}>
                        {(v.vh ?? []).map((x: Values, i0: number) => (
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
                      {v.dcO ? (
                        <div style={st.boxStrong}>
                          <h4 style={st.h14}>{v.dcH}</h4>
                          {v.dcQ ? <p style={st.tinyMutedText}>{v.dcQ}</p> : null}
                          <p style={st.tinyMutedText}>A decision is final here unless it is challenged.</p>
                          {v.dcR ? <p style={st.small}>{v.dcR}</p> : null}
                          <div role="group" aria-label="Conflict of interest" style={st.wrap8}>
                            {(v.cfs ?? []).map((o: Values, i0: number) => (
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
                          {v.err?.cf ? (
                            <p role="alert" id="e-cf1570" style={st.fieldError}>
                              {v.err?.cf}
                            </p>
                          ) : null}
                          {v.cfY ? (
                            <>
                              <label style={st.fieldStack}>
                                What is the conflict?
                                <textarea
                                  id="rs1570"
                                  rows={2}
                                  maxLength={2000}
                                  value={v.rs}
                                  onChange={v.setRs}
                                  aria-invalid={v.inv?.err?.rs}
                                  aria-describedby="e-rs1570"
                                  style={st.textarea}
                                />
                              </label>
                              {v.err?.rs ? (
                                <p role="alert" id="e-rs1570" style={st.fieldError}>
                                  {v.err?.rs}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v.dcGo2} id="dc1570" style={st.buttonPrimary}>
                                  Record the conflict
                                </button>
                                <button type="button" onClick={v.rsDm} style={st.button}>
                                  Use the demo text
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v.cfN ? (
                            <>
                              <div role="group" aria-label="Decision" style={st.wrap8}>
                                {(v.des ?? []).map((o: Values, i0: number) => (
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
                              {v.err?.de ? (
                                <p role="alert" id="e-de1570" style={st.fieldError}>
                                  {v.err?.de}
                                </p>
                              ) : null}
                              <label style={st.fieldStack}>
                                Reason
                                <textarea
                                  id="rs1570"
                                  rows={2}
                                  maxLength={2000}
                                  value={v.rs}
                                  onChange={v.setRs}
                                  aria-invalid={v.inv?.err?.rs}
                                  aria-describedby="e-rs1570"
                                  style={st.textarea}
                                />
                              </label>
                              {v.err?.rs ? (
                                <p role="alert" id="e-rs1570" style={st.fieldError}>
                                  {v.err?.rs}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v.dcGo2} id="dc1570" style={st.buttonPrimary}>
                                  Record the decision
                                </button>
                                <button type="button" onClick={v.rsDm} style={st.button}>
                                  Use the demo text
                                </button>
                              </div>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                      {v.dcN ? (
                        <>
                          <p style={st.small}>{v.dcA?.t}</p>
                          {v.dcA?.b ? (
                            <div style={st.row}>
                              <button type="button" onClick={v.dcA?.go} style={st.button}>
                                {v.dcA?.b}
                              </button>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      {v.sbY ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.sbGo} style={st.buttonPrimary}>
                            Submit version 3 (demo)
                          </button>
                        </div>
                      ) : null}
                      {v.cgY ? (
                        <>
                          <div style={st.row}>
                            <button type="button" onClick={v.cgF} aria-expanded={v.cgP} style={st.button}>
                              {v.cgT}
                            </button>
                          </div>
                          {v.cgO ? (
                            <div style={st.boxStrong}>
                              <div role="group" aria-label="What is challenged" style={st.wrap8}>
                                {(v.cgs ?? []).map((o: Values, i0: number) => (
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
                              {v.err?.cg ? (
                                <p role="alert" id="e-cg1570" style={st.fieldError}>
                                  {v.err?.cg}
                                </p>
                              ) : null}
                              <label style={st.fieldStack}>
                                Reason for the challenge
                                <textarea
                                  id="cr1570"
                                  rows={2}
                                  maxLength={2000}
                                  value={v.cr}
                                  onChange={v.setCr}
                                  aria-invalid={v.inv?.err?.cr}
                                  aria-describedby="e-cr1570"
                                  style={st.textarea}
                                />
                              </label>
                              {v.err?.cr ? (
                                <p role="alert" id="e-cr1570" style={st.fieldError}>
                                  {v.err?.cr}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                {v.cgM ? (
                                  <button type="button" onClick={v.cgGo} style={st.buttonPrimary}>
                                    Record the challenge
                                  </button>
                                ) : null}
                                {v.cgL ? (
                                  <button type="button" onClick={v.cgGo} style={st.button}>
                                    Record the challenge
                                  </button>
                                ) : null}
                                <button type="button" onClick={v.crDm} style={st.button}>
                                  Use the demo text
                                </button>
                              </div>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      {v.cgS ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.cgS} style={st.button}>
                            Challenge milestone 1 as D. Lane (demo)
                          </button>
                        </div>
                      ) : null}
                      {v.mWk ? (
                        <p id="mwk1570" tabIndex={-1} role="status" style={st.callout}>
                          {v.mWk}
                        </p>
                      ) : null}
                      <p style={st.small}>{v.vR}</p>
                      {v.mdY ? (
                        <>
                          <div style={st.row}>
                            <button type="button" aria-disabled="true" aria-describedby="hl1570" style={st.buttonHeld}>
                              ⊘ Make MDL-0051 a live service
                            </button>
                          </div>
                          <p id="hl1570" style={st.tinyMuted}>
                            {v.mdT}
                          </p>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}
              {v.polK ? <p style={st.tinyMutedText}>{v.pol}</p> : null}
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
              {v.bnY ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Who holds bounty BNT-008?</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p id="bn1570" tabIndex={-1} role="status" style={st.answer}>
                    {v.bnT}
                  </p>
                  <p style={st.smallMuted}>{v.bnP}</p>
                  <ol style={st.plainListTight}>
                    {(v.bnH ?? []).map((x: Values, i0: number) => (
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
                  <div style={st.row}>
                    {v.clY ? (
                      <button type="button" onClick={v.clGo} style={st.button}>
                        Claim BNT-008
                      </button>
                    ) : null}
                    {v.rlY ? (
                      <button type="button" onClick={v.rlGo} style={st.button}>
                        Release the claim
                      </button>
                    ) : null}
                    {v.suY ? (
                      <button type="button" onClick={v.suGo} style={st.buttonPrimary}>
                        Submit version 1 (demo)
                      </button>
                    ) : null}
                    {v.bvA?.b ? (
                      <button type="button" onClick={v.bvA?.go} style={st.button}>
                        {v.bvA?.b}
                      </button>
                    ) : null}
                  </div>
                  {v.mBn ? (
                    <p id="mbn1570" tabIndex={-1} role="status" style={st.callout}>
                      {v.mBn}
                    </p>
                  ) : null}
                  <div style={st.boxStrong}>
                    <div style={st.row}>
                      <h4 style={st.h14}>Two people claim at once</h4>
                      <span style={st.pill}>What-if, changes nothing</span>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Claim rule
                        <select value={v.rc} onChange={v.setRc} id="rc1570" style={st.input}>
                          <option value="exclusive">One person only</option>
                          <option value="competition">Competition</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        Who is recorded first
                        <select value={v.rp} onChange={v.setRp} id="rp1570" style={st.input}>
                          <option value="cr">C. Moraes (demo)</option>
                          <option value="rc">R. Lindqvist</option>
                          <option value="cc">C. Moraes, twice</option>
                          <option value="jc">Someone not invited</option>
                        </select>
                      </label>
                    </div>
                    <ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                      {(v.rcr ?? []).map((x: Values, i0: number) => (
                        <li key={i0} className={css.num} style={{ fontSize: "13px", lineHeight: "1.5" }}>
                          <strong>{x?.a}</strong> {x?.b}
                        </li>
                      ))}
                    </ol>
                    <p style={st.small}>{v.rcT}</p>
                  </div>
                </section>
              ) : null}
              {v.imY ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Bring in a draft from this browser tab</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p id="im1570" tabIndex={-1} role="status" style={st.answer}>
                    {v.imT}
                  </p>
                  <p style={st.smallMuted}>{v.imP}</p>
                  <div role="group" aria-label="Record to preview" style={st.wrap8}>
                    {(v.ims ?? []).map((o: Values, i0: number) => (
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
                  {v.imR ? <p style={st.text}>{v.imR}</p> : null}
                  {v.imO ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>What happens to each entry of LOCAL-DRAFT-1</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("24%")}>
                                Entry
                              </th>
                              <th scope="col" style={st.columnHead("42%")}>
                                In your draft
                              </th>
                              <th scope="col" style={st.columnHead("34%")}>
                                Result
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.imr ?? []).map((r: Values, i0: number) => (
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
                          <div style={st.strong14}>What happens to each entry of LOCAL-DRAFT-1</div>
                          <ul style={st.plainList}>
                            {(v.imr ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>In your draft</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Result</dt>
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
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Eight things to choose or write</h4>
                        <label style={st.fieldLabel}>
                          Project
                          <select
                            value={v.iPr}
                            onChange={v.setPr}
                            id="pr1570"
                            aria-invalid={v.inv?.err?.pr}
                            aria-describedby="e-pr1570"
                            style={st.input}
                          >
                            <option value="">Choose a project</option>
                            <option value="PRJ-023">PRJ-023, Coastal Flood Study (demo)</option>
                            <option value="PRJ-032">PRJ-032, Coastal Flood Study, Phase 2 (demo)</option>
                            <option value="PRJ-014">PRJ-014, Atlas Runway Plan</option>
                          </select>
                        </label>
                        {v.err?.pr ? (
                          <p role="alert" id="e-pr1570" style={st.fieldError}>
                            {v.err?.pr}
                          </p>
                        ) : null}
                        {v.simT ? (
                          <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                            {v.simT}
                          </p>
                        ) : null}
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Sponsor
                            <select
                              value={v.iSp}
                              onChange={v.setSp}
                              id="sp1570"
                              aria-invalid={v.inv?.err?.sp}
                              aria-describedby="e-sp1570"
                              style={st.input}
                            >
                              <option value="">Choose</option>
                              <option value="Harbor-Lane-Labs">D. Lane (demo), Harbor Lane Labs (demo)</option>
                            </select>
                          </label>
                          <label style={st.fieldLabel}>
                            Invited contributor
                            <select
                              value={v.iCo}
                              onChange={v.setCo}
                              id="co1570"
                              aria-invalid={v.inv?.err?.co}
                              aria-describedby="e-co1570"
                              style={st.input}
                            >
                              <option value="">Choose</option>
                              <option value="C-Moraes">C. Moraes (demo)</option>
                              <option value="R-Lindqvist">R. Lindqvist</option>
                            </select>
                          </label>
                        </div>
                        {v.err?.sp ? (
                          <p role="alert" id="e-sp1570" style={st.fieldError}>
                            {v.err?.sp}
                          </p>
                        ) : null}
                        {v.err?.co ? (
                          <p role="alert" id="e-co1570" style={st.fieldError}>
                            {v.err?.co}
                          </p>
                        ) : null}
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Reviewer
                            <select
                              value={v.iRv}
                              onChange={v.setRv}
                              id="rv1570"
                              aria-invalid={v.inv?.err?.rv}
                              aria-describedby="e-rv1570"
                              style={st.input}
                            >
                              <option value="">Choose</option>
                              <option value="M-Haddad">M. Haddad</option>
                              <option value="K-Osei">K. Osei</option>
                              <option value="Harbor-Lane-Labs">D. Lane (demo)</option>
                            </select>
                          </label>
                          <label style={st.fieldLabel}>
                            Maintenance owner
                            <select
                              value={v.iMo}
                              onChange={v.setMo}
                              id="mo1570"
                              aria-invalid={v.inv?.err?.mo}
                              aria-describedby="e-mo1570"
                              style={st.input}
                            >
                              <option value="">Choose</option>
                              <option value="R-Lindqvist">R. Lindqvist</option>
                              <option value="A-Okafor">A. Okafor</option>
                            </select>
                          </label>
                        </div>
                        <p style={st.tinyMutedText}>
                          Only M. Haddad can be the reviewer here. K. Osei is the second reviewer and the sponsor cannot judge the work.
                        </p>
                        {v.err?.rv ? (
                          <p role="alert" id="e-rv1570" style={st.fieldError}>
                            {v.err?.rv}
                          </p>
                        ) : null}
                        {v.err?.mo ? (
                          <p role="alert" id="e-mo1570" style={st.fieldError}>
                            {v.err?.mo}
                          </p>
                        ) : null}
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Due date<span style={st.lightMuted}>{v.dw?.iDu}</span>
                            <input
                              type="date"
                              id="du1570"
                              value={v.iDu}
                              onChange={v.setDu}
                              aria-invalid={v.inv?.err?.du}
                              aria-describedby="e-du1570"
                              style={st.input}
                            />
                          </label>
                          <label style={st.fieldLabel}>
                            Claim rule
                            <select
                              value={v.iCl}
                              onChange={v.setCl}
                              id="cl1570"
                              aria-invalid={v.inv?.err?.cl}
                              aria-describedby="e-cl1570"
                              style={st.input}
                            >
                              <option value="">Choose</option>
                              <option value="exclusive">One person only</option>
                              <option value="competition">Competition</option>
                            </select>
                          </label>
                        </div>
                        {v.err?.du ? (
                          <p role="alert" id="e-du1570" style={st.fieldError}>
                            {v.err?.du}
                          </p>
                        ) : null}
                        {v.err?.cl ? (
                          <p role="alert" id="e-cl1570" style={st.fieldError}>
                            {v.err?.cl}
                          </p>
                        ) : null}
                        <label style={st.fieldStack}>
                          Withdrawal terms
                          <textarea
                            id="iw1570"
                            rows={2}
                            maxLength={2000}
                            value={v.iWd}
                            onChange={v.setIw}
                            aria-invalid={v.inv?.err?.iw}
                            aria-describedby="e-iw1570"
                            style={st.textarea}
                          />
                        </label>
                        {v.err?.iw ? (
                          <p role="alert" id="e-iw1570" style={st.fieldError}>
                            {v.err?.iw}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          {v.pvM ? (
                            <button type="button" onClick={v.pvGo} style={st.buttonPrimary}>
                              Preview the terms
                            </button>
                          ) : null}
                          {v.pvL ? (
                            <button type="button" onClick={v.pvGo} style={st.button}>
                              Preview the terms
                            </button>
                          ) : null}
                          <button type="button" onClick={v.imDm} style={st.button}>
                            Fill in the demo choices, except the project
                          </button>
                        </div>
                      </div>
                    </>
                  ) : null}
                  {v.pvY ? (
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>{v.pvH}</h4>
                      <dl style={st.factList}>
                        {(v.pvd ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {v.pvOld ? (
                        <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                          {v.pvOld}
                        </p>
                      ) : null}
                      {v.svY ? (
                        <div style={st.row}>
                          {v.isM ? (
                            <button type="button" onClick={v.isGo} style={st.buttonPrimary}>
                              Save as BNT-011 in {v.iPrT}
                            </button>
                          ) : null}
                          {v.isL ? (
                            <button type="button" onClick={v.isGo} style={st.button}>
                              Save as BNT-011 in {v.iPrT}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  {v.mIm ? (
                    <p id="mim1570" tabIndex={-1} role="status" style={st.callout}>
                      {v.mIm}
                    </p>
                  ) : null}
                  {v.empY ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.empX} style={st.button}>
                        Back to PRJ-023
                      </button>
                    </div>
                  ) : null}
                </section>
              ) : null}
            </div>
            <div style={st.stack16min}>
              {v.hoY ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Who maintains the work after a handover?</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p id="ho1570" tabIndex={-1} role="status" style={st.answer}>
                    {v.hoT}
                  </p>
                  <p style={st.smallMuted}>{v.hoP}</p>
                  {v.hoN ? (
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>Name a successor</h4>
                      <label style={st.fieldLabel}>
                        Successor
                        <select
                          value={v.ht}
                          onChange={v.setHt}
                          id="ht1570"
                          aria-invalid={v.inv?.err?.ht}
                          aria-describedby="e-ht1570"
                          style={st.input}
                        >
                          <option value="">Choose a person</option>
                          <option value="A-Okafor">A. Okafor</option>
                          <option value="R-Lindqvist">R. Lindqvist</option>
                          <option value="M-Haddad">M. Haddad</option>
                          <option value="K-Osei">K. Osei</option>
                          <option value="T-Weber">T. Weber</option>
                          <option value="C-Moraes">C. Moraes (demo)</option>
                        </select>
                      </label>
                      {v.err?.ht ? (
                        <p role="alert" id="e-ht1570" style={st.fieldError}>
                          {v.err?.ht}
                        </p>
                      ) : null}
                      <p style={st.tinyMutedText}>
                        A successor needs edit access to PRJ-023 and cannot be a reviewer or validator. In this demo that leaves A. Okafor
                        and R. Lindqvist.
                      </p>
                      <label style={st.fieldLabel}>
                        Reason
                        <input
                          type="text"
                          id="hr1570"
                          value={v.hr}
                          onChange={v.setHr}
                          aria-invalid={v.inv?.err?.hr}
                          aria-describedby="e-hr1570"
                          style={st.input}
                        />
                      </label>
                      {v.err?.hr ? (
                        <p role="alert" id="e-hr1570" style={st.fieldError}>
                          {v.err?.hr}
                        </p>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" onClick={v.hoGo} style={st.buttonPrimary}>
                          Name the successor
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {v.hoA ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.haGo} style={st.buttonPrimary}>
                        Accept the handover
                      </button>
                      <button type="button" onClick={v.hoDe} style={st.button}>
                        Decline
                      </button>
                    </div>
                  ) : null}
                  {v.hoW ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.hoWd} style={st.button}>
                        Withdraw the naming
                      </button>
                    </div>
                  ) : null}
                  {v.hoB?.t ? (
                    <>
                      <p style={st.small}>{v.hoB?.t}</p>
                      {v.hoB?.b ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.hoB?.go} style={st.button}>
                            {v.hoB?.b}
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                  {v.mHo ? (
                    <p id="mho1570" tabIndex={-1} role="status" style={st.callout}>
                      {v.mHo}
                    </p>
                  ) : null}
                  {v.hoHs ? (
                    <>
                      <h4 style={st.h14}>Handovers, oldest first</h4>
                      <ol style={st.plainListTight}>
                        {(v.hoL ?? []).map((x: Values, i0: number) => (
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
                    </>
                  ) : null}
                </section>
              ) : null}
              {v.seY ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Who can open what</h3>
                    <span style={st.pill}>Proposed, not in the product</span>
                  </div>
                  <p style={st.smallMuted}>By invitation only. Nothing is listed in public.</p>
                  <div style={st.row}>
                    <button type="button" onClick={v.seF} aria-expanded={v.seP} style={st.button}>
                      {v.seT}
                    </button>
                  </div>
                  {v.se1 ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>Access in this demo</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("36%")}>
                                Person
                              </th>
                              <th scope="col" style={st.columnHead("34%")}>
                                SPN-003
                              </th>
                              <th scope="col" style={st.columnHead("30%")}>
                                BNT-008
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.see ?? []).map((r: Values, i0: number) => (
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
                          <div style={st.strong14}>Access in this demo</div>
                          <ul style={st.plainList}>
                            {(v.see ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>SPN-003</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>BNT-008</dt>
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
                  {v.se2 ? (
                    <>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>Access in this demo</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("25%")}>
                                Person
                              </th>
                              <th scope="col" style={st.columnHead("29%")}>
                                SPN-003
                              </th>
                              <th scope="col" style={st.columnHead("24%")}>
                                BNT-008
                              </th>
                              <th scope="col" style={st.columnHead("22%")}>
                                BNT-011
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.see ?? []).map((r: Values, i0: number) => (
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
                          <div style={st.strong14}>Access in this demo</div>
                          <ul style={st.plainList}>
                            {(v.see ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>SPN-003</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.b}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>BNT-008</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      {r?.c}
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>BNT-011</dt>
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
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hi1570" style={st.buttonHeld}>
                      ⊘ Invite or tell a sponsor or contributor
                    </button>
                  </div>
                  <p id="hi1570" style={st.tinyMuted}>
                    Unavailable. Invitations and outside accounts do not exist yet, and nobody is notified. The views of D. Lane and C.
                    Moraes are simulated here.
                  </p>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="hs1570" style={st.buttonHeld}>
                      ⊘ Publish a bounty or share the terms
                    </button>
                  </div>
                  <p id="hs1570" style={st.tinyMuted}>
                    Unavailable. There is no public list, and nothing leaves this page.
                  </p>
                </section>
              ) : null}
              {v.tmY ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>All terms of BNT-008</h3>
                    <span style={st.pill}>Demo data</span>
                  </div>
                  <p style={st.smallMuted}>The full text of this bounty.</p>
                  <div style={st.row}>
                    <button type="button" onClick={v.tmF} aria-expanded={v.tmX} style={st.button}>
                      {v.tmT}
                    </button>
                  </div>
                  {v.tmO ? (
                    <dl style={st.factList}>
                      {(v.tmb ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  <p style={st.tinyMutedText}>{v.pol}</p>
                </section>
              ) : null}
            </div>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <div style={st.stack16min}>
              <section aria-label="Demo conditions" style={st.dashedPanel}>
                <h4 style={st.h14}>Demo conditions</h4>
                <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
                <label style={st.fieldLabel}>
                  Viewing as
                  <select value={v.who} onChange={v.setWho} id="who1570" style={st.input}>
                    <option value="A-Okafor">A. Okafor, treasurer, owner and project lead</option>
                    <option value="R-Lindqvist">R. Lindqvist, analyst, contributor</option>
                    <option value="M-Haddad">M. Haddad, reviewer</option>
                    <option value="K-Osei">K. Osei, second reviewer</option>
                    <option value="Harbor-Lane-Labs">D. Lane (demo), sponsor, simulated view</option>
                    <option value="C-Moraes">C. Moraes (demo), claimant, simulated view</option>
                    <option value="T-Weber">T. Weber, independent validator</option>
                    <option value="J-Park">J. Park, read-only</option>
                  </select>
                </label>
                <div style={st.row}>
                  {v.rlC ? (
                    <button type="button" onClick={v.rldGo} style={st.button}>
                      Reload (simulated)
                    </button>
                  ) : null}
                  {v.isA ? (
                    <label style={st.checkRow}>
                      <input type="checkbox" checked={!!v.noA} onChange={v.setNoA} style={st.checkbox} />
                      Lost edit access to PRJ-023
                    </label>
                  ) : null}
                </div>
                {v.mDm ? (
                  <p id="mdm1570" tabIndex={-1} role="status" style={st.callout}>
                    {v.mDm}
                  </p>
                ) : null}
                {v.lgN ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.rsN} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                ) : null}
              </section>
            </div>
            <div style={st.stack16min}>
              {v.srY ? (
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
                          <strong>Terms, revisions and the check before saving</strong>
                          <br />
                          type, sponsorId, invitedContributorIds, purpose, deliverables, rights, amount, evaluationRules, milestones,
                          reviewerId, maintenanceOwnerId, withdrawalTerms, disputeTerms, claimRule, revision
                          <br />
                          <span style={st.muted}>
                            Demo data. Proposed in open pull request #1896, revision 6bab03412, checked on 24 Dec 2026. Not on main, no
                            screen, no storage.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Claim, submission, decision, dispute, handover</strong>
                          <br />
                          claim, release, submit, decide, dispute, hand_over
                          <br />
                          <span style={st.muted}>Same pull request. Calculated on this page.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Requested, documented commitment, received</strong>
                          <br />
                          requested, commitment, receipt, currency, minor, evidence
                          <br />
                          <span style={st.muted}>Same pull request. DOC-0102 is demo data. There is no bank record.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>The draft in this browser tab</strong>
                          <br />
                          LOCAL-DRAFT-n: instrument, amount, deliverable, evidence, rights, dispute
                          <br />
                          <span style={st.muted}>
                            The brief editor on main keeps a draft only in the tab’s memory and always writes PRJ-014 into it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            Three-way comparison of drafts, agreement by both parties, the second reviewer, the kept conflict, the ownership
                            check against the revision agreed at the time, work built from a challenged file, a milestone reopened after an
                            upheld rights challenge, the successor’s acceptance, similar project names, who sees what
                          </strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Proposed on this page only. In the pull request the same reviewer decides a dispute about their own decision, a
                            conflict leaves no record, ownership is not compared, and one list of work per agreement would block milestone 2
                            once milestone 1 is accepted.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Storage</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Open pull request #1986, revision 99eea88a7, checked on 24 Dec 2026, stores grant applications only. No
                            sponsorship, bounty or claim is stored.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Funding gap CALC-0118</strong>
                          <br />
                          needed, neededBefore
                          <br />
                          <span style={st.muted}>The dated funding gap of PRJ-023. Demo data, not changed here.</span>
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
              {v.lgY ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? (
                    <p style={st.smallMuted}>
                      Nothing yet. Records made on this page are listed here. Private steps, such as a discarded draft, are listed only for
                      the person who took them.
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
          </div>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Revision 5 is saved. Both parties must agree it</h3>
          </div>
          <p style={st.lead}>
            A. Okafor chose one text for milestone 3 and saved revision 5 (simulated). Revision 3 is still the last one agreed by both
            parties. M. Haddad still has to review version 2 of milestone 2 of SPN-003.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open revision 5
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
            <h3 style={st.h18}>PRJ-032 has no sponsorship or bounty yet</h3>
          </div>
          <p style={st.lead}>
            Coastal Flood Study, Phase 2 (demo) has nothing recorded, which is not the same as zero. A draft from this browser tab can be
            previewed. No project is chosen for you.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              Preview the draft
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
            <h3 style={st.h18}>Loading the agreements</h3>
          </div>
          <p style={st.lead}>Terms, submitted work and amounts are being read. No amount is shown until all of them are here.</p>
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
            <h3 style={st.h18}>Nothing is shared with you here</h3>
          </div>
          <p style={st.lead}>If you expected something, ask the person who invited you.</p>
          {v.denB ? (
            <div>
              <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
                See it as J. Park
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
            <h3 style={st.h18}>Revision 4 is newer than the one you opened</h3>
          </div>
          <p style={st.lead}>
            R. Lindqvist saved revision 4 on 15 Dec 2026, 10:42 UTC, after A. Okafor opened revision 3. The draft is kept. One term changed
            on both sides and needs a choice.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Compare and choose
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
            <h3 style={st.h18}>Two projects have similar names</h3>
          </div>
          <p style={st.lead}>
            PRJ-023, Coastal Flood Study (demo), and PRJ-032, Coastal Flood Study, Phase 2 (demo). The preview of the draft stopped, because
            no project was chosen. The other choices are kept.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Choose the project
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1570() {
  return <IssueScreen issue={1570} screen={Screen} context={Context} view={View} />;
}
