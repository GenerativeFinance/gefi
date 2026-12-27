"use client";
// #1522 Durable run drawer with retries and cancellation
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1522.mjs";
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
        <p style={st.intro}>{v.h1P}</p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi
            label="Status of RUN-2360"
            value={
              <>
                <span aria-hidden="true">{v.ic} </span>
                {v.k1}
              </>
            }
            note={v.k1s}
          />
          <Kpi label="Attempt that counts" value={v.k2} note={v.k2s} />
          <Kpi label="Deliveries and attempts" value={v.k3} note={v.k3s} />
          <Kpi label="Slot of the project" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.none ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Background runs</h3>
                <span style={st.pill}>Access rule: proposed</span>
              </div>
              <p id="dn1522" tabIndex={-1} role="status" style={st.answerLarge}>
                There is nothing here for you to see.
              </p>
              <p style={st.text}>If you think you should see something, ask the owner of your organisation.</p>
            </section>
          ) : null}
          {v.res ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Which results may I read?</h3>
                <span style={st.pill}>Access rule: proposed</span>
              </div>
              <p id="rs1522" tabIndex={-1} role="status" style={st.answerLarge}>
                {v.rsT}
              </p>
              {v.rsY ? (
                <dl style={st.factList}>
                  {(v.rsL ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              <p style={st.text}>On this page you can read receipts of accepted results, not the status of a run.</p>
            </section>
          ) : null}
          {v.emp ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Is anything running in the background?</h3>
                <span style={st.pill}>Empty example</span>
              </div>
              <p id="em1522" tabIndex={-1} role="status" style={st.answerLarge}>
                No. There are no background runs in Atlas Runway Plan.
              </p>
              <p style={st.text}>
                A run started in the background appears here with its receipt and its stored status. Starting one is not available yet.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.emGo} style={st.buttonPrimary}>
                  Open the page with RUN-2360
                </button>
              </div>
            </section>
          ) : null}
          {v.shut ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Is anything running in the background?</h3>
                <span style={st.pill}>Demo data, not a live job</span>
              </div>
              <p id="cl1522" tabIndex={-1} role="status" style={st.answerLarge}>
                {v.clT}
              </p>
              <p style={st.text}>{v.clP}</p>
              <div style={st.row}>
                <button type="button" onClick={v.openGo} id="op1522" style={st.buttonPrimary}>
                  Open RUN-2360
                </button>
              </div>
              <p style={st.tinyMutedText}>Proposed: the run opens in a drawer over this list. This page shows the drawer opened.</p>
            </section>
          ) : null}
          {v.lost ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Did my launch arrive?</h3>
                <span style={st.pill}>Example of a lost answer</span>
              </div>
              <p id="ls1522" tabIndex={-1} role="status" style={st.answerLarge}>
                It is not known yet. The answer did not come within 5 seconds.
              </p>
              <p style={st.text}>
                You launched RUN-2360 at 10:48:00 UTC. It may or may not have been saved. Send exactly the same request again: if it was
                saved, you get the original receipt and nothing starts twice. Do not change the request, or it is refused.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.lsGo} style={st.buttonPrimary}>
                  Ask again with the same request (simulated)
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is RUN-2360 running, and should I stop it?</h3>
                  <span style={st.pill}>Demo data, not a live job</span>
                </div>
                <p id="hd1522" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.stale ? (
                  <div
                    id="st1522"
                    tabIndex={-1}
                    role="alert"
                    style={{ border: "1px solid var(--wa)", borderRadius: "8px", padding: "12px", fontSize: "14px", lineHeight: "1.5" }}
                  >
                    {v.stT}
                  </div>
                ) : null}
                <ol
                  aria-label="Stop asked against stop proven"
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                    gap: "8px",
                  }}
                >
                  {(v.three ?? []).map((x: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        border: "1px solid var(--ln)",
                        borderTop: `3px solid ${x?.c}`,
                        borderRadius: "8px",
                        padding: "8px 12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "2px",
                      }}
                    >
                      <span style={{ fontSize: "13px", fontWeight: "600" }}>
                        <span aria-hidden="true">{x?.i} </span>
                        {x?.a}
                      </span>
                      <span className={css.num} style={{ fontSize: "13px", color: "var(--mu)" }}>
                        {x?.b}
                      </span>
                    </li>
                  ))}
                </ol>
                <div style={st.row}>
                  {v.askM ? (
                    <button type="button" onClick={v.askGo2} id="ak1522" style={st.buttonPrimary}>
                      Ask to stop
                    </button>
                  ) : null}
                  {v.askL ? (
                    <button type="button" onClick={v.askGo2} id="ak1522" style={st.button}>
                      Ask to stop
                    </button>
                  ) : null}
                  {v.rdM ? (
                    <button type="button" onClick={v.readGo} id="rd1522" style={st.buttonPrimary}>
                      Read again
                    </button>
                  ) : null}
                  {v.rdL ? (
                    <button type="button" onClick={v.readGo} id="rd1522" style={st.button}>
                      Read again
                    </button>
                  ) : null}
                  {v.rcB ? (
                    <span id="rcw">
                      <button type="button" onClick={v.rcF} id="rc1522" aria-expanded={v.rcP} style={st.buttonPrimary}>
                        {v.rcT}
                      </button>
                    </span>
                  ) : null}
                  <button type="button" aria-pressed={v.ssP} onClick={v.ssF} style={st.choice}>
                    {v.ssT}
                  </button>
                  <button type="button" onClick={v.shutGo} style={st.button}>
                    Close the run
                  </button>
                </div>
                {v.cfO ? (
                  <div style={st.boxStrong}>
                    <p
                      id="cf1522"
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
                      Ask to stop RUN-2360?
                    </p>
                    <p style={st.small}>{v.cfT}</p>
                    <div style={st.row}>
                      <button type="button" onClick={v.stopGo} style={st.buttonPrimary}>
                        Yes, ask to stop (simulated)
                      </button>
                      <button type="button" onClick={v.cfX} style={st.button}>
                        Leave it as it is
                      </button>
                    </div>
                  </div>
                ) : null}
                {v.mD ? (
                  <p id="md1522" tabIndex={-1} role="status" style={st.callout}>
                    {v.mD}
                  </p>
                ) : null}
                {v.rcO ? (
                  <div style={st.boxStrong}>
                    <dl style={st.factList}>
                      {(v.rcL ?? []).map((d: Values, i0: number) => (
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
                {v.ssO ? (
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>A second browser, opened without anything from the first</h4>
                    <dl style={st.factList}>
                      {(v.ssL ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p style={st.smallMuted}>{v.ssN}</p>
                  </div>
                ) : null}
                {v.smO ? (
                  <div
                    style={{
                      border: "1px dashed var(--control-border)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                    }}
                  >
                    <div style={st.row}>
                      <p
                        id="sm1522"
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
                        {v.smT}
                      </p>
                      {v.smP ? (
                        <>
                          <button type="button" onClick={v.proofGo} style={st.buttonPrimary}>
                            Proof arrives (simulated)
                          </button>
                          <button type="button" onClick={v.endGo} style={st.button}>
                            Worker reports “stopped” without proof
                          </button>
                        </>
                      ) : null}
                      {v.smE ? (
                        <button type="button" onClick={v.endGo} style={st.buttonPrimary}>
                          Worker closes the run (simulated)
                        </button>
                      ) : null}
                      {v.smW ? (
                        <button type="button" onClick={v.winGo} style={st.button}>
                          Attempt 2 finishes first (simulated)
                        </button>
                      ) : null}
                      {v.smZ ? (
                        <button type="button" onClick={v.zero} style={st.button}>
                          Back to 11:00:00
                        </button>
                      ) : null}
                      {v.smR ? (
                        <button type="button" onClick={v.runGo} style={st.button}>
                          Show the running example
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                <p style={st.tinyMutedText}>{v.rdT}</p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What has happened to this run so far?</h3>
                  <span style={st.pill}>Demo data, not a live job</span>
                </div>
                <p id="tl1522" tabIndex={-1} role="status" style={st.answer}>
                  {v.tlT}
                </p>
                <p style={st.small}>{v.tlP}</p>
                {v.wide ? (
                  <div
                    role="img"
                    aria-label={v.gA}
                    style={{
                      position: "relative",
                      height: "274px",
                      border: "1px solid var(--ln)",
                      borderRadius: "8px",
                      background: "var(--bg)",
                      overflow: "hidden",
                    }}
                  >
                    <div aria-hidden="true" style={{ position: "absolute", left: "12px", right: "12px", top: "0", bottom: "0" }}>
                      <div
                        style={{
                          position: "absolute",
                          left: v.nowL,
                          top: "8px",
                          bottom: "26px",
                          width: "0",
                          borderLeft: "2px solid var(--tx)",
                        }}
                      />
                      {(v.gB ?? []).map((x: Values, i0: number) => (
                        <div
                          key={i0}
                          className={css.num}
                          style={{
                            position: "absolute",
                            boxSizing: "border-box",
                            left: x?.l,
                            top: x?.y,
                            width: x?.w,
                            height: "26px",
                            border: x?.b,
                            borderRadius: "4px",
                            background: x?.f,
                            color: x?.c,
                            fontSize: "12px",
                            fontWeight: "600",
                            lineHeight: "22px",
                            padding: "0 6px",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                          }}
                        >
                          {x?.t}
                        </div>
                      ))}
                      {(v.gM ?? []).map((x: Values, i0: number) => (
                        <span
                          key={i0}
                          style={{
                            position: "absolute",
                            boxSizing: "border-box",
                            left: x?.l,
                            top: x?.y,
                            width: "11px",
                            height: "11px",
                            marginLeft: "-5px",
                            borderRadius: x?.r,
                            background: x?.f,
                            border: `2px solid ${x?.c}`,
                          }}
                        />
                      ))}
                      {(v.gT ?? []).map((x: Values, i0: number) => (
                        <span
                          key={i0}
                          className={css.num}
                          style={{
                            position: "absolute",
                            left: x?.l,
                            top: x?.y,
                            transform: x?.tr,
                            fontSize: "12px",
                            lineHeight: "16px",
                            whiteSpace: "nowrap",
                            color: x?.c,
                            background: "var(--bg)",
                          }}
                        >
                          {x?.a}
                        </span>
                      ))}
                      {(v.gX ?? []).map((x: Values, i0: number) => (
                        <span
                          key={i0}
                          className={css.num}
                          style={{
                            position: "absolute",
                            left: x?.l,
                            top: "253px",
                            transform: "translateX(-50%)",
                            fontSize: "12px",
                            lineHeight: "16px",
                            color: "var(--mu)",
                          }}
                        >
                          {x?.t}
                        </span>
                      ))}
                    </div>
                    <span
                      aria-hidden="true"
                      style={{ position: "absolute", left: "0", right: "0", top: "68px", height: "1px", background: "var(--ln)" }}
                    />
                    <span
                      aria-hidden="true"
                      style={{ position: "absolute", left: "0", right: "0", top: "126px", height: "1px", background: "var(--ln)" }}
                    />
                    <span
                      aria-hidden="true"
                      style={{ position: "absolute", left: "0", right: "0", top: "248px", height: "1px", background: "var(--ln)" }}
                    />
                  </div>
                ) : null}
                {v.narrow ? (
                  <ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "10px" }}>
                    {(v.mom ?? []).map((x: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderLeft: "3px solid var(--prit)",
                          paddingLeft: "10px",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <strong className={css.num} style={{ display: "block" }}>
                          {x?.a}
                        </strong>
                        {x?.b}
                      </li>
                    ))}
                  </ol>
                ) : null}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", alignItems: "center" }}>
                  <button type="button" aria-pressed={v.hiP} onClick={v.hiF} style={st.choice}>
                    {v.hiT}
                  </button>
                  <div style={{ flex: "1 1 260px", minWidth: "0" }}>
                    <p style={st.tinyMutedText}>
                      A delivery means a message arrived. An attempt means work was started. A repeated delivery starts nothing.
                    </p>
                  </div>
                </div>
                {v.hiO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.hiC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("14%")}>
                              Time, UTC
                            </th>
                            <th scope="col" style={st.columnHead("16%")}>
                              Record
                            </th>
                            <th scope="col" style={st.columnHead("34%")}>
                              What happened
                            </th>
                            <th scope="col" style={st.columnHead("36%")}>
                              Meaning
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.HI ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.n}
                              </td>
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
                        <div style={st.strong14}>{v.hiC}</div>
                        <ul style={st.plainList}>
                          {(v.HI ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Record</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.n}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>What happened</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Meaning</dt>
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
                    <p style={st.tinyMutedText}>
                      The product would store the entries, but not a list of deliveries and not the name of the person who asked for a stop.
                      Showing them is proposed.
                    </p>
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What happens if I stop it?</h3>
                  <span style={st.pill}>Simulated here, not in the product</span>
                </div>
                <p style={st.small}>
                  It depends on what is recorded first: the result as accepted, or your stop request. Choose an order to see each step.
                  Looking changes nothing above. Every step after 11:00:00 is simulated.
                </p>
                <div role="group" aria-label="Order of events" style={st.wrap8}>
                  {(v.ords ?? []).map((o: Values, i0: number) => (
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
                  id="or1522"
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
                  {v.oS}
                </p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.oC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("13%")}>
                          Time, UTC
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          Step
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          Answer
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Status after it
                        </th>
                        <th scope="col" style={st.columnHead("17%")}>
                          Slot in use
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.oR ?? []).map((r: Values, i0: number) => (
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
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>{v.oC}</div>
                    <ul style={st.plainList}>
                      {(v.oR ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Step</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Answer</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Status after it</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Slot in use</dt>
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
                <div style={st.row}>
                  <button type="button" onClick={v.loadO} style={st.button}>
                    Load this order on the page (simulated)
                  </button>
                  {v.osB ? (
                    <button type="button" aria-pressed={v.osP} onClick={v.osF} style={st.choice}>
                      {v.osT}
                    </button>
                  ) : null}
                </div>
                {v.osO ? <p style={st.tinyMutedText}>TJ-21 is a test job that needs the same slot.</p> : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What if I launch it again because the answer got lost?</h3>
                  <span style={st.pill}>Tested code, simulated here</span>
                </div>
                <p id="la1522" tabIndex={-1} role="status" style={st.answer}>
                  {v.laT}
                </p>
                <p style={st.small}>
                  The repeat key marks a request, so that sending it again is recognised. Change a value to see what is refused.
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
                    Limit of the whole run
                    <select value={v.lim} onChange={v.setLim} id="ql1522" style={st.input}>
                      <option value="20">20 minutes, as sent</option>
                      <option value="30">30 minutes</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Assumptions
                    <select value={v.asm} onChange={v.setAsm} id="qa1522" style={st.input}>
                      <option value="v4">ASM-0007 v4, as sent</option>
                      <option value="v3">ASM-0007 v3</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Repeat key
                    <select value={v.key} onChange={v.setKey} id="qk1522" style={st.input}>
                      <option value="same">The same key</option>
                      <option value="new">A new key, same receipt</option>
                    </select>
                  </label>
                </div>
                <p style={st.tinyMutedText}>{v.fpT}</p>
                {v.qN ? <p style={st.small}>{v.qT}</p> : null}
                <div style={st.row}>
                  {v.qL ? (
                    <button type="button" onClick={v.askGo} style={st.buttonPrimary}>
                      Ask again (simulated)
                    </button>
                  ) : null}
                  {v.qC ? (
                    <button type="button" onClick={v.qGo} style={st.button}>
                      Continue as R. Lindqvist (demo)
                    </button>
                  ) : null}
                  <button type="button" aria-pressed={v.orP} onClick={v.orF} style={st.choice}>
                    {v.orT}
                  </button>
                </div>
                {v.mQ ? (
                  <p id="mq1522" tabIndex={-1} role="status" style={st.callout}>
                    {v.mQ}
                  </p>
                ) : null}
                {v.orO ? (
                  <div style={st.boxStrong}>
                    <dl style={st.factList}>
                      {(v.rL ?? []).map((d: Values, i0: number) => (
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
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Can an old attempt still change the result?</h3>
                  <span style={st.pill}>Tested code, simulated here</span>
                </div>
                <p id="tr1522" tabIndex={-1} role="status" style={st.answer}>
                  {v.trT}
                </p>
                <p style={st.small}>{v.trP}</p>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.taP} onClick={v.taF} style={st.choice}>
                    {v.taT}
                  </button>
                </div>
                {v.taO ? (
                  <>
                    <p style={st.smallMuted}>
                      Each time the work changes hands, the worker number goes up. Attempt 1 had number 1 and attempt 2 has number 3.
                    </p>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Tries against the record as it stood at 11:00:00</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("31%")}>
                              Try
                            </th>
                            <th scope="col" style={st.columnHead("11%")}>
                              Time, UTC
                            </th>
                            <th scope="col" style={st.columnHead("37%")}>
                              Answer
                            </th>
                            <th scope="col" style={st.columnHead("21%")}>
                              The run after it
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.tr ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Tries against the record as it stood at 11:00:00</div>
                        <ul style={st.plainList}>
                          {(v.tr ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Time, UTC</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Answer</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>The run after it</dt>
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
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Does it hold with many jobs and at every moment?</h3>
                  <span style={st.pill}>Simulated here, not in the product</span>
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
                    <h4 style={st.h14}>Ten jobs, sent and delivered many times</h4>
                    <div role="group" aria-label="Deliveries of each message" style={st.wrap8}>
                      {(v.pers ?? []).map((o: Values, i0: number) => (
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
                    <p id="te1522" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.teT}
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.teP} onClick={v.teF} style={st.choice}>
                        {v.teB}
                      </button>
                    </div>
                    {v.teO ? (
                      <dl style={st.factList}>
                        {(v.teL ?? []).map((d: Values, i0: number) => (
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
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>A stop request at every step</h4>
                    <p id="pa1522" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.paT}
                    </p>
                    <p style={st.small}>{v.paP}</p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.paX} onClick={v.paF} style={st.choice}>
                        {v.paB}
                      </button>
                    </div>
                  </div>
                </div>
                {v.paO ? (
                  <>
                    <p style={st.smallMuted}>
                      Both at the very same moment cannot be tried on this page. The recorded test of the code did try it.
                    </p>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>How each case ends</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("36%")}>
                              Worker step
                            </th>
                            <th scope="col" style={st.columnHead("32%")}>
                              Stop asked just before it
                            </th>
                            <th scope="col" style={st.columnHead("32%")}>
                              Stop asked just after it
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.PTAB ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>How each case ends</div>
                        <ul style={st.plainList}>
                          {(v.PTAB ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Stop asked just before it</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Stop asked just after it</dt>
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
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What happens to a message that does not get through?</h3>
                  <span style={st.pill}>Tested code, simulated here</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>One group of messages</h4>
                    <p style={st.small}>{v.baT}</p>
                    <label style={st.fieldLabel}>
                      Deliveries that fail in a row
                      <select value={v.flt} onChange={v.setFlt} id="fl1522" style={st.input}>
                        <option value="0">0</option>
                        <option value="1">1</option>
                        <option value="2">2</option>
                        <option value="3">3</option>
                        <option value="4">4</option>
                        <option value="5">5</option>
                      </select>
                    </label>
                    <p
                      id="fk1522"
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
                      {v.flT}
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.anP} onClick={v.anF} style={st.choice}>
                        {v.anT}
                      </button>
                    </div>
                    {v.anO ? (
                      <>
                        <p style={st.smallMuted}>The five test messages: claimed, slot in use, repeat, not reachable, refused.</p>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Six possible answers to a delivery</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("25%")}>
                                  Answer
                                </th>
                                <th scope="col" style={st.columnHead("43%")}>
                                  Reason
                                </th>
                                <th scope="col" style={st.columnHead("32%")}>
                                  The message then
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.ANSW ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Six possible answers to a delivery</div>
                            <ul style={st.plainList}>
                              {(v.ANSW ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Reason</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>The message then</dt>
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
                  </div>
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>{v.pkT}</h4>
                    <p style={st.small}>{v.pkP}</p>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h11522" style={st.buttonHeld}>
                        ⊘ Send TJ-30 again
                      </button>
                    </div>
                    <p id="h11522" style={st.tinyMuted}>
                      Unavailable. No such list is in use yet, and sending again needs an approval that cannot be given here.
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.ckP} onClick={v.ckF} style={st.choice}>
                        {v.ckT}
                      </button>
                    </div>
                    {v.ckO ? (
                      <>
                        <p style={st.smallMuted}>Before it could be sent again, these are checked in this order:</p>
                        <ul style={st.bulletList}>
                          <li>The person may approve it. Here only A. Okafor could.</li>
                          <li>The job is still waiting for this message.</li>
                          <li>The deadline of 15 minutes has passed.</li>
                          <li>The rules still allow the job.</li>
                          <li>Attempts, time and use limit are not used up. This is not the budget in USD.</li>
                          <li>
                            The waiting messages and the undelivered list are in the same region. This rule is on main as tested
                            code and not connected to any real list.
                          </li>
                        </ul>
                        <label style={st.fieldLabel}>
                          Try the checks
                          <select value={v.rdc} onChange={v.setRdc} id="rd21522" style={st.input}>
                            <option value="ok">A. Okafor, now</option>
                            <option value="who">R. Lindqvist asks</option>
                            <option value="early">One second before the deadline</option>
                            <option value="rules">The rules no longer allow it</option>
                            <option value="limits">The limits are used up</option>
                            <option value="region">The two lists are in different regions</option>
                          </select>
                        </label>
                        <p
                          id="rk1522"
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
                          {v.rdcT}
                        </p>
                      </>
                    ) : null}
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Who can see and stop this run?</h3>
                  <span style={st.pill}>Rights: demo; rule proposed</span>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.wtC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("31%")}>
                          Person
                        </th>
                        <th scope="col" style={st.columnHead("21%")}>
                          Status and history
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          Ask to stop
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          Accepted result receipt
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.WT ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>{v.wtC}</div>
                    <ul style={st.plainList}>
                      {(v.WT ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Status and history</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Ask to stop</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Accepted result receipt</dt>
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
                  Access that has ended counts from the next opening, stop request or worker step. A stop request is then answered as “not
                  found”. The message that travels holds only a demo fingerprint: no name, project or figure. It goes to the worker service
                  only and can be claimed for 15 minutes at most. The content of a message that was not delivered is kept for 30 days and
                  then deleted. The record of the delivery stays. Neither step is built. Region: US (demo), not proven.
                </p>
                <div style={st.stack6min}>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="h21522" style={st.buttonHeld}>
                      ⊘ Start a background run
                    </button>
                  </div>
                  <p id="h21522" style={st.tinyMuted}>
                    Unavailable. The product has no way yet for people to start, open or stop a background run, and no hosted message list.
                  </p>
                </div>
              </section>
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1522" style={st.input}>
                  <option value="L">R. Lindqvist, analyst</option>
                  <option value="O">A. Okafor, treasurer and owner</option>
                  <option value="H">M. Haddad, reviewer</option>
                  <option value="V">Demo viewer (no name)</option>
                  <option value="P">J. Park, read-only</option>
                </select>
              </label>
              {v.acB ? (
                <div style={st.row}>
                  <button type="button" onClick={v.acF} id="ac1522" style={st.button}>
                    {v.acT}
                  </button>
                </div>
              ) : null}
              {v.full ? (
                <label style={st.fieldLabel}>
                  Load an example
                  <select value={v.exv} onChange={v.setEx} id="ex1522" style={st.input}>
                    <option value="">Choose an example</option>
                    <option value="run">Running, attempt 2</option>
                    <option value="wait">Still waiting</option>
                    <option value="done">Completed</option>
                    <option value="lost">Answer lost, as R. Lindqvist</option>
                  </select>
                </label>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.full ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? (
                    <p style={st.smallMuted}>
                      Nothing yet. Stop requests, repeated requests, simulated steps, loaded examples and changes of access are listed here.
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
                          <strong>Status, attempt, worker number, worker period, entries</strong>
                          <br />
                          stage, attempt, fence, lease; job events
                          <br />
                          <span style={st.muted}>
                            Stored jobs are on main in the database code (#84, closed). No page or address for people uses them. The words
                            Stopping and Stopped stand for cancel_requested and canceled. Checked on 24 Dec 2026 at a81d26931.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Same receipt, conflict, message, deadline, six answers, sending again</strong>
                          <br />
                          jobReceipt, idempotency_conflict, dispatch event
                          <br />
                          <span style={st.muted}>
                            #1922, on main since 25 Dec 2026 with #1864, at revision 018c8e758, checked on 24 Dec 2026. Tested
                            on its own. Nothing in the running product calls it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Result file and accepted result</strong>
                          <br />
                          output store
                          <br />
                          <span style={st.muted}>
                            #1924, on main with #1864. Tested on its own. Nothing in the running product calls it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Same region for both lists</strong>
                          <br />
                          processing location rule
                          <br />
                          <span style={st.muted}>#1925, on main with #1864. Tested on its own. No job uses it.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Ten jobs and pause points</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>
                            Calculated on this page with a copy of the rules. The recorded test of 23 Dec 2026 gives the same totals for ten
                            jobs: 200 deliveries, 10 attempts, 10 accepted results. It also ran both orders at the same moment.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Deliveries, the name on a stop request, the proof TR-0381, the second browser</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Proposed on this page only. The code answers deliveries but keeps no list. It asks a supervisor one
                            yes or no question about the stop. A supervisor is on main since 25 Dec 2026 (#2012), but it is not
                            connected to jobs, and #1521 is still open.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Rights</strong>
                          <br />
                          jobs:write, jobs:recover, runs:read
                          <br />
                          <span style={st.muted}>
                            The names of the rights are in the code. Who holds them is demo data. In the code, opening a job needs the same
                            right as starting one.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Demo fingerprint</strong>
                          <br />
                          request digest
                          <br />
                          <span style={st.muted}>A short label worked out on this page. It is not a security seal.</span>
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
            <h3 style={st.h18}>{v.nxH}</h3>
          </div>
          <p style={st.lead}>{v.nxP}</p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              {v.nxB}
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
            <h3 style={st.h18}>No background runs in Atlas Runway Plan</h3>
          </div>
          <p style={st.lead}>
            A run started in the background would appear here with its receipt and its stored status. Starting one is not available yet.
            This is an example. The button resets the demo and loads it.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the empty page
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
            <h3 style={st.h18}>Reading the stored record</h3>
          </div>
          <p style={st.lead}>
            The status, the attempts and the deliveries are being read. The copy in your browser is not shown while this loads, because it
            may be old.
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
            <h3 style={st.h18}>{v.dnH}</h3>
          </div>
          <p style={st.lead}>{v.dnP}</p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimary}>
              {v.dnB}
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
            <h3 style={st.h18}>{v.stH}</h3>
          </div>
          <p style={st.lead}>
            {v.stP} This is an example. The button resets the demo and loads it. In it the run finished at 11:00:14 while the page stayed
            open.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the page with an old reading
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
            <h3 style={st.h18}>Your launch got no answer</h3>
          </div>
          <p style={st.lead}>
            The page stops waiting after 5 seconds, so it cannot tell whether the run was saved. Send the same request again: you get the
            original receipt JR-0381, and no second run starts. A changed request is refused. This is an example. The button resets the demo
            and loads it.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Go to the lost answer
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1522() {
  return <IssueScreen issue={1522} screen={Screen} context={Context} view={View} />;
}
