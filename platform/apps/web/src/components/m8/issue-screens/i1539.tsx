"use client";
// #1539 Read-only connector setup and reconciliation
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1539.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · PRJ-026</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>{v.crumb}</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <p style={st.intro}>{v.h1P}</p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label="Read from the source" value={v.k1} note={v.k1s} />
          <Kpi label="In the file" value={v.k2} note={v.k2s} />
          <Kpi label="Rows that match" value={v.k3} note={v.k3s} />
          <Kpi label="Reliable up to" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.shut ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing to show</h3>
              </div>
              <p id="dn1539" tabIndex={-1} role="status" style={st.answer}>
                There is nothing here for you to see.
              </p>
              <p style={st.text}>To continue the demo, choose another person under Demo conditions.</p>
            </section>
          ) : null}
          {v.emp ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>No connection yet</h3>
                <span style={st.pill}>Empty example</span>
              </div>
              <p id="em1539" tabIndex={-1} role="status" style={st.answer}>
                No source is connected, so nothing is read or compared.
              </p>
              <p style={st.text}>
                No data is not the same as an amount of 0.00. You can preview the fields and scope first. Bringing in a file instead is
                proposed in #1536 and does not work yet.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.emGo} style={st.buttonPrimary}>
                  Preview the fields and scope
                </button>
              </div>
            </section>
          ) : null}
          {v.pv ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Preview before connecting</h3>
                <span style={st.pill}>Preview example</span>
              </div>
              <p id="pv1539" tabIndex={-1} role="status" style={st.answer}>
                Fields and scope only. Nothing is connected or read.
              </p>
              <p style={st.text}>The demo also holds a connection, CON-003, that has already read two pages.</p>
              <div style={st.row}>
                <button type="button" onClick={v.pvGo} style={st.buttonPrimary}>
                  Open the demo connection CON-003
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Can {v.snap} be used?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="hd1539" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <div
                  role="group"
                  aria-label="Pages of this reading"
                  style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px" }}
                >
                  {(v.pgs ?? []).map((x: Values, i0: number) => (
                    <div
                      key={i0}
                      style={{
                        border: "1px solid var(--ln)",
                        borderTop: `3px solid ${x?.c}`,
                        borderRadius: "8px",
                        padding: "8px 10px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "2px",
                        background: "var(--bg)",
                        minWidth: "0",
                      }}
                    >
                      <span style={{ fontSize: "13px", fontWeight: "600" }}>{x?.a}</span>
                      <span style={{ fontSize: "12px", lineHeight: "1.45", color: "var(--mu)" }}>{x?.b}</span>
                    </div>
                  ))}
                </div>
                <div role="group" aria-label="Rows to show" style={st.wrap8}>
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
                {v.rowN ? <p style={st.small}>{v.rowN}</p> : null}
                {v.rowY ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.tbC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("14%")}>
                              Invoice
                            </th>
                            <th scope="col" style={st.columnHead("17%", "right")}>
                              Connection
                            </th>
                            <th scope="col" style={st.columnHead("17%", "right")}>
                              File
                            </th>
                            <th scope="col" style={st.columnHead("17%", "right")}>
                              Difference
                            </th>
                            <th scope="col" style={st.columnHead("35%")}>
                              What differs
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.rows ?? []).map((r: Values, i0: number) => (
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
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.e}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>{v.tbC}</div>
                        <ul style={st.plainList}>
                          {(v.rows ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Connection</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>File</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Difference</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>What differs</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.e}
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
                <p style={st.small}>{v.eqT}</p>
                <div style={st.columns}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <h4 style={st.h14}>What has to happen</h4>
                    <ol style={st.plainListTight}>
                      {(v.stps ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            borderLeft: `3px solid ${x?.c}`,
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <strong>{x?.t}</strong> <span style={{ color: x?.c, fontWeight: "600" }}>{x?.s}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    {v.acO ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Acceptance by a second person</h4>
                        <p style={st.small}>{v.acP}</p>
                        {v.aM?.no ? (
                          <>
                            <p style={st.small}>{v.aM?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.aM?.sw} style={st.button}>
                                {v.aM?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.aM?.yes ? (
                          <>
                            <label style={st.fieldStack}>
                              Reason, kept with the acceptance
                              <textarea
                                id="rm1539"
                                rows={2}
                                maxLength={2000}
                                value={v.rm}
                                onChange={v.setRm}
                                aria-invalid={v.inv?.err?.rm}
                                aria-describedby="e-rm1539"
                                style={st.textarea}
                              />
                            </label>
                            {v.err?.rm ? (
                              <p role="alert" id="e-rm1539" style={st.fieldError}>
                                {v.err?.rm}
                              </p>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.acGo} style={st.buttonPrimary}>
                                {v.acB}
                              </button>
                            </div>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                    {v.mA ? (
                      <p id="ma1539" tabIndex={-1} role="status" style={st.callout}>
                        {v.mA}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.tIV?.p} onClick={v.tIV?.f} style={st.choice}>
                        {v.tIV?.t}
                      </button>
                    </div>
                    {v.tIV?.o ? (
                      <>
                        <label style={st.fieldLabel}>
                          Invoice
                          <select value={v.iv} onChange={v.setIv} id="iv1539" style={st.input}>
                            <option value="INV-1201">INV-1201</option>
                            <option value="INV-1202">INV-1202</option>
                            <option value="INV-1203">INV-1203</option>
                            <option value="INV-1204">INV-1204</option>
                            <option value="INV-1205">INV-1205</option>
                            <option value="INV-1206">INV-1206</option>
                            <option value="INV-1207">INV-1207</option>
                            <option value="INV-1208">INV-1208</option>
                            <option value="INV-1209">INV-1209</option>
                            <option value="INV-1210">INV-1210</option>
                            <option value="INV-1211">INV-1211</option>
                            <option value="INV-1212">INV-1212</option>
                            <option value="INV-1213">INV-1213</option>
                          </select>
                        </label>
                        <p
                          id="in1539"
                          tabIndex={-1}
                          role="status"
                          style={{
                            margin: "0",
                            fontSize: "13px",
                            lineHeight: "1.5",
                            color: "var(--tx)",
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.ivT}
                        </p>
                        {v.ivY ? (
                          <>
                            {v.wide ? (
                              <table className={css.table} style={st.table}>
                                <caption style={st.caption}>{v.ivC}</caption>
                                <thead>
                                  <tr>
                                    <th scope="col" style={st.columnHead("34%")}>
                                      Field
                                    </th>
                                    <th scope="col" style={st.columnHead("33%")}>
                                      Connection
                                    </th>
                                    <th scope="col" style={st.columnHead("33%")}>
                                      File
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(v.ivs ?? []).map((r: Values, i0: number) => (
                                    <tr key={i0}>
                                      <th scope="row" style={st.cellHead}>
                                        {r?.a}
                                      </th>
                                      <td className={css.num} style={st.cell}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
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
                                <div style={st.strong14}>{v.ivC}</div>
                                <ul style={st.plainList}>
                                  {(v.ivs ?? []).map((r: Values, i0: number) => (
                                    <li key={i0} style={st.item}>
                                      <div style={st.strong}>{r?.a}</div>
                                      <dl style={st.factList}>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>Connection</dt>
                                          <dd className={css.num} style={st.factValue}>
                                            <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                          </dd>
                                        </div>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>File</dt>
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
                      </>
                    ) : null}
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What stopped the reading, and who lets it go on?</h3>
                  <span style={st.pill}>Rules proposed, steps simulated here</span>
                </div>
                <p id="bd1539" tabIndex={-1} role="status" style={st.answer}>
                  {v.bdT}
                </p>
                <div style={st.columns}>
                  <div style={st.stack8min}>
                    <h4 id="lg1539" tabIndex={-1} style={st.h14}>
                      What happened, in order (UTC)
                    </h4>
                    <ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "5px" }}>
                      {(v.tl ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            borderLeft: `3px solid ${x?.c}`,
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <span className={css.num} style={st.muted}>
                            {x?.d}
                          </span>{" "}
                          {x?.t}
                        </li>
                      ))}
                    </ol>
                    <p style={st.small}>{v.gpT}</p>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>{v.mpH}</h4>
                      <p style={st.small}>
                        The field invoice_date is gone. Two date fields are new, and only one of them can be the invoice date.
                      </p>
                      <dl style={st.factList}>
                        {(v.mpD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {v.mpA ? (
                        <>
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
                          {v.aP?.yes ? (
                            <>
                              <label style={st.fieldLabel}>
                                Reason, kept with the decision
                                <input
                                  type="text"
                                  id="ra1539"
                                  value={v.ra}
                                  onChange={v.setRa}
                                  aria-invalid={v.inv?.err?.ra}
                                  aria-describedby="e-ra1539"
                                  style={st.input}
                                />
                              </label>
                              {v.err?.ra ? (
                                <p role="alert" id="e-ra1539" style={st.fieldError}>
                                  {v.err?.ra}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v.apGo} style={st.buttonPrimary}>
                                  Approve this mapping (simulated)
                                </button>
                                <button type="button" onClick={v.rtGo} style={st.button}>
                                  Return it (simulated)
                                </button>
                              </div>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {v.mpR ? (
                        <>
                          {v.aR?.no ? (
                            <>
                              <p style={st.small}>{v.aR?.t}</p>
                              <div style={st.row}>
                                <button type="button" onClick={v.aR?.sw} style={st.button}>
                                  {v.aR?.b}
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v.aR?.yes ? (
                            <>
                              <div style={st.row}>
                                <button type="button" onClick={v.rsGo} style={st.buttonPrimary}>
                                  {v.rsB}
                                </button>
                              </div>
                              <label style={st.fieldLabel}>
                                Reason, needed only to withdraw the approval
                                <input
                                  type="text"
                                  id="rw1539"
                                  value={v.ra}
                                  onChange={v.setRw}
                                  aria-invalid={v.inv?.err?.rw}
                                  aria-describedby="e-rw1539"
                                  style={st.input}
                                />
                              </label>
                              {v.err?.rw ? (
                                <p role="alert" id="e-rw1539" style={st.fieldError}>
                                  {v.err?.rw}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v.wdGo} style={st.button}>
                                  Withdraw the approval (simulated)
                                </button>
                              </div>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {v.mpN ? (
                        <>
                          {v.aN?.no ? (
                            <>
                              <p style={st.small}>{v.aN?.t}</p>
                              <div style={st.row}>
                                <button type="button" onClick={v.aN?.sw} style={st.button}>
                                  {v.aN?.b}
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v.aN?.yes ? <></> : null}
                        </>
                      ) : null}
                      {v.mpF ? (
                        <>
                          <div
                            role="group"
                            id="fg1539"
                            tabIndex={-1}
                            aria-describedby="e-fd1539"
                            aria-label="Field to use as the invoice date"
                            style={st.wrap8}
                          >
                            {(v.fds ?? []).map((o: Values, i0: number) => (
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
                          {v.err?.fd ? (
                            <p role="alert" id="e-fd1539" style={st.fieldError}>
                              {v.err?.fd}
                            </p>
                          ) : null}
                          <div style={st.row}>
                            <button type="button" onClick={v.prGo} style={st.button}>
                              {v.prB}
                            </button>
                          </div>
                        </>
                      ) : null}
                      {v.mB ? (
                        <p id="mb1539" tabIndex={-1} role="status" style={st.callout}>
                          {v.mB}
                        </p>
                      ) : null}
                    </div>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.tPR?.p} onClick={v.tPR?.f} style={st.choice}>
                        {v.tPR?.t}
                      </button>
                    </div>
                    {v.tPR?.o ? (
                      <>
                        <label style={st.fieldLabel}>
                          What if a page arrives like this?
                          <select value={v.pr} onChange={v.setPr} id="pr1539" style={st.input}>
                            <option value="again">Page 1 again, same content</option>
                            <option value="other">Page 1 again, other content</option>
                            <option value="early">Page 3 before page 2</option>
                            <option value="layout">A new layout without an approved mapping</option>
                            <option value="conn">A page of another connection</option>
                            <option value="big">A page with 501 rows</option>
                            <option value="neg">A row with a negative amount</option>
                            <option value="day">A row dated 30 Feb 2026</option>
                            <option value="same">The same correction number with another amount</option>
                            <option value="last">One more page after the last one</option>
                            <option value="off">A page after disconnecting</option>
                          </select>
                        </label>
                        <p
                          id="po1539"
                          tabIndex={-1}
                          role="status"
                          style={{
                            margin: "0",
                            fontSize: "13px",
                            lineHeight: "1.5",
                            color: "var(--tx)",
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.prT}
                        </p>
                      </>
                    ) : null}
                  </div>
                </div>
              </section>
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Are equal totals enough?</h3>
                    <span style={st.pill}>Test only</span>
                  </div>
                  <p id="eq1539" tabIndex={-1} role="status" style={st.answer}>
                    {v.teT}
                  </p>
                  <div role="group" aria-label="Test the comparison" style={st.wrap8}>
                    {(v.tes ?? []).map((o: Values, i0: number) => (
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
                    {(v.teD ?? []).map((d: Values, i0: number) => (
                      <div key={i0} style={st.factRow}>
                        <dt style={st.factLabel}>{d?.k}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {d?.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {v.teL ? <p style={st.small}>{v.teL}</p> : null}
                  <p style={st.tinyMutedText}>
                    Test only, with all four pages read and the right mapping, unless the button says otherwise. It changes nothing above.
                    One cent is enough to refuse.
                  </p>
                </section>
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What if the source corrects an invoice later?</h3>
                      <span style={st.pill}>Rehearsal</span>
                    </div>
                    <p id="co1539" tabIndex={-1} role="status" style={st.answer}>
                      {v.coT}
                    </p>
                    <p style={st.small}>{v.coP}</p>
                    {v.crY ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Corrections in this reading, in USD</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("22%")}>
                                  Invoice
                                </th>
                                <th scope="col" style={st.columnHead("24%", "right")}>
                                  First
                                </th>
                                <th scope="col" style={st.columnHead("32%")}>
                                  Now
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  Effect
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.crs ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.a}
                                  </th>
                                  <td className={css.num} style={st.cellRight}>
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
                            <div style={st.strong14}>Corrections in this reading, in USD</div>
                            <ul style={st.plainList}>
                              {(v.crs ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>First</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Now</dt>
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
                    {v.coA ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.coGo} style={st.button}>
                          Rehearse: INV-1209 is corrected at 12:40
                        </button>
                      </div>
                    ) : null}
                    {v.coB ? (
                      <>
                        {v.aG?.no ? (
                          <>
                            <p style={st.small}>{v.aG?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.aG?.sw} style={st.button}>
                                {v.aG?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.aG?.yes ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.rgGo} style={st.buttonPrimary}>
                              Read again from page 1 (simulated)
                            </button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {v.coC ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.flGo} style={st.button}>
                          Rehearse: the institution writes FILE-0046 at 13:00
                        </button>
                      </div>
                    ) : null}
                    {v.mE ? (
                      <p id="me1539" tabIndex={-1} role="status" style={st.callout}>
                        {v.mE}
                      </p>
                    ) : null}
                    {v.kpY ? (
                      <>
                        <h4 style={st.h14}>Accepted snapshots, kept and readable</h4>
                        <ul style={st.plainListTight}>
                          {(v.kps ?? []).map((r: Values, i0: number) => (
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
                                  <p style={st.tinyMutedText}>{r?.l}</p>
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                        <div style={st.row}>
                          <button type="button" aria-pressed={v.tCP?.p} onClick={v.tCP?.f} style={st.choice}>
                            {v.tCP?.t}
                          </button>
                        </div>
                        {v.tCP?.o ? (
                          <>
                            <div role="group" aria-label="Stored copy to read back" style={st.wrap8}>
                              {(v.cps ?? []).map((o: Values, i0: number) => (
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
                            <p
                              id="cy1539"
                              tabIndex={-1}
                              role="status"
                              style={{
                                margin: "0",
                                fontSize: "13px",
                                lineHeight: "1.5",
                                color: "var(--tx)",
                                fontWeight: "400",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {v.cpT}
                            </p>
                          </>
                        ) : null}
                      </>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Which runs depend on it?</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p id="rn1539" tabIndex={-1} role="status" style={st.answer}>
                      {v.rnT}
                    </p>
                    <ul style={st.plainListTight}>
                      {(v.runs ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            borderLeft: `3px solid ${x?.c}`,
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <strong>{x?.a}</strong> <span style={{ color: x?.col, fontWeight: "600" }}>{x?.s}</span>
                          <br />
                          {x?.d}
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
              </div>
            </>
          ) : null}
          {v.dY ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What may CON-003 read, and what does each field mean?</h3>
                <span style={st.pill}>Demo data, rules proposed</span>
              </div>
              <p id="fs1539" tabIndex={-1} role="status" style={st.answer}>
                It may only read December invoices of Northwind Field Services Ltd (demo). It cannot write to the source.
              </p>
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>The seven source fields</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("24%")}>
                        At the source
                      </th>
                      <th scope="col" style={st.columnHead("26%")}>
                        In GeFi
                      </th>
                      <th scope="col" style={st.columnHead("50%")}>
                        Unit and rule
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.fldR ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>The seven source fields</div>
                  <ul style={st.plainList}>
                    {(v.fldR ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>In GeFi</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Unit and rule</dt>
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
              <p style={st.small}>
                Not read: customer names and the due date. The due date is not in the proposed field list. A cash forecast would need it.
                Credit notes are not covered, because negative amounts are refused.
              </p>
              <p style={st.small}>{v.trm}</p>
              <div style={st.row}>
                <button type="button" aria-pressed={v.tWY?.p} onClick={v.tWY?.f} style={st.choice}>
                  {v.tWY?.t}
                </button>
                <button type="button" aria-pressed={v.tLM?.p} onClick={v.tLM?.f} style={st.choice}>
                  {v.tLM?.t}
                </button>
                <button type="button" aria-pressed={v.tAM?.p} onClick={v.tAM?.f} style={st.choice}>
                  {v.tAM?.t}
                </button>
              </div>
              {v.tWY?.o ? (
                <dl style={st.factList}>
                  {(v.wyD ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {v.tLM?.o ? (
                <>
                  <label style={st.fieldLabel}>
                    What if SVC-026 asks for this?
                    <select value={v.lm} onChange={v.setLm} id="lm1539" style={st.input}>
                      <option value="ok">Rows of DS-082, sandbox</option>
                      <option value="prod">The same rows, but in production</option>
                      <option value="org">The same rows, for another organisation</option>
                      <option value="ds">Rows of DS-031</option>
                      <option value="write">To write to the source</option>
                      <option value="rev">Rows of DS-082 after its right is withdrawn</option>
                      <option value="sec">Rows of DS-082 on 31 Mar 2027, 23:59:58 UTC</option>
                      <option value="end">Rows of DS-082 on 31 Mar 2027, 23:59:59 UTC</option>
                      <option value="use">Rows of DS-082 for a report to a bank</option>
                    </select>
                  </label>
                  <p id="lo1539" tabIndex={-1} role="status" style={st.textStrong}>
                    {v.lmT}
                  </p>
                  <p style={st.tinyMutedText}>
                    SVC-026 is the institution’s own system that would read results from GeFi. It is not what GeFi uses to read the source.
                    The right to read is checked again for each request.
                  </p>
                </>
              ) : null}
              {v.tAM?.o ? (
                <>
                  <label style={st.fieldLabel}>
                    Amount as the source writes it
                    <input type="text" inputMode="decimal" id="am1539" value={v.am} onChange={v.setAm} style={st.input} />
                  </label>
                  <p
                    id="ao1539"
                    tabIndex={-1}
                    role="status"
                    style={{
                      margin: "0",
                      fontSize: "13px",
                      lineHeight: "1.5",
                      color: "var(--tx)",
                      fontWeight: "400",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {v.amT}
                  </p>
                </>
              ) : null}
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What would disconnecting keep and stop?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="dc1539" tabIndex={-1} role="status" style={st.answer}>
                  {v.dcT}
                </p>
                <div style={st.columns}>
                  <div style={st.stack6min}>
                    <h4 style={st.h14}>{v.keH}</h4>
                    <ul style={st.plainListTight}>
                      {(v.kes ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            borderLeft: `3px solid ${x?.c}`,
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div style={st.stack6min}>
                    <h4 style={st.h14}>{v.spH}</h4>
                    <ul style={st.plainListTight}>
                      {(v.sps ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.5",
                            borderLeft: `3px solid ${x?.c}`,
                            paddingLeft: "10px",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {x?.t}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                {v.dcY ? (
                  <>
                    {v.aD?.no ? (
                      <>
                        <p style={st.small}>{v.aD?.t}</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.aD?.sw} style={st.button}>
                            {v.aD?.b}
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.aD?.yes ? (
                      <>
                        {v.dcN ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.dcOp} style={st.button}>
                              Disconnect CON-003 (simulated)
                            </button>
                          </div>
                        ) : null}
                        {v.dcC ? (
                          <div style={st.boxStrong}>
                            <p id="dq1539" tabIndex={-1} role="status" style={st.textStrong}>
                              Disconnect CON-003? It cannot be undone. A new connection would read from page 1.
                            </p>
                            <label style={st.fieldLabel}>
                              Reason, kept with the decision
                              <input
                                type="text"
                                id="rd1539"
                                value={v.rd}
                                onChange={v.setRd}
                                aria-invalid={v.inv?.err?.rd}
                                aria-describedby="e-rd1539"
                                style={st.input}
                              />
                            </label>
                            {v.err?.rd ? (
                              <p role="alert" id="e-rd1539" style={st.fieldError}>
                                {v.err?.rd}
                              </p>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.dcGo} style={st.buttonPrimary}>
                                Yes, disconnect (simulated)
                              </button>
                              <button type="button" onClick={v.dcCl} style={st.button}>
                                Keep it connected
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </>
                ) : null}
                {v.mD ? (
                  <p id="md1539" tabIndex={-1} role="status" style={st.callout}>
                    {v.mD}
                  </p>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What would other systems get, and what is unavailable?</h3>
                  <span style={st.pill}>Proposed, unavailable</span>
                </div>
                <p id="ct1539" tabIndex={-1} role="status" style={st.answer}>
                  Nothing yet. This is a first draft of a contract and a notification. Neither is published or working.
                </p>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.tCT?.p} onClick={v.tCT?.f} style={st.choice}>
                    {v.tCT?.t}
                  </button>
                  <button type="button" aria-pressed={v.tNT?.p} onClick={v.tNT?.f} style={st.choice}>
                    {v.tNT?.t}
                  </button>
                </div>
                {v.tCT?.o ? (
                  <div style={st.columns}>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>Draft contract, version 1</h4>
                      <dl style={st.factList}>
                        {(v.ctD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>A practice reader follows one request to its result</h4>
                      <div role="group" aria-label="Right of the practice reader" style={st.wrap8}>
                        {(v.cls ?? []).map((o: Values, i0: number) => (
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
                      <p style={st.small}>{v.use}</p>
                      <ol style={st.plainListTight}>
                        {(v.clS ?? []).map((x: Values, i0: number) => (
                          <li
                            key={i0}
                            style={{
                              fontSize: "13px",
                              lineHeight: "1.5",
                              borderLeft: `3px solid ${x?.c}`,
                              paddingLeft: "10px",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {x?.t}
                          </li>
                        ))}
                      </ol>
                      <p
                        id="cr1539"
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
                        {v.clT}
                      </p>
                    </div>
                  </div>
                ) : null}
                {v.tNT?.o ? (
                  <div style={st.columns}>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>Notification NTF-0061, design only</h4>
                      <dl style={st.factList}>
                        {(v.ntD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    <div style={st.stack12min}>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>What the receiver would do</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("56%")}>
                                What arrives
                              </th>
                              <th scope="col" style={st.columnHead("44%")}>
                                Result
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.nts ?? []).map((r: Values, i0: number) => (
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
                          <div style={st.strong14}>What the receiver would do</div>
                          <ul style={st.plainList}>
                            {(v.nts ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>{r?.a}</div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Result</dt>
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
                    </div>
                  </div>
                ) : null}
                <div style={st.columns}>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h11539" style={st.buttonHeld}>
                        ⊘ Connect a real accounting system
                      </button>
                    </div>
                    <p id="h11539" style={st.tinyMuted}>
                      No design partner has chosen a connection, and a security review comes first (#1251, #1287).
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h21539" style={st.buttonHeld}>
                        ⊘ Store a credential
                      </button>
                    </div>
                    <p id="h21539" style={st.tinyMuted}>
                      No credential exists. Stored value: never shown. Proposed place: a secret for the sandbox only.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h31539" style={st.buttonHeld}>
                        ⊘ Publish the contract
                      </button>
                    </div>
                    <p id="h31539" style={st.tinyMuted}>
                      No draft exists outside this screen, and nothing is generated from approved field lists yet.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h41539" style={st.buttonHeld}>
                        ⊘ Notify another system
                      </button>
                    </div>
                    <p id="h41539" style={st.tinyMuted}>
                      No recipient is set up. Only the acceptance of a snapshot, or the end of its use, could ever be named.
                    </p>
                  </div>
                </div>
                <p style={st.tinyMutedText}>
                  Also unavailable: loading a real customer file, and exporting rows to outsiders. The file route is proposed in #1536.
                </p>
              </section>
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1539" style={st.input}>
                  <option value="ao">A. Okafor, treasurer and owner</option>
                  <option value="rl">R. Lindqvist, analyst</option>
                  <option value="mh">M. Haddad, reviewer</option>
                  <option value="jp">J. Park, read-only</option>
                </select>
              </label>
            </section>
            <div style={st.stack16min}>
              {v.noS ? (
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
                          <strong>Invoices, amounts, pages, times, FILE-0045, FILE-0046, SVC-026, JOB-0201, NTF-0061</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Demo data made for this page. GeFi stores no reading, connection or file comparison.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            Page order, repeated page, missing page, new layout, corrections, row by row comparison, stored copy,
                            notification receipt and tries
                          </strong>
                          <br />
                          connection, schema, sequence, batch_id, final, records; entry_id, type, date, party, invoice, currency, minor,
                          reverses
                          <br />
                          <span style={st.muted}>
                            Proposed: open pull request #1882, revision 56127549f, a draft, checked on 24 Dec 2026. Offline reference code
                            without a route, storage or screen. A disconnected connection is never usable there. Its file total counts a
                            repeated row once. This page shows the file as it is.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>One permission decision for each source, asked again before each use</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Proposed: open pull request #1850, revision e09a95e84, checked on 24 Dec 2026. Not wired to anything. According
                            to its text, the owner answered rows 1 and 2 of #1257 (data classes, first sources and licence routing) on 23
                            Dec 2026.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            Field mapping with approval, reliable-up-to dates, second-person acceptance, transfer limits, draft contract,
                            practice reader, waiting times
                          </strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed on this page only.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Register a dataset, connection list</strong>
                          <br />
                          /data#reg, /data/connections
                          <br />
                          <span style={st.muted}>On main as static examples, checked on 24 Dec 2026. CON-003 is not in that list.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Selecting a snapshot for a run</strong>
                          <br />
                          /workspace/datasets
                          <br />
                          <span style={st.muted}>
                            On main it accepts only snapshots with exactly one record. It would refuse these 12 rows, so accepting them
                            works in this demo only.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Content label</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Worked out on this page to show that content changed. It is not a security seal and not a signature.
                          </span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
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
            <h3 style={st.h18}>The reading is finished and waits for M. Haddad</h3>
          </div>
          <p style={st.lead}>
            A. Okafor approved the mapping and resumed (simulated). All 4 pages are read, and all 12 rows match FILE-0045: USD 15,990.00 on
            both sides. RUN-2350 stays blocked. M. Haddad has to accept the rows as SNAP-0082-v1, and the permitted uses of DS-082 have to
            be recorded. This is an example. The button starts the demo again and opens this point.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Review the rows as M. Haddad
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
            <h3 style={st.h18}>No connection yet</h3>
          </div>
          <p style={st.lead}>
            PRJ-026 has no receivables connection, so nothing is read or compared. Fields and scope can be previewed first. Bringing in a
            file instead is proposed in #1536 and does not work yet. This is an example. The button starts the demo again and opens this
            point.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page without a connection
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
            <h3 style={st.h18}>Reading page 3 of 4</h3>
          </div>
          <p style={st.lead}>
            This is an example. While a page is being read, no total is shown. A paused reading shows its part total, marked as incomplete.
            Pages that are already read are kept.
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
          <p style={st.lead}>
            There is nothing here for you to see. This is an example. The button starts the demo again and opens this view.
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
            <h3 style={st.h18}>An invoice was corrected after the acceptance</h3>
          </div>
          <p style={st.lead}>
            Simulated: on 15 Dec 2026, 12:40 UTC, the source corrected INV-1209 from USD 1,760.40 to USD 1,706.40. SNAP-0082-v1 stays
            readable, but new use stops. A. Okafor reads the source again from page 1. This is an example. The button starts the demo again
            and opens this point.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Open the correction as A. Okafor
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
            <h3 style={st.h18}>The connection dropped, and page 2 came twice</h3>
          </div>
          <p style={st.lead}>
            On 12 Dec 2026 the connection dropped after page 2. When it came back, page 2 arrived again with the same content and was
            counted once. The reading later paused at page 3, because the source changed its layout. This is an example. The button starts
            the demo again and opens this point.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open the history of that night
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1539() {
  return <IssueScreen issue={1539} screen={Screen} context={Context} view={View} />;
}
