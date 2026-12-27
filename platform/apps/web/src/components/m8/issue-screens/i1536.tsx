"use client";
// #1536 Quarantine an upload and reconcile ledger exceptions
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1536.mjs";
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
          <Kpi label="Can it be used?" value={v.k1} note={v.k1s} />
          <Kpi label="Difference in the file" value={v.k2} note={v.k2s} />
          <Kpi label="Closing cash" value={v.k3} note={v.k3s} />
          <Kpi label="Open points" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.shut ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing to show</h3>
                <span style={st.pill}>Access rule: proposed</span>
              </div>
              <p id="dn1536" tabIndex={-1} role="status" style={st.answer}>
                There is nothing here for you to see.
              </p>
              <p style={st.text}>To continue the review of this design, choose another person under Demo conditions.</p>
            </section>
          ) : null}
          {v.emp ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing is waiting in PRJ-026</h3>
                <span style={st.pill}>Empty example</span>
              </div>
              <p id="em1536" tabIndex={-1} role="status" style={st.answer}>
                No file is kept apart, and no dataset is accepted.
              </p>
              <p style={st.text}>
                GeFi does not offer upload yet, so nothing can be started here. A waiting file would show its state, its totals and the next
                person here.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.emGo} style={st.button}>
                  Go back to UPL-0118
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Can this upload become a usable dataset, and what still blocks it?</h3>
                  <span style={st.pill}>Demo data, worked out here</span>
                </div>
                <p id="hd1536" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <ol
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                    gap: "8px",
                  }}
                >
                  {(v.path ?? []).map((x: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{ borderTop: `4px solid ${x?.c}`, paddingTop: "8px", fontSize: "13px", lineHeight: "1.45", minWidth: "0" }}
                    >
                      <strong>{x?.n}</strong>
                      <br />
                      <span style={st.muted}>{x?.t}</span>
                    </li>
                  ))}
                </ol>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div
                    style={{
                      border: "2px dashed var(--wa)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      minWidth: "0",
                    }}
                  >
                    <div style={st.row}>
                      <h4 style={st.h14}>Waiting, kept apart</h4>
                      <span style={st.pill}>{v.wtS}</span>
                    </div>
                    <span
                      className={css.num}
                      style={{ fontSize: "15px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                    >
                      {v.wtT}
                    </span>
                    <dl style={st.factList}>
                      {(v.wtD ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <div
                    style={{
                      border: "2px solid var(--control-border)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      minWidth: "0",
                    }}
                  >
                    <div style={st.row}>
                      <h4 style={st.h14}>Accepted from this upload</h4>
                      <span style={st.pill}>{v.acS}</span>
                    </div>
                    <span
                      className={css.num}
                      style={{ fontSize: "15px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                    >
                      {v.acT}
                    </span>
                    <p style={st.smallMuted}>{v.acP}</p>
                    {v.acI ? (
                      <dl style={st.factList}>
                        {(v.acD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </div>
                </div>
                {v.blY ? (
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>{v.blH}</h4>
                    <ul style={st.plainListTight}>
                      {(v.bls ?? []).map((x: Values, i0: number) => (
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
                          <strong>{x?.w}</strong> {x?.t}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div style={st.row}>
                  <button type="button" id="fi1536" aria-expanded={v.fiP} onClick={v.fiF} style={st.choice}>
                    {v.fiT}
                  </button>
                </div>
                {v.fiO ? (
                  <>
                    {v.live ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Files sent for UPL-0118 on 15 Dec 2026, times in UTC</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("11%")}>
                                  File
                                </th>
                                <th scope="col" style={st.columnHead("17%")}>
                                  Permission to send
                                </th>
                                <th scope="col" style={st.columnHead("16%")}>
                                  Complete, read
                                </th>
                                <th scope="col" style={st.columnHead("15%")}>
                                  Rows, size
                                </th>
                                <th scope="col" style={st.columnHead("19%")}>
                                  Demo fingerprint
                                </th>
                                <th scope="col" style={st.columnHead("22%")}>
                                  Result
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.files ?? []).map((r: Values, i0: number) => (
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
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.f}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Files sent for UPL-0118 on 15 Dec 2026, times in UTC</div>
                            <ul style={st.plainList}>
                              {(v.files ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Permission to send</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Complete, read</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Rows, size</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Demo fingerprint</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.e}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Result</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.f}</span>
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
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.stack8min}>
                        <h4 style={st.h14}>History on 15 Dec 2026, UTC</h4>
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
                              <strong>{x?.at}</strong> {x?.t}
                            </li>
                          ))}
                        </ol>
                      </div>
                      <div style={st.stack8min}>
                        <h4 style={st.h14}>Limits and privacy</h4>
                        <dl style={st.factList}>
                          {(v.lim ?? []).map((d: Values, i0: number) => (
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
                  </>
                ) : null}
              </section>
              {v.live ? (
                <>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What is written in the file, and what was read?</h3>
                      <span style={st.pill}>Simulated; view of file 1 proposed here</span>
                    </div>
                    <p id="in1536" tabIndex={-1} role="status" style={st.answer}>
                      {v.inT}
                    </p>
                    <div role="group" aria-label="Source cell to inspect" style={st.wrap8}>
                      {(v.cells ?? []).map((o: Values, i0: number) => (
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
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>As written, {v.ceN}</h4>
                        <p
                          className={css.num}
                          style={{
                            margin: "0",
                            fontSize: "20px",
                            lineHeight: "1.35",
                            fontWeight: "700",
                            color: "var(--tx)",
                            overflowWrap: "anywhere",
                            fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                          }}
                        >
                          {v.ceW}
                        </p>
                        <dl style={st.factList}>
                          {(v.ceD ?? []).map((d: Values, i0: number) => (
                            <div key={i0} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>As read</h4>
                        {v.ce2 ? (
                          <div
                            style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 130px), 1fr))", gap: "10px" }}
                          >
                            {(v.ceR ?? []).map((x: Values, i0: number) => (
                              <div key={i0} style={{ border: "1px dashed var(--wa)", borderRadius: "8px", padding: "10px", minWidth: "0" }}>
                                <span style={st.tinyNote}>{x?.t}</span>
                                <p
                                  className={css.num}
                                  style={{
                                    margin: "0",
                                    fontSize: "20px",
                                    lineHeight: "1.35",
                                    fontWeight: "700",
                                    color: "var(--tx)",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {x?.v}
                                </p>
                              </div>
                            ))}
                          </div>
                        ) : null}
                        {v.ce1 ? (
                          <p
                            className={css.num}
                            style={{
                              margin: "0",
                              fontSize: "20px",
                              lineHeight: "1.35",
                              fontWeight: "700",
                              color: v.ceC,
                              overflowWrap: "anywhere",
                            }}
                          >
                            {v.ceV}
                          </p>
                        ) : null}
                        <p
                          id="ce1536"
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
                          {v.ceT}
                        </p>
                        {v.ceX ? <p style={st.smallMuted}>{v.ceX}</p> : null}
                      </div>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center" }}>
                      <div style={{ flex: "1 1 300px", minWidth: "0" }}>
                        <p style={st.smallMuted}>
                          The format is declared once for the whole file: decimal point, comma for thousands, dates as year-month-day, time
                          zone Europe/London. Formulas, links and macros are never run. A file that has them is refused.
                        </p>
                      </div>
                      <div style={st.row}>
                        <button type="button" id="sh1536" aria-expanded={v.shP} onClick={v.shF} style={st.choice}>
                          {v.shT}
                        </button>
                      </div>
                    </div>
                    {v.shO ? (
                      <>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                            gap: "16px",
                            alignItems: "start",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Try an amount in USD
                            <input type="text" inputMode="decimal" id="ta1536" value={v.ta} onChange={v.setTa} style={st.input} />
                          </label>
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                            <p
                              id="tr1536"
                              tabIndex={-1}
                              role="status"
                              style={{
                                margin: "0",
                                fontSize: "14px",
                                lineHeight: "1.5",
                                color: v.taC,
                                fontWeight: "600",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {v.taT}
                            </p>
                            <p style={st.tinyMutedText}>A test only. It changes no file.</p>
                          </div>
                        </div>
                        <div role="group" aria-label="File to list" style={st.wrap8}>
                          {(v.shs ?? []).map((o: Values, i0: number) => (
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
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Sheet Ledger, file {v.shN}, amounts in USD</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("8%")}>
                                  Row
                                </th>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Entry
                                </th>
                                <th scope="col" style={st.columnHead("15%")}>
                                  Date
                                </th>
                                <th scope="col" style={st.columnHead("27%")}>
                                  Party and invoice
                                </th>
                                <th scope="col" style={st.columnHead("14%", "right")}>
                                  As written
                                </th>
                                <th scope="col" style={st.columnHead("18%")}>
                                  As read
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.rows ?? []).map((r: Values, i0: number) => (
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
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{r?.e}</span>
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.f}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Sheet Ledger, file {v.shN}, amounts in USD</div>
                            <ul style={st.plainList}>
                              {(v.rows ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Entry</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Date</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Party and invoice</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>As written</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{r?.e}</span>
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>As read</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.f}</span>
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
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Do the totals agree with Northwind’s own?</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p id="to1536" tabIndex={-1} role="status" style={st.answer}>
                      {v.toT}
                    </p>
                    {v.f3N ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Closing totals at 30 Nov 2026, in USD</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("34%")}>
                                  Total
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  File 2
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  Northwind’s own
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  Difference
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.su ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.a}
                                  </th>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.b}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.o}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.x}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Closing totals at 30 Nov 2026, in USD</div>
                            <ul style={st.plainList}>
                              {(v.su ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>File 2</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Northwind’s own</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.o}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Difference</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.x}</span>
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
                    {v.f3Y ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Closing totals at 30 Nov 2026, in USD</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("24%")}>
                                  Total
                                </th>
                                <th scope="col" style={st.columnHead("18%", "right")}>
                                  File 2, before
                                </th>
                                <th scope="col" style={st.columnHead("18%", "right")}>
                                  File 3, after
                                </th>
                                <th scope="col" style={st.columnHead("18%", "right")}>
                                  Northwind’s own
                                </th>
                                <th scope="col" style={st.columnHead("22%", "right")}>
                                  Difference, before and after
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.su ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.a}
                                  </th>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.b}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.d}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.o}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.x}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Closing totals at 30 Nov 2026, in USD</div>
                            <ul style={st.plainList}>
                              {(v.su ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>File 2, before</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>File 3, after</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Northwind’s own</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.o}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Difference, before and after</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.x}</span>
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
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center" }}>
                      <div style={{ flex: "1 1 300px", minWidth: "0" }}>
                        <p style={st.smallMuted}>
                          {v.toR}File 1 has no totals, because it was refused. Difference = file minus own total. A. Okafor entered the own
                          totals at 08:30 UTC, before the first file came. They never come from the file.
                        </p>
                      </div>
                      <div style={st.row}>
                        <button type="button" id="mo1536" aria-expanded={v.moP} onClick={v.moF} style={st.choice}>
                          {v.moT}
                        </button>
                      </div>
                    </div>
                    {v.moO ? (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                          gap: "16px",
                          alignItems: "start",
                        }}
                      >
                        {v.f3N ? (
                          <>
                            {v.wide ? (
                              <table className={css.table} style={st.table}>
                                <caption style={st.caption}>Cash, in USD</caption>
                                <thead>
                                  <tr>
                                    <th scope="col" style={st.columnHead("62%")}>
                                      Line
                                    </th>
                                    <th scope="col" style={st.columnHead("38%", "right")}>
                                      File 2
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(v.tc ?? []).map((r: Values, i0: number) => (
                                    <tr key={i0}>
                                      <th scope="row" style={st.cellHead}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.a}</span>
                                      </th>
                                      <td className={css.num} style={st.cellRight}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : null}
                            {v.narrow ? (
                              <div style={st.stack8}>
                                <div style={st.strong14}>Cash, in USD</div>
                                <ul style={st.plainList}>
                                  {(v.tc ?? []).map((r: Values, i0: number) => (
                                    <li key={i0} style={st.item}>
                                      <div style={st.strong}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.a}</span>
                                      </div>
                                      <dl style={st.factList}>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>File 2</dt>
                                          <dd className={css.num} style={st.factValue}>
                                            <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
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
                        {v.f3Y ? (
                          <>
                            {v.wide ? (
                              <table className={css.table} style={st.table}>
                                <caption style={st.caption}>Cash, in USD</caption>
                                <thead>
                                  <tr>
                                    <th scope="col" style={st.columnHead("40%")}>
                                      Line
                                    </th>
                                    <th scope="col" style={st.columnHead("30%", "right")}>
                                      File 2, before
                                    </th>
                                    <th scope="col" style={st.columnHead("30%", "right")}>
                                      File 3, after
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(v.tc ?? []).map((r: Values, i0: number) => (
                                    <tr key={i0}>
                                      <th scope="row" style={st.cellHead}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.a}</span>
                                      </th>
                                      <td className={css.num} style={st.cellRight}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                      </td>
                                      <td className={css.num} style={st.cellRight}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : null}
                            {v.narrow ? (
                              <div style={st.stack8}>
                                <div style={st.strong14}>Cash, in USD</div>
                                <ul style={st.plainList}>
                                  {(v.tc ?? []).map((r: Values, i0: number) => (
                                    <li key={i0} style={st.item}>
                                      <div style={st.strong}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.a}</span>
                                      </div>
                                      <dl style={st.factList}>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>File 2, before</dt>
                                          <dd className={css.num} style={st.factValue}>
                                            <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                          </dd>
                                        </div>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>File 3, after</dt>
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
                        {v.f3N ? (
                          <>
                            {v.wide ? (
                              <table className={css.table} style={st.table}>
                                <caption style={st.caption}>What customers owe, in USD</caption>
                                <thead>
                                  <tr>
                                    <th scope="col" style={st.columnHead("62%")}>
                                      Line
                                    </th>
                                    <th scope="col" style={st.columnHead("38%", "right")}>
                                      File 2
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(v.tr ?? []).map((r: Values, i0: number) => (
                                    <tr key={i0}>
                                      <th scope="row" style={st.cellHead}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.a}</span>
                                      </th>
                                      <td className={css.num} style={st.cellRight}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : null}
                            {v.narrow ? (
                              <div style={st.stack8}>
                                <div style={st.strong14}>What customers owe, in USD</div>
                                <ul style={st.plainList}>
                                  {(v.tr ?? []).map((r: Values, i0: number) => (
                                    <li key={i0} style={st.item}>
                                      <div style={st.strong}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.a}</span>
                                      </div>
                                      <dl style={st.factList}>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>File 2</dt>
                                          <dd className={css.num} style={st.factValue}>
                                            <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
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
                        {v.f3Y ? (
                          <>
                            {v.wide ? (
                              <table className={css.table} style={st.table}>
                                <caption style={st.caption}>What customers owe, in USD</caption>
                                <thead>
                                  <tr>
                                    <th scope="col" style={st.columnHead("40%")}>
                                      Line
                                    </th>
                                    <th scope="col" style={st.columnHead("30%", "right")}>
                                      File 2, before
                                    </th>
                                    <th scope="col" style={st.columnHead("30%", "right")}>
                                      File 3, after
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(v.tr ?? []).map((r: Values, i0: number) => (
                                    <tr key={i0}>
                                      <th scope="row" style={st.cellHead}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.a}</span>
                                      </th>
                                      <td className={css.num} style={st.cellRight}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                      </td>
                                      <td className={css.num} style={st.cellRight}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : null}
                            {v.narrow ? (
                              <div style={st.stack8}>
                                <div style={st.strong14}>What customers owe, in USD</div>
                                <ul style={st.plainList}>
                                  {(v.tr ?? []).map((r: Values, i0: number) => (
                                    <li key={i0} style={st.item}>
                                      <div style={st.strong}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.a}</span>
                                      </div>
                                      <dl style={st.factList}>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>File 2, before</dt>
                                          <dd className={css.num} style={st.factValue}>
                                            <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                          </dd>
                                        </div>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>File 3, after</dt>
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
                      </div>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>{v.diH}</h3>
                      <span style={st.pill}>Rule proposed, steps simulated here</span>
                    </div>
                    <p id="di1536" tabIndex={-1} role="status" style={st.answer}>
                      {v.diT}
                    </p>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.stack12min}>
                        <h4 style={st.h14}>INV-3103 in file 2: one invoice, listed twice</h4>
                        <div
                          style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))", gap: "10px" }}
                        >
                          {(v.dup ?? []).map((x: Values, i0: number) => (
                            <div
                              key={i0}
                              style={{
                                border: `1px solid ${x?.c}`,
                                borderRadius: "8px",
                                padding: "12px",
                                display: "flex",
                                flexDirection: "column",
                                gap: "4px",
                                minWidth: "0",
                              }}
                            >
                              <span style={st.tinyNote}>{x?.w}</span>
                              <span
                                className={css.num}
                                style={{
                                  fontSize: "15px",
                                  lineHeight: "1.5",
                                  fontWeight: "600",
                                  color: "var(--tx)",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {x?.n}
                              </span>
                              <p
                                className={css.num}
                                style={{
                                  margin: "0",
                                  fontSize: "20px",
                                  lineHeight: "1.35",
                                  fontWeight: "700",
                                  color: "var(--tx)",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {x?.v}
                              </p>
                              <span style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>{x?.d}</span>
                            </div>
                          ))}
                        </div>
                        <p style={st.small}>{v.duT}</p>
                        {v.dfB ? (
                          <>
                            <div style={st.row}>
                              <button type="button" aria-disabled="true" aria-describedby="hx1536" style={st.buttonHeld}>
                                ⊘ Let it through without an explanation
                              </button>
                            </div>
                            <p id="hx1536" style={st.tinyMuted}>
                              Unavailable. Any difference above zero blocks the file, also one cent, until it is explained or corrected.
                            </p>
                          </>
                        ) : null}
                      </div>
                      <div style={st.stack12min}>
                        <div style={st.boxStrong}>
                          <h4 style={st.h14}>1. Explain the difference</h4>
                          {v.owD ? <p style={st.small}>{v.owT}</p> : null}
                          {v.owA ? (
                            <>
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
                              {v.aO?.yes ? (
                                <>
                                  <label style={st.fieldStack}>
                                    What is the difference, and why is it there?
                                    <textarea
                                      id="ow1536"
                                      rows={2}
                                      maxLength={2000}
                                      value={v.ow}
                                      onChange={v.setOw}
                                      aria-invalid={v.inv?.err?.ow}
                                      aria-describedby="e-ow1536"
                                      style={st.textarea}
                                    />
                                  </label>
                                  {v.err?.ow ? (
                                    <p role="alert" id="e-ow1536" style={st.fieldError}>
                                      {v.err?.ow}
                                    </p>
                                  ) : null}
                                  <div style={st.row}>
                                    {v.owM ? (
                                      <button type="button" onClick={v.owGo} style={st.buttonPrimary}>
                                        Save the explanation (simulated)
                                      </button>
                                    ) : null}
                                    {v.owL ? (
                                      <button type="button" onClick={v.owGo} style={st.button}>
                                        Save the explanation (simulated)
                                      </button>
                                    ) : null}
                                  </div>
                                </>
                              ) : null}
                            </>
                          ) : null}
                        </div>
                        <div style={st.boxStrong}>
                          <h4 style={st.h14}>2. Or send a corrected file</h4>
                          <p
                            id="sd1536"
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
                            {v.sdT}
                          </p>
                          {v.sdA ? (
                            <>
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
                              {v.aS?.yes ? (
                                <>
                                  <div role="group" aria-label="File to send" style={st.wrap8}>
                                    {(v.sps ?? []).map((o: Values, i0: number) => (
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
                                    <button type="button" onClick={v.sdGo} style={st.button}>
                                      Send this file (simulated)
                                    </button>
                                  </div>
                                </>
                              ) : null}
                            </>
                          ) : null}
                        </div>
                        {v.mD ? (
                          <p id="md1536" tabIndex={-1} role="status" style={st.callout}>
                            {v.mD}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </section>
                  <div style={st.columns}>
                    <section style={st.panel}>
                      <div style={st.rowBetween}>
                        <h3 style={st.h15}>Are these two invoices, or one?</h3>
                        <span style={st.pill}>Proposed by this board</span>
                      </div>
                      <p id="qu1536" tabIndex={-1} role="status" style={st.answer}>
                        {v.quT}
                      </p>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))", gap: "10px" }}>
                        {(v.two2 ?? []).map((x: Values, i0: number) => (
                          <div
                            key={i0}
                            style={{
                              border: `1px solid ${x?.c}`,
                              borderRadius: "8px",
                              padding: "12px",
                              display: "flex",
                              flexDirection: "column",
                              gap: "4px",
                              minWidth: "0",
                            }}
                          >
                            <span style={st.tinyNote}>{x?.w}</span>
                            <span
                              className={css.num}
                              style={{
                                fontSize: "15px",
                                lineHeight: "1.5",
                                fontWeight: "600",
                                color: "var(--tx)",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {x?.n}
                            </span>
                            <p
                              className={css.num}
                              style={{
                                margin: "0",
                                fontSize: "20px",
                                lineHeight: "1.35",
                                fontWeight: "700",
                                color: "var(--tx)",
                                overflowWrap: "anywhere",
                              }}
                            >
                              {x?.v}
                            </p>
                            <span style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>{x?.d}</span>
                          </div>
                        ))}
                      </div>
                      <p style={st.smallMuted}>{v.quP}</p>
                      <ul style={st.bulletList}>
                        <li>
                          <strong>Two separate invoices:</strong> the question closes and no total changes.
                        </li>
                        <li>
                          <strong>The same invoice twice:</strong> the file is blocked. {v.quX}
                        </li>
                      </ul>
                      {v.quA ? (
                        <>
                          {v.aQ?.no ? (
                            <>
                              <p style={st.small}>{v.aQ?.t}</p>
                              <div style={st.row}>
                                <button type="button" onClick={v.aQ?.sw} style={st.button}>
                                  {v.aQ?.b}
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v.aQ?.yes ? (
                            <>
                              <div role="group" aria-label="Answer" style={st.wrap8}>
                                {(v.avs ?? []).map((o: Values, i0: number) => (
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
                              {v.err?.av ? (
                                <p role="alert" id="e-av1536" style={st.fieldError}>
                                  {v.err?.av}
                                </p>
                              ) : null}
                              <label style={st.fieldLabel}>
                                Reason, kept with the answer
                                <input
                                  type="text"
                                  id="ar1536"
                                  value={v.ar}
                                  onChange={v.setAr}
                                  aria-invalid={v.inv?.err?.ar}
                                  aria-describedby="e-ar1536"
                                  style={st.input}
                                />
                              </label>
                              {v.err?.ar ? (
                                <p role="alert" id="e-ar1536" style={st.fieldError}>
                                  {v.err?.ar}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                {v.arM ? (
                                  <button type="button" onClick={v.arGo} style={st.buttonPrimary}>
                                    {v.arB}
                                  </button>
                                ) : null}
                                {v.arL ? (
                                  <button type="button" onClick={v.arGo} style={st.button}>
                                    {v.arB}
                                  </button>
                                ) : null}
                              </div>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {v.mQ ? (
                        <p id="mq1536" tabIndex={-1} role="status" style={st.callout}>
                          {v.mQ}
                        </p>
                      ) : null}
                    </section>
                    <div style={st.stack16min}>
                      <section style={st.panel}>
                        <div style={st.rowBetween}>
                          <h3 style={st.h15}>Who admits the file?</h3>
                          <span style={st.pill}>Rule proposed, simulated</span>
                        </div>
                        <p id="ad1536" tabIndex={-1} role="status" style={st.answer}>
                          {v.adT}
                        </p>
                        <p style={st.smallMuted}>{v.adP}</p>
                        {v.misT && v.misT ? (
                          <div
                            id="mis1536"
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
                            <span>{v.misT}</span>
                          </div>
                        ) : null}
                        {v.adA ? (
                          <>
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
                                {v.opY ? (
                                  <div style={st.boxStrong}>
                                    <h4 style={st.h14}>What M. Haddad opened</h4>
                                    <dl style={st.factList}>
                                      {(v.opD ?? []).map((d: Values, i0: number) => (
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
                                <div style={st.row}>
                                  {v.opB ? (
                                    <>
                                      {v.opM ? (
                                        <button type="button" onClick={v.opGo} style={st.buttonPrimary}>
                                          Open file {v.fno} and check it
                                        </button>
                                      ) : null}
                                      {v.opL ? (
                                        <button type="button" onClick={v.opGo} style={st.button}>
                                          Open file {v.fno} and check it
                                        </button>
                                      ) : null}
                                    </>
                                  ) : null}
                                  {v.adB ? (
                                    <>
                                      {v.adM ? (
                                        <button type="button" onClick={v.adGo} style={st.buttonPrimary}>
                                          Admit as DS-081 version 1 (simulated)
                                        </button>
                                      ) : null}
                                      {v.adL ? (
                                        <button type="button" onClick={v.adGo} style={st.button}>
                                          Admit as DS-081 version 1 (simulated)
                                        </button>
                                      ) : null}
                                    </>
                                  ) : null}
                                </div>
                              </>
                            ) : null}
                          </>
                        ) : null}
                        {v.adD ? (
                          <dl style={st.factList}>
                            {(v.adR ?? []).map((d: Values, i0: number) => (
                              <div key={i0} style={st.factRow}>
                                <dt style={st.factLabel}>{d?.k}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {d?.v}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        ) : null}
                        {v.mM ? (
                          <p id="mm1536" tabIndex={-1} role="status" style={st.callout}>
                            {v.mM}
                          </p>
                        ) : null}
                      </section>
                      <section style={st.panel}>
                        <div style={st.rowBetween}>
                          <h3 style={st.h15}>What is not built or not solved?</h3>
                          <span style={st.pill}>Unavailable today</span>
                        </div>
                        <p id="lh1536" tabIndex={-1} role="status" style={st.answer}>
                          GeFi does not offer upload yet.
                        </p>
                        <ul style={st.bulletList}>
                          <li>
                            The data page lists upload as planned. There is no private store for waiting files, no separate reading job with
                            limits and no permission to send.
                          </li>
                          <li>
                            No step turns an admitted file into a dataset. DS-081 would exist in this demo only. The datasets page takes
                            only a snapshot with one record. {v.rwN}
                          </li>
                          <li>
                            If Northwind’s own total is wrong, A. Okafor can explain that here. The own total itself cannot be changed on
                            this page.
                          </li>
                        </ul>
                        <div style={st.row}>
                          <button type="button" id="li1536" aria-expanded={v.liP} onClick={v.liF} style={st.choice}>
                            {v.liT}
                          </button>
                        </div>
                        {v.liO ? (
                          <ul style={st.bulletList}>
                            <li>
                              The proposed reader stops at the first problem and gives no cell. Listing all problems of file 1 at once is an
                              idea of this board, and so is naming file 1 as the one before file 2.
                            </li>
                            <li>
                              The proposed rules never admit a file with a difference, explained or not, and they need a named person and a
                              reason before a correction. This page follows the owner’s decision: explained or corrected.
                            </li>
                            <li>
                              The proposed rules let any person except the sender admit a file, also the person who explained it. This page
                              allows only M. Haddad.
                            </li>
                            <li>
                              Two different corrected files for the same difference could both be admitted there. Here one upload has one
                              current file.
                            </li>
                            <li>
                              An admitted upload can still be deleted there, by anyone in the organisation. Here deleting ends with
                              admission.
                            </li>
                            <li>Dates outside the month are accepted there. Here they block.</li>
                            <li>
                              Permission for the source is checked there only when the file is complete. Here it is checked again before
                              admission.
                            </li>
                            <li>Real Excel date cells are refused. Dates must be written as text.</li>
                          </ul>
                        ) : null}
                      </section>
                    </div>
                  </div>
                </>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What if the upload breaks off, comes twice or is deleted?</h3>
                  <span style={st.pill}>Tests of the proposed rules</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
                    gap: "12px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>The connection breaks</h4>
                    <p style={st.smallMuted}>File 2, three parts. Parts 1 and 2 arrived at 09:41 and 09:42.</p>
                    <label style={st.fieldLabel}>
                      {v.rsL}
                      <input
                        type="range"
                        id="rs1536"
                        min="3"
                        max="75"
                        step="1"
                        value={v.rs}
                        onChange={v.setRs}
                        aria-valuetext={v.rsV}
                        style={{ width: "100%", minHeight: "44px", margin: "0", accentColor: "var(--prit)" }}
                      />
                    </label>
                    <p
                      id="rt1536"
                      tabIndex={-1}
                      role="status"
                      style={{
                        margin: "0",
                        fontSize: "14px",
                        lineHeight: "1.5",
                        color: v.rsC,
                        fontWeight: "600",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.rsT}
                    </p>
                    <p style={st.smallMuted}>{v.rsP}</p>
                  </div>
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>The same file comes twice at once</h4>
                    <p style={st.smallMuted}>Two windows, A and B, send the corrected list at the same moment.</p>
                    <div role="group" aria-label="Which window finishes first" style={st.wrap8}>
                      {(v.rcs ?? []).map((o: Values, i0: number) => (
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
                    <p id="rc1536" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.rcT}
                    </p>
                    <p style={st.smallMuted}>{v.rcP}</p>
                  </div>
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Deleted while it waits</h4>
                    <p id="rm1536" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.rmT}
                    </p>
                    <p style={st.smallMuted}>{v.rmP}</p>
                    {v.dlA ? (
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
                                <button type="button" onClick={v.dcGo} style={st.button}>
                                  Delete UPL-0118
                                </button>
                              </div>
                            ) : null}
                            {v.dcY ? (
                              <>
                                <p style={st.small}>{v.dcT}</p>
                                <div style={st.row}>
                                  <button type="button" onClick={v.dlGo} style={st.button}>
                                    Delete it now (simulated)
                                  </button>
                                  <button type="button" onClick={v.dcNo} style={st.button}>
                                    Keep it
                                  </button>
                                </div>
                              </>
                            ) : null}
                          </>
                        ) : null}
                      </>
                    ) : null}
                    {v.dlN ? <p style={st.small}>{v.dlT}</p> : null}
                    {v.mX ? (
                      <p id="mx1536" tabIndex={-1} role="status" style={st.callout}>
                        {v.mX}
                      </p>
                    ) : null}
                  </div>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>A permission to send is tied to</h4>
                    <dl style={st.factList}>
                      {(v.tie ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Checked when the last part arrives, in this order</h4>
                    <ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "5px" }}>
                      {(v.chk ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            fontSize: "13px",
                            lineHeight: "1.45",
                            borderLeft: "2px solid var(--control-border)",
                            paddingLeft: "10px",
                          }}
                        >
                          <strong>{x?.n}.</strong> <span style={st.muted}>If not: {x?.t}</span>
                        </li>
                      ))}
                    </ol>
                    <p style={st.smallMuted}>If one check fails, the upload is not completed and nothing waits for reading.</p>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What else does the check catch?</h3>
                  <span style={st.pill}>Rules proposed, tests run here</span>
                </div>
                <p id="cs1536" tabIndex={-1} role="status" style={st.answer}>
                  {v.csT}
                </p>
                <p style={st.smallMuted}>Invented files and dates: lists, workbooks, accounting exports. {v.csP}</p>
                <p style={st.smallMuted}>
                  Text such as “{v.so0}” could act as a formula in a later spreadsheet. The proposed rule keeps it as text:{" "}
                  <strong style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{v.so1}</strong>
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                  <div style={st.row}>
                    <button type="button" id="ca1536" aria-expanded={v.caP} onClick={v.caF} style={st.choice}>
                      {v.caT}
                    </button>
                  </div>
                  <div style={st.row}>
                    <button type="button" id="mt1536" aria-expanded={v.mtP} onClick={v.mtF} style={st.choice}>
                      {v.mtT}
                    </button>
                  </div>
                </div>
                {v.caO ? (
                  <>
                    <div role="group" aria-label="Show cases by outcome" style={st.wrap8}>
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
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.caC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("26%")}>
                              Case
                            </th>
                            <th scope="col" style={st.columnHead("14%")}>
                              Kind of file
                            </th>
                            <th scope="col" style={st.columnHead("30%")}>
                              Written down before
                            </th>
                            <th scope="col" style={st.columnHead("30%")}>
                              Got here
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.cases ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>{v.caC}</div>
                        <ul style={st.plainList}>
                          {(v.cases ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Kind of file</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Written down before</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Got here</dt>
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
                    <p style={st.tinyMutedText}>
                      Hidden rows and sheets, workbook formulas, links and macros are only marked in these copies, because this page opens
                      no workbook.
                    </p>
                  </>
                ) : null}
                {v.mtO ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    {v.live ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Change the corrected list and check it again</h4>
                        <label style={st.fieldLabel}>
                          Test change
                          <select value={v.tk} onChange={v.setTk} id="tk1536" style={st.input}>
                            <option value="none">No change</option>
                            <option value="cent">One cent too much on INV-3101</option>
                            <option value="dec">LN-12 dated 1 Dec 2026</option>
                            <option value="neg">A minus sign before the storage payment</option>
                            <option value="pay">Payroll line left out</option>
                            <option value="pay2">Payroll line left out of file 2</option>
                            <option value="comma">File 1 read with a decimal comma</option>
                            <option value="ln10">INV-3108 left out</option>
                            <option value="form">A formula as a payee name</option>
                            <option value="cur">One amount in a currency without a rule</option>
                          </select>
                        </label>
                        <p id="tt1536" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.tkT}
                        </p>
                        <ul style={st.plainListTight}>
                          {(v.tks ?? []).map((x: Values, i0: number) => (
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
                        <p style={st.tinyMutedText}>A test only. It uses a copy and keeps nothing.</p>
                      </div>
                    ) : null}
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>Test a name for a later spreadsheet</h4>
                      <label style={st.fieldLabel}>
                        Text to test
                        <input type="text" id="st1536" value={v.st} onChange={v.setSt} style={st.input} />
                      </label>
                      <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                        In the spreadsheet:{" "}
                        <strong id="so1536" style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
                          {v.stO}
                        </strong>
                      </p>
                      <p
                        id="sr1536"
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
                        {v.stT}
                      </p>
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="ex1536" style={st.buttonHeld}>
                          ⊘ Export the read values
                        </button>
                      </div>
                      <p id="ex1536" style={st.tinyMuted}>
                        Unavailable. The rule is not in the product, and existing GeFi spreadsheet downloads do not have it.
                      </p>
                    </div>
                  </div>
                ) : null}
              </section>
              {v.gone ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What is not built or not solved?</h3>
                    <span style={st.pill}>Unavailable today</span>
                  </div>
                  <p id="lh1536" tabIndex={-1} role="status" style={st.answer}>
                    GeFi does not offer upload yet.
                  </p>
                  <ul style={st.bulletList}>
                    <li>
                      The data page lists upload as planned. There is no private store for waiting files, no separate reading job with
                      limits and no permission to send.
                    </li>
                    <li>
                      No step turns an admitted file into a dataset. DS-081 would exist in this demo only. The datasets page takes only a
                      snapshot with one record. {v.rwN}
                    </li>
                    <li>
                      If Northwind’s own total is wrong, A. Okafor can explain that here. The own total itself cannot be changed on this
                      page.
                    </li>
                  </ul>
                  <div style={st.row}>
                    <button type="button" id="li1536" aria-expanded={v.liP} onClick={v.liF} style={st.choice}>
                      {v.liT}
                    </button>
                  </div>
                  {v.liO ? (
                    <ul style={st.bulletList}>
                      <li>
                        The proposed reader stops at the first problem and gives no cell. Listing all problems of file 1 at once is an idea
                        of this board, and so is naming file 1 as the one before file 2.
                      </li>
                      <li>
                        The proposed rules never admit a file with a difference, explained or not, and they need a named person and a reason
                        before a correction. This page follows the owner’s decision: explained or corrected.
                      </li>
                      <li>
                        The proposed rules let any person except the sender admit a file, also the person who explained it. This page allows
                        only M. Haddad.
                      </li>
                      <li>
                        Two different corrected files for the same difference could both be admitted there. Here one upload has one current
                        file.
                      </li>
                      <li>
                        An admitted upload can still be deleted there, by anyone in the organisation. Here deleting ends with admission.
                      </li>
                      <li>Dates outside the month are accepted there. Here they block.</li>
                      <li>
                        Permission for the source is checked there only when the file is complete. Here it is checked again before
                        admission.
                      </li>
                      <li>Real Excel date cells are refused. Dates must be written as text.</li>
                    </ul>
                  ) : null}
                </section>
              ) : null}
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1536" style={st.input}>
                  <option value="ao">A. Okafor, treasurer and owner, and controller</option>
                  <option value="rl">R. Lindqvist, analyst</option>
                  <option value="mh">M. Haddad, reviewer</option>
                  <option value="jp">J. Park, read-only</option>
                </select>
              </label>
              {v.ok ? (
                <label onClick={v.wdTwo} style={st.checkRow}>
                  <input type="checkbox" checked={!!v.wd} onChange={v.setWd} style={st.checkbox} />
                  Permission for the source is withdrawn
                </label>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.ok ? (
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
                          <strong>Files, rows, fingerprints, times</strong>
                          <br />
                          uploadId, fileNumber, sourceSheet, sourceCell, originalText, readingRule
                          <br />
                          <span style={st.muted}>
                            Fictional demo data. The fingerprint is a short label worked out on this page, not a security digest.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Reading, totals, exceptions, 25 cases, upload permission, parts, deletion, safe text</strong>
                          <br />
                          closingCash, closingReceivable, rowCount, exceptions, uploadState
                          <br />
                          <span style={st.muted}>
                            #1882 upload quarantine and connector, proposed, revision 56127549f, checked on 24 Dec 2026. In memory only: no
                            route, store or screen. The reading rule is named ledger-normalization-v1. The page repeats its rules; five
                            workbook faults are marked, not opened, here.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Permission for the source</strong>
                          <br />
                          ingest, store
                          <br />
                          <span style={st.muted}>
                            #1850 source permission decision, proposed, revision e09a95e84, checked on 24 Dec 2026.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            All problems at once, the question about two invoices, who may do what, the month check, permission asked again
                            at admission
                          </strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed by this board only.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Datasets page takes one record only; upload is planned</strong>
                          <br />
                          single_record_required
                          <br />
                          <span style={st.muted}>
                            On main, a81d26931, checked on 24 Dec 2026 (dataset-run-selection.ts, data/page.tsx).
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>What may be sent to GeFi, and where it is kept</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            The owner answered data classes, first sources and keeping time on 23 and 25 Dec 2026 (#1257). Counsel has not reviewed them. The storage place is open (#1520).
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
            <h3 style={st.h18}>File 3 agrees. M. Haddad decides next</h3>
          </div>
          <p style={st.lead}>
            Simulated: R. Lindqvist sent the corrected file 3, and A. Okafor answered the question about INV-3107 and INV-3108. No
            difference is left. M. Haddad opens file 3, checks it and may admit exactly that file as DS-081 version 1. This is an example.
            The button resets the demo and loads these steps.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Check file 3 as M. Haddad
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
            <h3 style={st.h18}>Nothing is waiting in PRJ-026</h3>
          </div>
          <p style={st.lead}>
            No file is kept apart and no dataset is accepted. No upload can be started here, because GeFi does not offer upload yet. This is
            an example. The button resets the demo and shows the project without an upload.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See PRJ-026 without an upload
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
            <h3 style={st.h18}>Reading file 2</h3>
          </div>
          <p style={st.lead}>
            Only text and numbers are read. Formulas, links and macros are never run. Totals appear when the whole file has been read and
            checked. No partial total is shown. This is an example. It changes nothing in the demo.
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
            There is nothing here for you to see. This is an example. The button resets the demo and continues as J. Park.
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
            <h3 style={st.h18}>File 3 has replaced the file you opened</h3>
          </div>
          <p style={st.lead}>
            M. Haddad opened file 2. Since then R. Lindqvist sent file 3 (simulated), with another fingerprint. The question about the two
            invoices is answered. Nothing was admitted. M. Haddad has to open file 3 before deciding. This is an example. The button resets
            the demo and loads these steps.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the warning as M. Haddad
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
            <h3 style={st.h18}>The connection broke after part 2 of 3</h3>
          </div>
          <p style={st.lead}>
            File 2 was on its way when the connection broke. Parts 1 and 2 are kept until 10:40 UTC, when the permission to send ends.
            Sending part 3 before then completes the same upload, once. At 10:40 or later, a new permission and all three parts are needed.
            This is an example. The button resets the demo and opens the test, as R. Lindqvist.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Test when part 3 is sent
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1536() {
  return <IssueScreen issue={1536} screen={Screen} context={Context} view={View} />;
}
