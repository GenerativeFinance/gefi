"use client";
// #1523 Pre-run cost sheet with cap and settlement
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1523.mjs";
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
        <div style={st.tinyNote}>{v.crumb}</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 16px", alignItems: "center" }}>
          <p style={{ margin: "0", fontSize: "15px", lineHeight: "1.55", color: "var(--mu)", maxWidth: "720px", flex: "1 1 300px" }}>
            {v.h1P}
          </p>
          {v.rcB ? (
            <button type="button" onClick={v.rcGo} style={st.button}>
              Open its receipt
            </button>
          ) : null}
        </div>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label="Estimate" value={v.k1} note={v.k1s} />
          <Kpi label="Approved cap" value={v.k2} note={v.k2s} />
          <Kpi label="Reserved now" value={v.k3} note={v.k3s} />
          <Kpi label="Final cost" value={v.k4} note={v.k4s} />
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
              <p id="dn1523" tabIndex={-1} role="status" style={st.answer}>
                There is nothing here for you to see.
              </p>
              <p style={st.text}>To continue the review of this design, choose another person under Demo conditions.</p>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>May RUN-2361 start, and what is the most it can cost?</h3>
                  <span style={st.pill}>{v.pTag}</span>
                </div>
                <p id="hd1523" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <h4 style={st.h14}>Six amounts, kept apart (simulated)</h4>
                    <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "9px" }}>
                      {(v.bars ?? []).map((x: Values, i0: number) => (
                        <li key={i0} style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                          <span style={{ display: "flex", justifyContent: "space-between", gap: "10px", fontSize: "13px" }}>
                            <span style={{ fontWeight: "600" }}>{x?.n}</span>
                            <span className={css.num} style={{ fontWeight: "700", textAlign: "right" }}>
                              {x?.v}
                            </span>
                          </span>
                          <span
                            aria-hidden="true"
                            style={{ display: "block", height: "8px", borderRadius: "4px", background: "var(--s2)" }}
                          >
                            <span
                              style={{
                                display: "block",
                                boxSizing: "border-box",
                                height: "8px",
                                borderRadius: "4px",
                                width: x?.w,
                                background: x?.bg,
                                border: x?.bd,
                              }}
                            />
                          </span>
                          <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{x?.d}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div
                    style={{
                      border: "2px solid var(--prit)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      minWidth: "0",
                    }}
                  >
                    <h4 style={st.h14}>Next step</h4>
                    <p
                      id="nx1523"
                      tabIndex={-1}
                      role="status"
                      style={{
                        margin: "0",
                        fontSize: "15px",
                        lineHeight: "1.5",
                        color: "var(--tx)",
                        fontWeight: "600",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.nx}
                    </p>
                    {v.mA ? (
                      <p id="mgA1523" tabIndex={-1} role="status" style={st.callout}>
                        {v.mA}
                      </p>
                    ) : null}
                    {v.aQ ? (
                      <>
                        {v.qQ?.no ? (
                          <>
                            <p style={st.small}>{v.qQ?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.qQ?.sw} style={st.button}>
                                {v.qQ?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.qQ?.yes ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.doQuote} style={st.buttonPrimary}>
                              {v.qB}
                            </button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {v.aK ? (
                      <>
                        {v.qK?.no ? (
                          <>
                            <p style={st.small}>{v.qK?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.qK?.sw} style={st.button}>
                                {v.qK?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.qK?.yes ? (
                          <>
                            <div style={st.row}>
                              <button type="button" onClick={v.doAsk} style={st.buttonPrimary}>
                                Ask A. Okafor to approve (simulated)
                              </button>
                            </div>
                            <p style={st.tinyMutedText}>Nothing is sent. The request is noted on this page only.</p>
                          </>
                        ) : null}
                      </>
                    ) : null}
                    {v.aO ? (
                      <>
                        {v.qO?.no ? (
                          <>
                            <p style={st.small}>{v.qO?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.qO?.sw} style={st.button}>
                                {v.qO?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.qO?.yes ? (
                          <>
                            <label style={st.fieldLabel}>
                              Cap you approve, in USD
                              <input
                                type="text"
                                inputMode="decimal"
                                id="am1523"
                                value={v.amt}
                                onChange={v.setAmt}
                                aria-invalid={v.inv?.err?.am}
                                aria-describedby="e-am1523"
                                style={st.input}
                              />
                            </label>
                            {v.err?.am ? (
                              <p role="alert" id="e-am1523" style={st.fieldError}>
                                {v.err?.am}
                              </p>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.doOk} style={st.buttonPrimary}>
                                Approve this cap (simulated)
                              </button>
                            </div>
                            <p style={st.tinyMutedText}>
                              Type the exact cap. It is one limit for the whole run, all attempts together. Approving does not start the run
                              and holds no money.
                            </p>
                          </>
                        ) : null}
                      </>
                    ) : null}
                    {v.aS ? (
                      <>
                        {v.qS?.no ? (
                          <>
                            <p style={st.small}>{v.qS?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.qS?.sw} style={st.button}>
                                {v.qS?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.qS?.yes ? (
                          <>
                            <div style={st.row}>
                              <button type="button" onClick={v.doStart} style={st.buttonPrimary}>
                                Start RUN-2361 (simulated)
                              </button>
                            </div>
                            <p style={st.tinyMutedText}>Money and slot are taken in one step: both or neither.</p>
                          </>
                        ) : null}
                      </>
                    ) : null}
                    {v.aW ? (
                      <>
                        {v.twM ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.doTry} style={st.buttonPrimary}>
                              Let the service try again (simulated)
                            </button>
                          </div>
                        ) : null}
                        {v.twL ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.doTry} style={st.button}>
                              Let the service try again (simulated)
                            </button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {v.aV ? (
                      <>
                        <div style={st.row}>
                          <button type="button" onClick={v.doAdv} style={st.buttonPrimary}>
                            {v.avB}
                          </button>
                        </div>
                        <p style={st.tinyMutedText}>A replay step. The service does this, not the person viewing.</p>
                      </>
                    ) : null}
                    {v.aC ? (
                      <>
                        {v.qC?.no ? (
                          <>
                            <p style={st.small}>{v.qC?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.qC?.sw} style={st.button}>
                                {v.qC?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.qC?.yes ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.doCancel} style={st.button}>
                              {v.cnB}
                            </button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {v.aC2 ? (
                      <p style={st.tinyMutedText}>
                        Cancelling is shown for attempt 1 only. This demo has no cost lines for an attempt 2 that was cut short.
                      </p>
                    ) : null}
                  </div>
                </div>
                <div style={st.stack8min}>
                  <p style={st.smallMuted}>{v.pathT}</p>
                  <div role="group" aria-label="Moment to show" style={st.wrap8}>
                    {(v.moms ?? []).map((o: Values, i0: number) => (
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
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What makes up the estimate?</h3>
                  <span style={st.pill}>Invented prices, rule proposed</span>
                </div>
                <p id="es1523" tabIndex={-1} role="status" style={st.answer}>
                  {v.esT}
                </p>
                {v.qYes ? (
                  <>
                    <div role="group" aria-label="Day of the price list" style={st.wrap8}>
                      {(v.pds ?? []).map((o: Values, i0: number) => (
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
                    <p style={st.smallMuted}>{v.esP}</p>
                    {v.fN ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>{v.capP}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("16%")}>
                                  Part
                                </th>
                                <th scope="col" style={st.columnHead("31%")}>
                                  Use: expected, at most
                                </th>
                                <th scope="col" style={st.columnHead("23%")}>
                                  Price, invented
                                </th>
                                <th scope="col" style={st.columnHead("15%", "right")}>
                                  Estimate
                                </th>
                                <th scope="col" style={st.columnHead("15%", "right")}>
                                  Highest possible
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.parts ?? []).map((r: Values, i0: number) => (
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
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>{v.capP}</div>
                            <ul style={st.plainList}>
                              {(v.parts ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Use: expected, at most</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Price, invented</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Estimate</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Highest possible</dt>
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
                    {v.fY ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>{v.capP}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("16%")}>
                                  Part
                                </th>
                                <th scope="col" style={st.columnHead("25%")}>
                                  Use: expected, at most
                                </th>
                                <th scope="col" style={st.columnHead("19%")}>
                                  Price, invented
                                </th>
                                <th scope="col" style={st.columnHead("13%", "right")}>
                                  Estimate
                                </th>
                                <th scope="col" style={st.columnHead("13%", "right")}>
                                  Highest possible
                                </th>
                                <th scope="col" style={st.columnHead("14%", "right")}>
                                  Final cost
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.parts ?? []).map((r: Values, i0: number) => (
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
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.f}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>{v.capP}</div>
                            <ul style={st.plainList}>
                              {(v.parts ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Use: expected, at most</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Price, invented</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Estimate</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.d}</span>
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Highest possible</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.e}</span>
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Final cost</dt>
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
                    <div style={st.row}>
                      <div style={st.row}>
                        <button type="button" id="ti1523" aria-expanded={v.tiP} onClick={v.tiF} style={st.choice}>
                          {v.tiT}
                        </button>
                      </div>
                      <div style={st.row}>
                        <button type="button" id="ts1523" aria-expanded={v.tsP} onClick={v.tsF} style={st.choice}>
                          {v.tsT}
                        </button>
                      </div>
                    </div>
                    {v.tiO ? (
                      <div style={st.stack12min}>
                        <p style={st.smallMuted}>Another value in any of these needs another quote.</p>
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
                    ) : null}
                    {v.tsO ? (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                          gap: "16px",
                          alignItems: "start",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Test one change to the quote
                          <select value={v.ck} onChange={v.setCk} id="ck1523" style={st.input}>
                            <option value="c16">Priced on 16 Dec 2026</option>
                            <option value="c30">Priced on 30 Nov 2026</option>
                            <option value="cpu">1,101 CPU seconds expected, 1,100 allowed</option>
                            <option value="low">A cap of USD 11.99</option>
                            <option value="eq">A cap of USD 12.00, equal to the estimate</option>
                            <option value="part">A cap with a part of a cent</option>
                            <option value="zero">A service fee shown to be zero</option>
                            <option value="zno">A service fee of zero that nobody has shown</option>
                            <option value="byte">One byte more storage</option>
                          </select>
                        </label>
                        <p
                          id="cr1523"
                          tabIndex={-1}
                          role="status"
                          style={{
                            margin: "0",
                            fontSize: "14px",
                            lineHeight: "1.5",
                            color: v.ckC,
                            fontWeight: "600",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.ckT}
                        </p>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What ends an approval?</h3>
                  <span style={st.pill}>Simulated here, rule proposed</span>
                </div>
                <p style={st.text}>
                  An approval covers one version, one set-up, one amount and one period. A new version needs its own approval.
                </p>
                {v.vYes ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Versions of quote QT-0158, simulated amounts, times in UTC</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("12%")}>
                              Version
                            </th>
                            <th scope="col" style={st.columnHead("17%")}>
                              Made
                            </th>
                            <th scope="col" style={st.columnHead("17%")}>
                              Set-up
                            </th>
                            <th scope="col" style={st.columnHead("19%")}>
                              Estimate / cap, USD
                            </th>
                            <th scope="col" style={st.columnHead("17%")}>
                              Expires
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              Approval
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.vers ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Versions of quote QT-0158, simulated amounts, times in UTC</div>
                        <ul style={st.plainList}>
                          {(v.vers ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Made</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Set-up</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Estimate / cap, USD</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Expires</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.e}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Approval</dt>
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
                {v.vN0 ? <p style={st.smallMuted}>There is no version yet.</p> : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Change a limit</h4>
                    {v.cpA ? (
                      <>
                        {v.qL?.no ? (
                          <>
                            <p style={st.small}>{v.qL?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.qL?.sw} style={st.button}>
                                {v.qL?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.qL?.yes ? (
                          <label style={st.fieldLabel}>
                            CPU seconds the run may use, all attempts together
                            <select value={v.cpu} onChange={v.setCpu} id="cp1523" style={st.input}>
                              <option value="1000">1,000</option>
                              <option value="1100">1,100, as in the recorded run</option>
                              <option value="1200">1,200</option>
                            </select>
                          </label>
                        ) : null}
                      </>
                    ) : null}
                    {v.cpN ? (
                      <p style={st.smallMuted}>
                        The run was started, so its limits are fixed. Choose an earlier moment above to try a change.
                      </p>
                    ) : null}
                    {v.qNo ? <p style={st.smallMuted}>Get a quote first.</p> : null}
                  </div>
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Let the time run out</h4>
                    {v.ltY ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.doLate} style={st.button}>
                          {v.ltB}
                        </button>
                      </div>
                    ) : null}
                    {v.ltX ? <p style={st.smallMuted}>{v.ltN}</p> : null}
                    {v.qNo ? <p style={st.smallMuted}>There is no version that could expire.</p> : null}
                  </div>
                </div>
                {v.mL ? (
                  <p id="mgL1523" tabIndex={-1} role="status" style={st.callout}>
                    {v.mL}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" id="hi1523" aria-expanded={v.hiP} onClick={v.hiF} style={st.choice}>
                    {v.hiT}
                  </button>
                </div>
                {v.hiO ? (
                  <ol style={st.plainListTight}>
                    {(v.hist ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
                        className={css.num}
                        style={{
                          fontSize: "13px",
                          lineHeight: "1.5",
                          borderLeft: `2px solid ${x?.c}`,
                          paddingLeft: "10px",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <strong>{x?.at}</strong> {x?.t}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </section>
              {v.opA ? (
                <div style={st.columns}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What did each attempt cost?</h3>
                      <span style={st.pill}>Demo data</span>
                    </div>
                    <p id="at1523" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.atT}
                    </p>
                    <p style={st.smallMuted}>
                      The cost of every attempt is kept, also of a cancelled one. All attempts together are settled once.
                    </p>
                    <div style={st.row}>
                      <button type="button" onClick={v.go905} style={st.button}>
                        Show the recorded run at 09:05
                      </button>
                    </div>
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What if a different invoice comes later?</h3>
                      <span style={st.pill}>What if, simulated</span>
                    </div>
                    <p style={st.text}>This opens after a completed run is settled.</p>
                    <p style={st.smallMuted}>
                      A later line never changes the quote, the approval or the settlement. It is booked beside them as a separate
                      adjustment.
                    </p>
                    <div style={st.row}>
                      <button type="button" onClick={v.ivGo} style={st.button}>
                        Go to 09:05 and compare invoices
                      </button>
                    </div>
                  </section>
                </div>
              ) : null}
              {v.opB ? (
                <>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What did each attempt cost?</h3>
                      <span style={st.pill}>Demo data, rule proposed</span>
                    </div>
                    <p id="at1523" tabIndex={-1} role="status" style={st.answer}>
                      {v.atT}
                    </p>
                    <p style={st.smallMuted}>
                      The cost of every attempt is kept, also of a cancelled one. All attempts together are settled once.
                    </p>
                    {v.atV ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.go905} style={st.button}>
                          Show the recorded run at 09:05
                        </button>
                      </div>
                    ) : null}
                    {v.atY ? (
                      <>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                            gap: "16px",
                            alignItems: "start",
                          }}
                        >
                          <div
                            style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))", gap: "10px" }}
                          >
                            {(v.atts ?? []).map((x: Values, i0: number) => (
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
                                <span
                                  className={css.num}
                                  style={{
                                    fontSize: "14px",
                                    lineHeight: "1.5",
                                    fontWeight: "600",
                                    color: "var(--tx)",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  {x?.n}
                                </span>
                                <span className={css.num} style={{ fontSize: "18px", fontWeight: "700" }}>
                                  {x?.v}
                                </span>
                                <span className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)" }}>
                                  {x?.d}
                                </span>
                              </div>
                            ))}
                          </div>
                          {v.stY ? (
                            <div style={st.boxStrong}>
                              <h4 style={st.h14}>Settlement (simulated)</h4>
                              <dl style={st.factList}>
                                {(v.stl ?? []).map((d: Values, i0: number) => (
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
                        {v.tsY ? (
                          <div style={st.stack8min}>
                            <h4 style={st.h14}>Send a message twice, or too early</h4>
                            <div role="group" aria-label="Repeat tests" style={st.wrap8}>
                              {(v.tests ?? []).map((o: Values, i0: number) => (
                                <button
                                  key={i0}
                                  type="button"
                                  onClick={o?.go}
                                  style={{
                                    minHeight: "44px",
                                    padding: "6px 14px",
                                    borderRadius: "8px",
                                    border: "1px solid var(--control-border)",
                                    background: "transparent",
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
                        {v.mT ? (
                          <p id="mgT1523" tabIndex={-1} role="status" style={st.callout}>
                            {v.mT}
                          </p>
                        ) : null}
                        {v.liY ? (
                          <>
                            <div style={st.row}>
                              <button type="button" id="li1523" aria-expanded={v.liP} onClick={v.liF} style={st.choice}>
                                {v.liT}
                              </button>
                            </div>
                            {v.liO ? (
                              <>
                                {v.wide ? (
                                  <table className={css.table} style={st.table}>
                                    <caption style={st.caption}>Cost lines of RUN-2361, simulated, USD</caption>
                                    <thead>
                                      <tr>
                                        <th scope="col" style={st.columnHead("14%")}>
                                          Line
                                        </th>
                                        <th scope="col" style={st.columnHead("16%")}>
                                          Attempt
                                        </th>
                                        <th scope="col" style={st.columnHead("30%")}>
                                          Part
                                        </th>
                                        <th scope="col" style={st.columnHead("18%", "right")}>
                                          Amount
                                        </th>
                                        <th scope="col" style={st.columnHead("22%")}>
                                          Where it counts
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {(v.lrs ?? []).map((r: Values, i0: number) => (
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
                                          <td className={css.num} style={st.cellRight}>
                                            {r?.d}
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
                                    <div style={st.strong14}>Cost lines of RUN-2361, simulated, USD</div>
                                    <ul style={st.plainList}>
                                      {(v.lrs ?? []).map((r: Values, i0: number) => (
                                        <li key={i0} style={st.item}>
                                          <div style={st.strong}>{r?.a}</div>
                                          <dl style={st.factList}>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Attempt</dt>
                                              <dd className={css.num} style={st.factValue}>
                                                {r?.b}
                                              </dd>
                                            </div>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Part</dt>
                                              <dd className={css.num} style={st.factValue}>
                                                {r?.c}
                                              </dd>
                                            </div>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Amount</dt>
                                              <dd className={css.num} style={st.factValue}>
                                                {r?.d}
                                              </dd>
                                            </div>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Where it counts</dt>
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
                          </>
                        ) : null}
                      </>
                    ) : null}
                    <p style={st.smallMuted}>{v.abT}</p>
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What if a different invoice comes later?</h3>
                      <span style={st.pill}>What if, simulated</span>
                    </div>
                    {v.ivN ? (
                      <>
                        <p style={st.text}>This opens after a completed run is settled.</p>
                        <p style={st.smallMuted}>
                          A later line never changes the quote, the approval or the settlement. It is booked beside them as a separate
                          adjustment.
                        </p>
                        <div style={st.row}>
                          <button type="button" onClick={v.ivGo} style={st.button}>
                            Go to 09:05 and compare invoices
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.ivY ? (
                      <>
                        <div role="group" aria-label="Invoice to compare" style={st.wrap8}>
                          {(v.ivs ?? []).map((o: Values, i0: number) => (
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
                        <p id="iv1523" tabIndex={-1} role="status" style={st.answer}>
                          {v.ivT}
                        </p>
                        {v.ivD ? (
                          <>
                            {v.wide ? (
                              <table className={css.table} style={st.table}>
                                <caption style={st.caption}>Lines that differ, simulated</caption>
                                <thead>
                                  <tr>
                                    <th scope="col" style={st.columnHead("12%")}>
                                      Line
                                    </th>
                                    <th scope="col" style={st.columnHead("16%")}>
                                      Part
                                    </th>
                                    <th scope="col" style={st.columnHead("22%", "right")}>
                                      Our record
                                    </th>
                                    <th scope="col" style={st.columnHead("22%", "right")}>
                                      Invoice
                                    </th>
                                    <th scope="col" style={st.columnHead("28%", "right")}>
                                      Difference
                                    </th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(v.ivR ?? []).map((r: Values, i0: number) => (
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
                                      <td className={css.num} style={st.cellRight}>
                                        {r?.e}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : null}
                            {v.narrow ? (
                              <div style={st.stack8}>
                                <div style={st.strong14}>Lines that differ, simulated</div>
                                <ul style={st.plainList}>
                                  {(v.ivR ?? []).map((r: Values, i0: number) => (
                                    <li key={i0} style={st.item}>
                                      <div style={st.strong}>{r?.a}</div>
                                      <dl style={st.factList}>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>Part</dt>
                                          <dd className={css.num} style={st.factValue}>
                                            {r?.b}
                                          </dd>
                                        </div>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>Our record</dt>
                                          <dd className={css.num} style={st.factValue}>
                                            {r?.c}
                                          </dd>
                                        </div>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>Invoice</dt>
                                          <dd className={css.num} style={st.factValue}>
                                            {r?.d}
                                          </dd>
                                        </div>
                                        <div style={st.factRow}>
                                          <dt style={st.factLabel}>Difference</dt>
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
                        {v.ivF ? (
                          <p style={st.small}>
                            The EUR line cannot be booked on a USD run. It stays open. EUR and USD are never added together.
                          </p>
                        ) : null}
                        {v.bkA ? (
                          <>
                            <div style={st.row}>
                              <button type="button" onClick={v.doBook} style={st.buttonPrimary}>
                                Book the USD differences as adjustments (simulated)
                              </button>
                            </div>
                            <p style={st.tinyMutedText}>
                              A what if at {v.ivAt} UTC. The service books, not the person viewing. Nothing is paid.
                            </p>
                          </>
                        ) : null}
                        {v.mI ? (
                          <p id="mgI1523" tabIndex={-1} role="status" style={st.callout}>
                            {v.mI}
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
                          <div style={st.stack8min}>
                            <h4 style={st.h14}>What stays, and what is added</h4>
                            <dl style={st.factList}>
                              {(v.kept ?? []).map((d: Values, i0: number) => (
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
                            {v.bkY ? (
                              <div style={st.row}>
                                <button type="button" onClick={v.credGo} style={st.button}>
                                  {v.credB}
                                </button>
                              </div>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" aria-disabled="true" aria-describedby="py1523" style={st.buttonHeld}>
                                ⊘ Pay an invoice
                              </button>
                            </div>
                            <p id="py1523" style={st.tinyMuted}>
                              Unavailable. There is no checkout, payment or payout in the pilot. The final cost is a cost, not a bill. The owner decided on 24 Dec 2026 that prices stay private (#1255). No amount is set, and legal has not reviewed this.
                            </p>
                          </div>
                        </div>
                      </>
                    ) : null}
                  </section>
                </>
              ) : null}
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What if four runs ask at the same moment?</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <div role="group" aria-label="Test budget and slots" style={st.wrap8}>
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
                  <p id="rc1523" tabIndex={-1} role="status" style={st.answer}>
                    {v.rcT}
                  </p>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Four test requests, test budgets, simulated USD</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("18%")}>
                            Request
                          </th>
                          <th scope="col" style={st.columnHead("25%", "right")}>
                            Cap
                          </th>
                          <th scope="col" style={st.columnHead("31%")}>
                            Answer
                          </th>
                          <th scope="col" style={st.columnHead("26%", "right")}>
                            Held
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.rrs ?? []).map((r: Values, i0: number) => (
                          <tr key={i0}>
                            <th scope="row" style={st.cellHead}>
                              {r?.a}
                            </th>
                            <td className={css.num} style={st.cellRight}>
                              {r?.b}
                            </td>
                            <td className={css.num} style={st.cell}>
                              <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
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
                      <div style={st.strong14}>Four test requests, test budgets, simulated USD</div>
                      <ul style={st.plainList}>
                        {(v.rrs ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Cap</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Answer</dt>
                                <dd className={css.num} style={st.factValue}>
                                  <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Held</dt>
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
                  <p style={st.smallMuted}>
                    One request is answered after the other: first money, then slot. These budgets are examples, not Northwind’s budget.
                  </p>
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What did one successful result cost?</h3>
                    <span style={st.pill}>Examples, simulated</span>
                  </div>
                  <label style={st.fieldLabel}>
                    Example
                    <select value={v.pr} onChange={v.setPr} id="pr1523" style={st.input}>
                      <option value="zero">Three cancelled test runs</option>
                      <option value="one">RUN-2361 as recorded</option>
                      <option value="fail">RUN-2361 as recorded and one cancelled test run</option>
                      <option value="four">Four runs, one of them cancelled</option>
                      <option value="miss">One cost is missing</option>
                    </select>
                  </label>
                  <p id="po1523" tabIndex={-1} role="status" style={st.answer}>
                    {v.prT}
                  </p>
                  <p style={st.smallMuted}>{v.prP}</p>
                  <p style={st.small}>
                    The rule: the total cost, with failed and cancelled runs, divided by the results that finished successfully. Finished
                    successfully means here that the service took the result receipt. Nobody has reviewed the result.
                  </p>
                  <p style={st.smallMuted}>
                    Without a successful result there is nothing to divide by, so no figure is shown. It is not USD 0.00.
                  </p>
                </section>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Does every institution get its turn?</h3>
                  <span style={st.pill}>Simulated here, rule proposed</span>
                </div>
                <p style={st.text}>Three institutions share two worker slots. The rules are stated before the replay.</p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Set beforehand: the shares</h4>
                    <dl style={st.factList}>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>A, Northwind</dt>
                        <dd className={css.num} style={st.factValue}>
                          Weight 2. Ten jobs of 60 seconds, all at the start
                        </dd>
                      </div>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>Institution B (demo)</dt>
                        <dd className={css.num} style={st.factValue}>
                          Weight 1. Ten jobs of 5 seconds, one every 10 seconds
                        </dd>
                      </div>
                      <div style={st.factRow}>
                        <dt style={st.factLabel}>Institution C (demo)</dt>
                        <dd className={css.num} style={st.factValue}>
                          Weight 1. The same as B, one second later
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Set beforehand: the limits</h4>
                    <ul style={st.bulletList}>
                      <li>Someone who arrives with nothing waiting is served after at most one job of each other institution.</li>
                      <li>While two both wait, their started work divided by weight differs by at most: {v.bds}</li>
                    </ul>
                  </div>
                </div>
                {v.fsN ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.fsGo} style={st.button}>
                      Replay 30 jobs on two slots (simulated)
                    </button>
                  </div>
                ) : null}
                {v.fsY ? (
                  <>
                    <div role="group" aria-label="Order of service" style={st.wrap8}>
                      {(v.fqs ?? []).map((o: Values, i0: number) => (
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
                    <p id="fa1523" tabIndex={-1} role="status" style={st.answer}>
                      {v.faT}
                    </p>
                    <p style={st.smallMuted}>{v.faP}</p>
                    <p style={st.smallMuted}>{v.l1T}</p>
                    <div style={st.stack6}>
                      <div aria-hidden="true" style={st.stack6}>
                        {(v.slots ?? []).map((y: Values, i0: number) => (
                          <div key={i0} style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                            <span style={{ flex: "0 0 44px", fontSize: "12px", color: "var(--mu)" }}>{y?.n}</span>
                            <div
                              style={{
                                position: "relative",
                                flex: "1 1 auto",
                                height: "28px",
                                background: "var(--bg)",
                                border: "1px solid var(--ln)",
                                borderRadius: "4px",
                                overflow: "hidden",
                              }}
                            >
                              {(y?.x ?? []).map((z: Values, i2: number) => (
                                <span
                                  key={i2}
                                  style={{
                                    position: "absolute",
                                    bottom: "0",
                                    left: z?.l,
                                    width: z?.w,
                                    height: z?.h,
                                    boxSizing: "border-box",
                                    borderRight: "1px solid var(--bg)",
                                    background: z?.c,
                                    color: "var(--bg)",
                                    fontSize: "11px",
                                    fontWeight: "700",
                                    lineHeight: "28px",
                                    textAlign: "center",
                                  }}
                                >
                                  {z?.t}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            paddingLeft: "52px",
                            fontSize: "12px",
                            color: "var(--mu)",
                          }}
                        >
                          <span>0 s</span>
                          <span>370 s</span>
                        </div>
                      </div>
                      <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 20px" }}>
                        <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "13px" }}>
                          <span
                            aria-hidden="true"
                            style={{ width: "14px", height: "18px", borderRadius: "2px", background: "var(--prit)" }}
                          />
                          A, tall bar
                        </li>
                        <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "13px" }}>
                          <span
                            aria-hidden="true"
                            style={{ width: "14px", height: "12px", borderRadius: "2px", background: "var(--ok)" }}
                          />
                          B, middle bar
                        </li>
                        <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "13px" }}>
                          <span aria-hidden="true" style={{ width: "14px", height: "7px", borderRadius: "2px", background: "var(--wa)" }} />
                          C, short bar
                        </li>
                      </ul>
                      <p style={st.tinyMutedText}>The drawing shows which job ran in which slot. The table has the waits.</p>
                    </div>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Waiting time in simulated seconds</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("28%")}>
                              Institution
                            </th>
                            <th scope="col" style={st.columnHead("16%", "right")}>
                              Jobs served
                            </th>
                            <th scope="col" style={st.columnHead("20%", "right")}>
                              Half waited at most
                            </th>
                            <th scope="col" style={st.columnHead("20%", "right")}>
                              95% waited at most
                            </th>
                            <th scope="col" style={st.columnHead("16%", "right")}>
                              Longest wait
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.wt ?? []).map((r: Values, i0: number) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Waiting time in simulated seconds</div>
                        <ul style={st.plainList}>
                          {(v.wt ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Jobs served</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Half waited at most</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>95% waited at most</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Longest wait</dt>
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
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Largest difference in started work divided by weight</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("40%")}>
                              Pair
                            </th>
                            <th scope="col" style={st.columnHead("20%")}>
                              Limit
                            </th>
                            <th scope="col" style={st.columnHead("40%")}>
                              Seen in this replay
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.drs ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.b}
                              </td>
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Largest difference in started work divided by weight</div>
                        <ul style={st.plainList}>
                          {(v.drs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Limit</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Seen in this replay</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.c}</span>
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
                <p style={st.smallMuted}>
                  A real screen would show each institution only its own waits. This rule is not connected to the job service yet.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What is not built or not decided?</h3>
                  <span style={st.pill}>Unavailable today</span>
                </div>
                <p style={st.text}>
                  GeFi has no cost sheet, no page that sets a budget and no real prices. The rules shown here are on main as code that was
                  tested on its own. No page and no job uses it yet.
                </p>
                <ul style={st.bulletList}>
                  <li>
                    No job turns its measured use into a cost record. The present check of supplier invoices covers subscriptions, not runs.
                  </li>
                  <li>What a customer pays after a cancellation is not decided (#1233).</li>
                  <li>
                    A cancelled run counts with its measured compute up to the stop. Whether its other cost lines, such as storage, count
                    too is not stated. This page counts every line.
                  </li>
                  <li>A run stops when its measured cost passes the cap. A supplier can still report more later.</li>
                </ul>
                <div style={st.row}>
                  <button type="button" id="mr1523" aria-expanded={v.mrP} onClick={v.mrF} style={st.choice}>
                    {v.mrT}
                  </button>
                </div>
                {v.mrO ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>Who sees this</h4>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Recipients</dt>
                          <dd className={css.num} style={st.factValue}>
                            R. Lindqvist, A. Okafor and M. Haddad. Nobody outside
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Purpose</dt>
                          <dd className={css.num} style={st.factValue}>
                            Deciding on and checking the cost of this run
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Fields</dt>
                          <dd className={css.num} style={st.factValue}>
                            Run, attempt, part and amount. No model result and no ledger line
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Other institutions</dt>
                          <dd className={css.num} style={st.factValue}>
                            Never see each other’s work
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Storage, retention</dt>
                          <dd className={css.num} style={st.factValue}>
                            Place not decided (#1520). Kept for the life of the project plus 90 days, or until a deletion request. Decided by
                            the owner on 23 Dec 2026 (#1257), not built, not reviewed by counsel
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Withdrawal</dt>
                          <dd className={css.num} style={st.factValue}>
                            Not built. An approval cannot be taken back; it only expires
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Receipt</dt>
                          <dd className={css.num} style={st.factValue}>
                            SET-0158 exists in this demo only
                          </dd>
                        </div>
                      </dl>
                    </div>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>Open limits of the code</h4>
                      <ul style={st.bulletList}>
                        <li>One cost line for an attempt is enough to settle. It cannot know that lines are missing.</li>
                        <li>It does not check that the person who approves is not the one who asked.</li>
                        <li>It has no request, refusal or withdrawal of an approval.</li>
                        <li>The budget is one number for the whole organisation and currency, without month or project.</li>
                        <li>Memory has no price. It is not priced, which does not mean free.</li>
                        <li>It checks that a price has evidence, not that the evidence is right.</li>
                        <li>It does not compare the place of the prices, of the data terms and of the work.</li>
                        <li>The fair order trusts the length each job declares. Who owns shared slots is not decided.</li>
                        <li>Costs from two separate suppliers were not tested.</li>
                      </ul>
                    </div>
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1523" style={st.input}>
                  <option value="okafor">A. Okafor, treasurer, owner and budget owner</option>
                  <option value="lindqvist">R. Lindqvist, analyst</option>
                  <option value="haddad">M. Haddad, reviewer</option>
                  <option value="park">J. Park, read-only</option>
                </select>
              </label>
              {v.ok ? (
                <>
                  {v.cdY ? (
                    <label style={st.fieldLabel}>
                      When the run asks for money and a slot
                      <select value={v.cond} onChange={v.setCond} id="cd1523" style={st.input}>
                        <option value="free">Slot free, budget has room</option>
                        <option value="slot">Another run holds the only slot</option>
                        <option value="nobudget">No budget is set</option>
                        <option value="short">Budget one cent too small</option>
                      </select>
                    </label>
                  ) : null}
                  {v.cdN ? <p style={st.smallMuted}>The slot and budget conditions apply only before the money is held.</p> : null}
                </>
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
                  {v.logNone ? <p style={st.smallMuted}>Nothing yet. Steps that change this demo are listed here.</p> : null}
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
                          <strong>Run, quote, times, amounts, cost lines, invoices</strong>
                          <br />
                          quoteId, estimateMinor, maximumMinor, capMinor, expiresAt, reservation, settlement, costEvent
                          <br />
                          <span style={st.muted}>
                            Fictional demo data. All prices are invented. Price list RC-SYN-03 is a synthetic rate card.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Six prices, highest possible, missing price, whole cents, cost per result</strong>
                          <br />
                          RateCard, Quote.lines, costPerResult
                          <br />
                          <span style={st.muted}>
                            #1933, on main since 25 Dec 2026 with #1864, at revision 018c8e758, checked on 24 Dec 2026. Nothing
                            in the running product calls it. This page repeats its rules.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Approval, money and slot together, cost lines, one settlement, invoice check</strong>
                          <br />
                          approve, approveRun, recordCost, settle, compareInvoice
                          <br />
                          <span style={st.muted}>
                            The same pull request. Its database tests for simultaneous requests were read, not run, for this page. The four
                            requests here run one after the other in the browser.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Fair share, weights, limits, waits</strong>
                          <br />
                          weights, fairness bound
                          <br />
                          <span style={st.muted}>
                            The same pull request. Its replay uses the same mix of jobs. It is not connected to the job service.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            Asking for approval, version numbers, part of a cost line, set-up changes, the budget owner asking to cancel
                          </strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed by this board only.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Spending limit of a job, slots of one organisation</strong>
                          <br />
                          spendingMicros, capacity_reserved
                          <br />
                          <span style={st.muted}>
                            On main, a81d26931, checked on 24 Dec 2026 (durable-jobs.ts). The budget rule of #1933 is on main
                            too (spend-cap.ts), but no running job uses it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Supplier invoice check for subscriptions</strong>
                          <br />
                          invoice, refund, usage, payout
                          <br />
                          <span style={st.muted}>
                            On main, a81d26931, checked on 24 Dec 2026 (billing-reconcile.ts). No code writes a usage line from a job.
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
            <h3 style={st.h18}>{v.tN?.h} (simulated)</h3>
          </div>
          <p style={st.lead}>
            In the recorded demo run, A. Okafor approved the cap, attempt 1 was cancelled in start-up and its cost was kept, and attempt 2
            completed. {v.tN?.r} of the cap was released. No payment was made. This is an example. The button resets the demo and opens
            09:05 UTC.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the receipt SET-0158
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
            <h3 style={st.h18}>No quote yet</h3>
          </div>
          <p style={st.lead}>
            RUN-2361 has no quote, so it cannot start. A quote names the estimate, the cap and the expiry before anything runs. This is an
            example. The button resets the demo and shows 14 Dec 2026, 07:55 UTC, as R. Lindqvist, before the first version was made.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the run without a quote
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
            <h3 style={st.h18}>Reading the price list</h3>
          </div>
          <p style={st.lead}>
            The six prices are being read: compute, storage, transfer, coordination, data rights and service fee. No amount is shown until
            all six are there. This is an example. It changes nothing in the demo.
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
            <h3 style={st.h18}>Quote expired</h3>
          </div>
          <p style={st.lead}>
            Version 1 of the quote expired on 14 Dec 2026, 18:00 UTC. Nobody had approved it. The run needs a new version, and that version
            needs its own approval. This is an example. The button resets the demo and shows 15 Dec 2026, 07:55 UTC, as R. Lindqvist, with
            the new version as the next step.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the expired quote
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
            <h3 style={st.h18}>No worker slot was free</h3>
          </div>
          <p style={st.lead}>
            RUN-2361 was approved and started, but another run held the only slot at 08:31 UTC. So no money was held either: the two are
            taken together or not at all. This is an example. The button resets the demo and shows 08:34 UTC, when the slot is free again
            and the service can try once more.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the waiting run
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1523() {
  return <IssueScreen issue={1523} screen={Screen} context={Context} view={View} />;
}
