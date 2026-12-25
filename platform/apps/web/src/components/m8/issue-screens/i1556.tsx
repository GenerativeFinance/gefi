"use client";
// #1556 Financial error correction case and impact trace
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1556.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdQ ? <> · PRJ-017 Field Services Budget (demo)</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>Governance / Corrections{v.crT}</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <p style={st.intro}>{v.h1P}</p>
      </div>
      {v.is?.primary && v.see ? (
        <div style={st.kpiGrid}>
          <Kpi label="Records affected" value={v.k1} note={v.k1s} />
          <Kpi label="Budget left, USD" value={v.k2} note={v.k2s} />
          <Kpi label="Unresolved copies" value={v.k3} note={v.k3s} />
          <Kpi label="Time to containment" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.see ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which decisions used the wrong figure, and are they contained?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="out1556" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <p style={st.text}>{v.hW}</p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>
                      What each one told its reader, USD. The advice then was “Release phase 2: budget remains”.
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("30%")}>
                          Record
                        </th>
                        <th scope="col" style={st.columnHead("24%")}>
                          What it said
                        </th>
                        <th scope="col" style={st.columnHead("20%")}>
                          Correct figure
                        </th>
                        <th scope="col" style={st.columnHead("26%")}>
                          Where it stands
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.dec ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>
                      What each one told its reader, USD. The advice then was “Release phase 2: budget remains”.
                    </div>
                    <ul style={st.plainList}>
                      {(v.dec ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What it said</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Correct figure</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Where it stands</dt>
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
                <p id="ver1556" tabIndex={-1} role="status" style={st.answer}>
                  Can COR-0009 close? {v.vT}
                </p>
                <div style={st.row}>
                  {v.nxB ? (
                    <button type="button" onClick={v.nxGo} style={st.buttonPrimary}>
                      {v.nxL}
                    </button>
                  ) : null}
                  <div style={{ flex: "1 1 260px", minWidth: "0" }}>
                    <p style={st.text}>{v.nx}</p>
                    <p style={st.tinyMutedText}>You are {v.whoN}. Change the person under Demo conditions.</p>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>How the wrong figure travelled</h3>
                  <span style={st.pill}>Simulated here; links not stored in GeFi</span>
                </div>
                <p id="tr1556" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.trT}
                </p>
                {v.trOk ? (
                  <>
                    {v.wide ? (
                      <div style={{ display: "flex", flexDirection: "row", gap: "10px", alignItems: "stretch" }}>
                        <div
                          style={{
                            flex: "1 1 0",
                            minWidth: "0",
                            border: "1px solid var(--control-border)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                            <span style={st.strong14}>{v.n1?.id}</span>
                            <span
                              style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: v.n1?.c, overflowWrap: "anywhere" }}
                            >
                              {v.n1?.st}
                            </span>
                          </span>
                          <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{v.n1?.k}</span>
                        </div>
                        <span
                          aria-hidden="true"
                          style={{ flex: "none", alignSelf: "center", fontSize: "18px", lineHeight: "1", color: "var(--mu)" }}
                        >
                          →
                        </span>
                        <div
                          style={{
                            flex: "1 1 0",
                            minWidth: "0",
                            border: "1px solid var(--control-border)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                            <span style={st.strong14}>{v.n2?.id}</span>
                            <span
                              style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: v.n2?.c, overflowWrap: "anywhere" }}
                            >
                              {v.n2?.st}
                            </span>
                          </span>
                          <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{v.n2?.k}</span>
                        </div>
                        <span
                          aria-hidden="true"
                          style={{ flex: "none", alignSelf: "center", fontSize: "18px", lineHeight: "1", color: "var(--mu)" }}
                        >
                          →
                        </span>
                        <div
                          style={{
                            flex: "1 1 0",
                            minWidth: "0",
                            border: "1px solid var(--control-border)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                            <span style={st.strong14}>{v.n3?.id}</span>
                            <span
                              style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: v.n3?.c, overflowWrap: "anywhere" }}
                            >
                              {v.n3?.st}
                            </span>
                          </span>
                          <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{v.n3?.k}</span>
                        </div>
                      </div>
                    ) : null}
                    {v.narrow ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "10px", alignItems: "stretch" }}>
                        <div
                          style={{
                            flex: "1 1 0",
                            minWidth: "0",
                            border: "1px solid var(--control-border)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                            <span style={st.strong14}>{v.n1?.id}</span>
                            <span
                              style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: v.n1?.c, overflowWrap: "anywhere" }}
                            >
                              {v.n1?.st}
                            </span>
                          </span>
                          <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{v.n1?.k}</span>
                        </div>
                        <span
                          aria-hidden="true"
                          style={{ flex: "none", alignSelf: "center", fontSize: "18px", lineHeight: "1", color: "var(--mu)" }}
                        >
                          ↓
                        </span>
                        <div
                          style={{
                            flex: "1 1 0",
                            minWidth: "0",
                            border: "1px solid var(--control-border)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                            <span style={st.strong14}>{v.n2?.id}</span>
                            <span
                              style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: v.n2?.c, overflowWrap: "anywhere" }}
                            >
                              {v.n2?.st}
                            </span>
                          </span>
                          <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{v.n2?.k}</span>
                        </div>
                        <span
                          aria-hidden="true"
                          style={{ flex: "none", alignSelf: "center", fontSize: "18px", lineHeight: "1", color: "var(--mu)" }}
                        >
                          ↓
                        </span>
                        <div
                          style={{
                            flex: "1 1 0",
                            minWidth: "0",
                            border: "1px solid var(--control-border)",
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                            <span style={st.strong14}>{v.n3?.id}</span>
                            <span
                              style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: v.n3?.c, overflowWrap: "anywhere" }}
                            >
                              {v.n3?.st}
                            </span>
                          </span>
                          <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{v.n3?.k}</span>
                        </div>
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
                      {(v.lanes ?? []).map((l: Values, i0: number) => (
                        <div key={i0} style={st.stack8min}>
                          <div
                            style={{
                              flex: "none",
                              minWidth: "0",
                              border: "1px solid var(--control-border)",
                              borderRadius: "8px",
                              padding: "10px 12px",
                              display: "flex",
                              flexDirection: "column",
                              gap: "2px",
                            }}
                          >
                            <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                              <span style={st.strong14}>{l?.n?.id}</span>
                              <span
                                style={{ fontSize: "13px", lineHeight: "1.5", fontWeight: "600", color: l?.n?.c, overflowWrap: "anywhere" }}
                              >
                                {l?.n?.st}
                              </span>
                            </span>
                            <span style={{ fontSize: "12px", lineHeight: "1.4", color: "var(--mu)" }}>{l?.n?.k}</span>
                          </div>
                          {l?.has ? (
                            <ul
                              style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}
                            >
                              {(l?.kids ?? []).map((x: Values, i2: number) => (
                                <li
                                  key={i2}
                                  style={{
                                    display: "flex",
                                    flexWrap: "wrap",
                                    justifyContent: "space-between",
                                    gap: "0 12px",
                                    borderLeft: "2px solid var(--control-border)",
                                    padding: "4px 0 4px 10px",
                                    fontSize: "13px",
                                    lineHeight: "1.45",
                                  }}
                                >
                                  <span style={{ minWidth: "0" }}>
                                    <strong>{x?.id}</strong> {x?.k}
                                  </span>
                                  <span style={{ fontWeight: "600", color: x?.c }}>{x?.st}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
                <p style={st.smallMuted}>{v.trP} Not affected: the control project PRJ-019, RPT-0042 and RPT-0039.</p>
                {v.fixB ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.fixGo} style={st.buttonPrimary}>
                      Repair the links
                    </button>
                  </div>
                ) : null}
                {v.lateB ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.lateGo} style={st.buttonPrimary}>
                      Put RPT-0048 on hold
                    </button>
                  </div>
                ) : null}
                {v.mB ? (
                  <p id="mB1556" tabIndex={-1} role="status" style={st.callout}>
                    {v.mB}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" aria-pressed={v.clP} onClick={v.clF} style={st.choice}>
                    Did each record use the wrong figure? {v.clT}
                  </button>
                  <button type="button" aria-pressed={v.wsP} onClick={v.wsF} style={st.choice}>
                    Not affected, and other starting points: {v.wsT}
                  </button>
                </div>
                {v.wsO ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>Why these are not affected</h4>
                      <ul style={st.bulletList}>
                        {(v.safe ?? []).map((r: Values, i0: number) => (
                          <li key={i0} className={css.num} style={st.anywhere}>
                            {r?.t}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>Trace something else (what-if)</h4>
                      <label style={st.fieldLabel}>
                        Start from
                        <select value={v.wo} onChange={v.setWo} id="wo1556" style={st.input}>
                          <option value="DS-044">DS-044, the payroll file in this case</option>
                          <option value="MDL-0021">MDL-0021, the method, if it were at fault</option>
                          <option value="DS-030">DS-030, the file of the control project</option>
                          <option value="ASM">ASM-0007 v3, assumptions revised later</option>
                          <option value="RPT-0039">RPT-0039, a report nothing is built on</option>
                        </select>
                      </label>
                      <p
                        id="wr1556"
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
                        {v.woT}
                      </p>
                    </div>
                  </div>
                ) : null}
                {v.clO ? (
                  <div style={st.stack12min}>
                    <p style={st.smallMuted}>M. Haddad answers yes or no for each record.</p>
                    {v.live ? (
                      <>
                        <label style={st.fieldStack}>
                          Reason (needed for an answer that differs from the proposal)
                          <textarea
                            id="cy1556"
                            rows={2}
                            maxLength={2000}
                            value={v.cy}
                            onChange={v.setCy}
                            aria-invalid={v.inv?.eCy}
                            aria-describedby="e-cy1556"
                            style={st.textarea}
                          />
                        </label>
                        {v.eCy ? (
                          <p role="alert" id="e-cy1556" style={st.fieldError}>
                            {v.eCy}
                          </p>
                        ) : null}
                      </>
                    ) : null}
                    {v.clB ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.clAll} style={st.buttonPrimary}>
                          Record the proposed answer for {v.clN}
                        </button>
                      </div>
                    ) : null}
                    {v.mC ? (
                      <p id="mC1556" tabIndex={-1} role="status" style={st.callout}>
                        {v.mC}
                      </p>
                    ) : null}
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Use of the wrong figure, record by record</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("14%")}>
                              Record
                            </th>
                            <th scope="col" style={st.columnHead("30%")}>
                              Proposed answer and reason
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              Recorded answer
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              Your answer
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.cls ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.id}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.p}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.a}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.live ? (
                                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                                    <button type="button" onClick={r?.yes} aria-label={`Yes, ${r?.id} used it`} style={st.button}>
                                      Yes
                                    </button>
                                    {r?.nb ? (
                                      <button type="button" onClick={r?.no} aria-label={`No, ${r?.id} did not use it`} style={st.button}>
                                        No
                                      </button>
                                    ) : null}
                                  </div>
                                ) : null}
                                {r?.ob ? <p style={st.tinyMutedText}>Only yes is possible: this run read the file.</p> : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Use of the wrong figure, record by record</div>
                        <ul style={st.plainList}>
                          {(v.cls ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.id}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Proposed answer and reason</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.p}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Recorded answer</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.a}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Your answer</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.live ? (
                                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                                        <button type="button" onClick={r?.yes} aria-label={`Yes, ${r?.id} used it`} style={st.button}>
                                          Yes
                                        </button>
                                        {r?.nb ? (
                                          <button
                                            type="button"
                                            onClick={r?.no}
                                            aria-label={`No, ${r?.id} did not use it`}
                                            style={st.button}
                                          >
                                            No
                                          </button>
                                        ) : null}
                                      </div>
                                    ) : null}
                                    {r?.ob ? <p style={st.tinyMutedText}>Only yes is possible: this run read the file.</p> : null}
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
                {v.hasA ? (
                  <ul style={st.plainList}>
                    {(v.limA ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderLeft: "3px solid var(--wa)",
                          paddingLeft: "10px",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {r?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Before and after</h3>
                  <span style={st.pill}>Recorded demo data</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "flex-start" }}>
                  <div style={{ flex: "3 1 560px", minWidth: "0", maxWidth: "100%" }}>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Field Services Budget, 30 Nov 2026, USD</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("31%")}>
                              Figure
                            </th>
                            <th scope="col" style={st.columnHead("22%", "right")}>
                              As issued
                            </th>
                            <th scope="col" style={st.columnHead("23%", "right")}>
                              Corrected
                            </th>
                            <th scope="col" style={st.columnHead("24%", "right")}>
                              Change
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.figs ?? []).map((r: Values, i0: number) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Field Services Budget, 30 Nov 2026, USD</div>
                        <ul style={st.plainList}>
                          {(v.figs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>As issued</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Corrected</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Change</dt>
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
                  <div style={{ flex: "2 1 280px", minWidth: "0", maxWidth: "100%" }}>
                    <div style={st.stack8min}>
                      <h4 style={st.h14}>The decision that rests on it</h4>
                      <p style={st.text}>Before (RUN-2330): {v.d0}</p>
                      <p style={st.text}>After (RUN-2331): {v.d1}</p>
                      <p style={st.smallMuted}>{v.ledT}</p>
                    </div>
                  </div>
                </div>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.tlP} onClick={v.tlF} style={st.choice}>
                    Show the file lines and a chart: {v.tlT}
                  </button>
                </div>
                {v.tlO ? (
                  <div style={st.stack12min}>
                    <div role="img" aria-label={v.barAlt} style={st.stack8}>
                      {(v.bars ?? []).map((b: Values, i0: number) => (
                        <div
                          key={i0}
                          aria-hidden="true"
                          style={{
                            display: "grid",
                            gridTemplateColumns: "minmax(0, 1fr) auto",
                            gap: "2px 12px",
                            fontSize: "13px",
                            lineHeight: "1.4",
                          }}
                        >
                          <span>{b?.t}</span>
                          <span className={css.num} style={{ fontWeight: "600" }}>
                            {b?.v}
                          </span>
                          <span
                            style={{
                              gridColumn: "1 / -1",
                              position: "relative",
                              height: "14px",
                              borderRadius: "3px",
                              background: "var(--s2)",
                              overflow: "hidden",
                            }}
                          >
                            <span style={{ display: "block", height: "14px", width: b?.w, background: b?.c }} />
                            <span
                              style={{ position: "absolute", top: "0", bottom: "0", left: v.bl, width: "2px", background: "var(--tx)" }}
                            />
                          </span>
                        </div>
                      ))}
                      <span aria-hidden="true" style={st.tinyNote}>
                        The upright line is the budget, USD 380,000.00.
                      </span>
                    </div>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Contractor payroll in file DS-044</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("18%")}>
                              Month
                            </th>
                            <th scope="col" style={st.columnHead("22%", "right")}>
                              In the file, USD thousands
                            </th>
                            <th scope="col" style={st.columnHead("18%", "right")}>
                              Read as USD
                            </th>
                            <th scope="col" style={st.columnHead("21%", "right")}>
                              Correct, USD
                            </th>
                            <th scope="col" style={st.columnHead("21%", "right")}>
                              Change
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.lines ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Contractor payroll in file DS-044</div>
                        <ul style={st.plainList}>
                          {(v.lines ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>In the file, USD thousands</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Read as USD</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Correct, USD</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Change</dt>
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
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Corrections and independent approval</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="co1556" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.coT}
                </p>
                <p style={st.smallMuted}>
                  Prepared by R. Lindqvist, so someone else must approve. RUN-2331 comes first, because the reports rest on it. Re-review:
                  REV-0141. Reason: {v.whyC}
                </p>
                <ul style={st.plainList}>
                  {(v.cors ?? []).map((v_0: Values, i0: number) => (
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
                            {(v_0?.f ?? []).map((d: Values, i2: number) => (
                              <div key={i2} style={st.factRow}>
                                <dt style={st.factLabel}>{d?.k}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {d?.v}
                                </dd>
                              </div>
                            ))}
                          </dl>
                          {v_0?.can ? (
                            <>
                              <label style={st.fieldLabel}>
                                Reason for returning it
                                <input
                                  type="text"
                                  id={v_0?.fid}
                                  aria-invalid={v_0?.bad}
                                  aria-describedby={v_0?.eid}
                                  value={v.rt}
                                  onChange={v.setRt}
                                  style={st.input}
                                />
                              </label>
                              {v_0?.isBad ? (
                                <p role="alert" id={v_0?.eid} style={{ margin: "0", fontSize: "13px", color: "var(--bad)" }}>
                                  {v_0?.err}
                                </p>
                              ) : null}
                              {v_0?.erl ? (
                                <p style={st.small}>{v_0?.n} rests on RUN-2331. It can be approved only after RUN-2331 is.</p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v_0?.ok} style={st.buttonPrimary}>
                                  Approve {v_0?.n}
                                </button>
                                <button type="button" onClick={v_0?.ret} style={st.button}>
                                  Return {v_0?.n}
                                </button>
                              </div>
                            </>
                          ) : null}
                          {v_0?.ask ? (
                            <>
                              <label style={st.fieldLabel}>
                                Answer to M. Haddad
                                <input
                                  type="text"
                                  id={v_0?.fid}
                                  aria-invalid={v_0?.bad}
                                  aria-describedby={v_0?.eid}
                                  value={v.an}
                                  onChange={v.setAn}
                                  style={st.input}
                                />
                              </label>
                              {v_0?.isBad ? (
                                <p role="alert" id={v_0?.eid} style={{ margin: "0", fontSize: "13px", color: "var(--bad)" }}>
                                  {v_0?.err}
                                </p>
                              ) : null}
                              <div style={st.row}>
                                <button type="button" onClick={v_0?.req} style={st.buttonPrimary}>
                                  Request re-review of {v_0?.n}
                                </button>
                              </div>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {v.mD ? (
                  <p id="mD1556" tabIndex={-1} role="status" style={st.callout}>
                    {v.mD}
                  </p>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Error or later revision? One question decides</h3>
                  <span style={st.pill}>Reader view proposed</span>
                </div>
                <p style={st.text}>
                  Was the figure right for what was known that day? No: correct it. Yes: it is a valid older version and stays readable.
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "flex-start" }}>
                  <div style={{ flex: "3 1 560px", minWidth: "0", maxWidth: "100%" }}>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>The two cases side by side</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("22%")}>
                              Point
                            </th>
                            <th scope="col" style={st.columnHead("40%")}>
                              RPT-0045 v1: error
                            </th>
                            <th scope="col" style={st.columnHead("38%")}>
                              RPT-0039: valid older version
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.cmp ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>The two cases side by side</div>
                        <ul style={st.plainList}>
                          {(v.cmp ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>RPT-0045 v1: error</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>RPT-0039: valid older version</dt>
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
                  <div style={{ flex: "2 1 280px", minWidth: "0", maxWidth: "100%" }}>
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                      <label style={st.fieldLabel}>
                        What a reader who opens it sees
                        <select value={v.rv} onChange={v.setRv} id="rv1556" style={st.input}>
                          <option value="RPT-0045">RPT-0045 v1, Risk review</option>
                          <option value="RPT-0045+">RPT-0045 v2, corrected</option>
                          <option value="RPT-0046">RPT-0046 v1, Monthly cost report</option>
                          <option value="RPT-0046+">RPT-0046 v2, corrected</option>
                          <option value="CPY-0021">CPY-0021, a copy of RPT-0045 v1</option>
                          <option value="RPT-0039">RPT-0039, November board pack</option>
                          <option value="RPT-0042">RPT-0042, committee memo</option>
                          <option value="RPT-0047">RPT-0047, control project</option>
                        </select>
                      </label>
                      <div style={st.box}>
                        <p
                          id="rs1556"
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
                          {v.rvS}
                        </p>
                        <p style={st.small}>{v.rvT}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Who outside GeFi still holds it</h3>
                  <span style={st.pill}>Simulated here; schedule rule proposed</span>
                </div>
                <p id="nt1556" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.ntT}
                </p>
                <p style={st.smallMuted}>
                  Notices go only to a test inbox. Only the recipient can acknowledge one. Names and contact details stay hidden.
                </p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Copies and notices, times in UTC</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("11%")}>
                          Copy
                        </th>
                        <th scope="col" style={st.columnHead("17%")}>
                          Copy of, for
                        </th>
                        <th scope="col" style={st.columnHead("9%")}>
                          Opened
                        </th>
                        <th scope="col" style={st.columnHead("34%")}>
                          Notice so far
                        </th>
                        <th scope="col" style={st.columnHead("29%")}>
                          State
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
                            {r?.o}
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
                    <div style={st.strong14}>Copies and notices, times in UTC</div>
                    <ul style={st.plainList}>
                      {(v.cps ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Copy of, for</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Opened</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.o}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Notice so far</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>State</dt>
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
                {v.hasF ? (
                  <div style={st.stack12min}>
                    {(v.fails ?? []).map((f: Values, i0: number) => (
                      <div key={i0} style={st.row}>
                        <button type="button" onClick={f?.again} style={st.buttonPrimary}>
                          Try {f?.id} again
                        </button>
                        {f?.un ? (
                          <button type="button" aria-pressed={f?.unP} onClick={f?.unO} style={st.choice}>
                            {f?.id} cannot be reached
                          </button>
                        ) : null}
                      </div>
                    ))}
                    {v.uxO ? (
                      <div style={st.box}>
                        <label style={st.fieldLabel}>
                          Reason it cannot be reached
                          <input
                            type="text"
                            id="ux1556"
                            value={v.ux}
                            onChange={v.setUx}
                            aria-invalid={v.inv?.eUx}
                            aria-describedby="e-ux1556"
                            style={st.input}
                          />
                        </label>
                        {v.eUx ? (
                          <p role="alert" id="e-ux1556" style={st.fieldError}>
                            {v.eUx}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.unre} style={st.button}>
                            Record {v.uxR} as cannot be reached
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {v.hasB ? (
                  <ul style={st.plainList}>
                    {(v.limB ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderLeft: "3px solid var(--wa)",
                          paddingLeft: "10px",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {r?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {v.mE ? (
                  <p id="mE1556" tabIndex={-1} role="status" style={st.callout}>
                    {v.mE}
                  </p>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.box}>
                    <h4 style={st.h14}>Funding package FND-003</h4>
                    <p id="fu1556" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.fuT}
                    </p>
                    <p style={st.smallMuted}>
                      A. Okafor gave it to a funder on 7 Dec 2026, outside GeFi. It states budget left of 169,810.00.
                    </p>
                    {v.live ? (
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.faP} onClick={v.faF} style={st.choice}>
                          Choose an answer: {v.faS}
                        </button>
                      </div>
                    ) : null}
                    {v.faO ? (
                      <>
                        <div
                          id="fg1556"
                          tabIndex={-1}
                          role="group"
                          aria-describedby="e-fa1556"
                          aria-label="Answer for FND-003"
                          style={st.wrap8}
                        >
                          {(v.fas ?? []).map((o: Values, i0: number) => (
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
                        {v.faW ? <p style={st.small}>FND-003 still states a wrong figure. Say why nothing needs to change.</p> : null}
                        {v.eFa ? (
                          <p role="alert" id="e-fa1556" style={st.fieldError}>
                            {v.eFa}
                          </p>
                        ) : null}
                        <label style={st.fieldLabel}>
                          Reason
                          <input
                            type="text"
                            id="fy1556"
                            value={v.fy}
                            onChange={v.setFy}
                            aria-invalid={v.inv?.eFy}
                            aria-describedby="e-fy1556"
                            style={st.input}
                          />
                        </label>
                        {v.eFy ? (
                          <p role="alert" id="e-fy1556" style={st.fieldError}>
                            {v.eFy}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.faGo} style={st.buttonPrimary}>
                            Record the answer
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.mF ? (
                      <p id="mF1556" tabIndex={-1} role="status" style={st.callout}>
                        {v.mF}
                      </p>
                    ) : null}
                  </div>
                  <div style={st.box}>
                    <h4 style={st.h14}>Schedule SCH-011</h4>
                    <p id="sc1556" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.scT}
                    </p>
                    <p style={st.smallMuted}>{v.scP}</p>
                  </div>
                </div>
              </section>
              <section
                onKeyDown={v.esc?.tm}
                style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
              >
                <h3 style={st.h15}>
                  <button
                    type="button"
                    aria-expanded={v.exp?.tm}
                    aria-controls="r-tm"
                    onClick={v.tog?.tm}
                    style={{
                      width: "100%",
                      minHeight: "56px",
                      padding: "10px 14px",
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
                        flex: "1 1 auto",
                        minWidth: "0",
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "4px 16px",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <span style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                        <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Timing and who decided</span>
                        <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>
                          Found by R. Lindqvist, put on hold by A. Okafor
                        </span>
                      </span>
                      <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>{v.tmS}</span>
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
                      style={{ flex: "none", transform: `rotate(${v.rot?.tm})` }}
                    >
                      <path d="M4 7l5 5 5-5" />
                    </svg>
                  </button>
                </h3>
                {v.opn?.tm ? (
                  <div
                    id="r-tm"
                    role="region"
                    aria-label="Timing and who decided"
                    style={{
                      borderTop: "1px solid var(--ln)",
                      padding: "16px 14px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "16px",
                    }}
                  >
                    <div style={st.stack12min}>
                      <ol
                        style={{
                          listStyle: "none",
                          margin: "0",
                          padding: "0",
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                          gap: "10px",
                        }}
                      >
                        {(v.time ?? []).map((t: Values, i0: number) => (
                          <li key={i0} style={{ borderTop: `3px solid ${t?.c}`, paddingTop: "6px", fontSize: "13px", lineHeight: "1.45" }}>
                            <span className={css.num} style={{ display: "block", fontSize: "12px", color: "var(--mu)" }}>
                              {t?.d}
                            </span>
                            {t?.t}
                          </li>
                        ))}
                      </ol>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
                          gap: "16px",
                          alignItems: "start",
                        }}
                      >
                        <div style={st.stack6min}>
                          <h4 style={st.h14}>How long it took</h4>
                          <p style={st.small}>{v.duT}</p>
                        </div>
                        <div style={st.stack6min}>
                          <h4 style={st.h14}>Material?</h4>
                          <p style={st.small}>{v.maT}</p>
                        </div>
                        <div style={st.stack6min}>
                          <h4 style={st.h14}>Tell recipients?</h4>
                          <p style={st.small}>{v.noT}</p>
                        </div>
                      </div>
                      {v.live ? (
                        <div style={st.row}>
                          <button type="button" aria-pressed={v.cdP} onClick={v.cdF} style={st.choice}>
                            Change these decisions: {v.cdT}
                          </button>
                        </div>
                      ) : null}
                      {v.cdO ? (
                        <div style={st.box}>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                              gap: "12px",
                              alignItems: "end",
                            }}
                          >
                            <label style={st.fieldLabel}>
                              Material?
                              <select value={v.dm} onChange={v.setDm} id="dm1556" style={st.input}>
                                <option value="material">Material</option>
                                <option value="not_material">Not material</option>
                                <option value="undetermined">Not decided</option>
                              </select>
                            </label>
                            <label style={st.fieldLabel}>
                              Tell recipients?
                              <select value={v.dn} onChange={v.setDn} id="dn1556" style={st.input}>
                                <option value="yes">Yes, place notices</option>
                                <option value="no">No</option>
                              </select>
                            </label>
                            <label style={st.fieldLabel}>
                              Test another change against the rule, USD
                              <input
                                type="text"
                                inputMode="decimal"
                                id="mt1556"
                                value={v.mt}
                                onChange={v.setMt}
                                aria-invalid={v.inv?.eMt}
                                aria-describedby="e-mt1556"
                                style={st.input}
                              />
                            </label>
                          </div>
                          {v.eMt ? (
                            <p role="alert" id="e-mt1556" style={st.fieldError}>
                              {v.eMt}
                            </p>
                          ) : null}
                          <p style={st.smallMuted}>{v.mtT}</p>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                              gap: "16px",
                              alignItems: "start",
                            }}
                          >
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                              <label style={st.fieldLabel}>
                                Reason for the answer to Material?
                                <input
                                  type="text"
                                  id="dz1556"
                                  value={v.dz}
                                  onChange={v.setDz}
                                  aria-invalid={v.inv?.eDz}
                                  aria-describedby="e-dz1556"
                                  style={st.input}
                                />
                              </label>
                              {v.eDz ? (
                                <p role="alert" id="e-dz1556" style={st.fieldError}>
                                  {v.eDz}
                                </p>
                              ) : null}
                            </div>
                            <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                              <label style={st.fieldLabel}>
                                Reason for the answer to Tell recipients?
                                <input
                                  type="text"
                                  id="dy1556"
                                  value={v.dy}
                                  onChange={v.setDy}
                                  aria-invalid={v.inv?.eDy}
                                  aria-describedby="e-dy1556"
                                  style={st.input}
                                />
                              </label>
                              {v.eDy ? (
                                <p role="alert" id="e-dy1556" style={st.fieldError}>
                                  {v.eDy}
                                </p>
                              ) : null}
                            </div>
                          </div>
                          <div style={st.row}>
                            <button type="button" onClick={v.cdGo} style={st.buttonPrimary}>
                              Record these decisions
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {v.mG ? (
                        <p id="mG1556" tabIndex={-1} role="status" style={st.callout}>
                          {v.mG}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Closing COR-0009</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="cz1556" tabIndex={-1} role="status" style={st.answer}>
                  {v.vT}
                </p>
                {v.hasS ? (
                  <ul
                    aria-label="Open steps"
                    style={{
                      listStyle: "none",
                      margin: "0",
                      padding: "0",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
                      gap: "8px 16px",
                    }}
                  >
                    {(v.steps ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderLeft: "3px solid var(--wa)",
                          paddingLeft: "10px",
                          fontSize: "13px",
                          lineHeight: "1.45",
                          overflowWrap: "anywhere",
                        }}
                      >
                        <strong>
                          {r?.a}: {r?.c} open
                        </strong>
                        <br />
                        {r?.b}
                        <br />
                        <span style={st.muted}>Who: {r?.d}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p style={st.smallMuted}>{v.doneT}</p>
                {v.hasW ? (
                  <ul style={st.plainList}>
                    {(v.limW ?? []).map((r: Values, i0: number) => (
                      <li
                        key={i0}
                        style={{
                          borderLeft: "3px solid var(--wa)",
                          paddingLeft: "10px",
                          fontSize: "13px",
                          lineHeight: "1.5",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {r?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div style={st.row}>
                  {v.live ? (
                    <button type="button" aria-pressed={v.lkP} onClick={v.lkF} style={st.choice}>
                      Ledger and repeat checks: {v.lkT}
                    </button>
                  ) : null}
                  <button type="button" aria-pressed={v.hiP} onClick={v.hiF} style={st.choice}>
                    Case history: {v.hiT}
                  </button>
                </div>
                {v.lkO ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.box}>
                      <h4 style={st.h14}>Compare with the general ledger</h4>
                      <label style={st.fieldLabel}>
                        Contractor payroll in the ledger, USD
                        <input
                          type="text"
                          inputMode="decimal"
                          id="ls1556"
                          value={v.ls}
                          onChange={v.setLs}
                          aria-invalid={v.inv?.eLs}
                          aria-describedby="e-ls1556"
                          style={st.input}
                        />
                      </label>
                      {v.eLs ? (
                        <p role="alert" id="e-ls1556" style={st.fieldError}>
                          {v.eLs}
                        </p>
                      ) : null}
                      <p style={st.smallMuted}>{v.lsT}</p>
                      <div style={st.row}>
                        <button type="button" onClick={v.lsGo} style={st.button}>
                          Record the ledger check
                        </button>
                      </div>
                    </div>
                    <div style={st.box}>
                      <h4 style={st.h14}>Stop it happening again: REG-009</h4>
                      <label style={st.fieldLabel}>
                        Test a payroll file total, USD
                        <input
                          type="text"
                          inputMode="decimal"
                          id="rg1556"
                          value={v.rg}
                          onChange={v.setRg}
                          aria-invalid={v.inv?.eRg}
                          aria-describedby="e-rg1556"
                          style={st.input}
                        />
                      </label>
                      {v.eRg ? (
                        <p role="alert" id="e-rg1556" style={st.fieldError}>
                          {v.eRg}
                        </p>
                      ) : null}
                      <p
                        id="rgr1556"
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
                        {v.rgT}
                      </p>
                      {v.rgB ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.rgGo} style={st.button}>
                            Keep REG-009 with the case
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {v.live ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.irGo} style={st.button}>
                      {v.irL}
                    </button>
                    {v.owB ? (
                      <button type="button" onClick={v.owGo} style={st.button}>
                        Confirm the revised decision
                      </button>
                    ) : null}
                    <button type="button" onClick={v.czGo} style={st.buttonPrimary}>
                      Close COR-0009
                    </button>
                  </div>
                ) : null}
                <p style={st.smallMuted}>{v.stT}</p>
                {v.mH ? (
                  <p id="mH1556" tabIndex={-1} role="status" style={st.callout}>
                    {v.mH}
                  </p>
                ) : null}
                {v.shut ? (
                  <div style={st.box}>
                    <label style={st.fieldLabel}>
                      Reason for reopening
                      <input
                        type="text"
                        id="ro1556"
                        value={v.ro}
                        onChange={v.setRo}
                        aria-invalid={v.inv?.eRo}
                        aria-describedby="e-ro1556"
                        style={st.input}
                      />
                    </label>
                    {v.eRo ? (
                      <p role="alert" id="e-ro1556" style={st.fieldError}>
                        {v.eRo}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.roGo} style={st.button}>
                        Reopen COR-0009
                      </button>
                    </div>
                  </div>
                ) : null}
                {v.hasK ? (
                  <>
                    <h4 style={st.h14}>Kept records</h4>
                    <ul style={st.plainList}>
                      {(v.kep ?? []).map((v_0: Values, i0: number) => (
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
                                {(v_0?.f ?? []).map((d: Values, i2: number) => (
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
                {v.hiO ? (
                  <ul style={st.bulletList}>
                    {(v.hist ?? []).map((r: Values, i0: number) => (
                      <li key={i0} className={css.num} style={st.anywhere}>
                        {r?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
              <section
                onKeyDown={v.esc?.na}
                style={{ border: "1px solid var(--ln)", background: "var(--s1)", borderRadius: "10px", overflow: "clip", minWidth: "0" }}
              >
                <h3 style={st.h15}>
                  <button
                    type="button"
                    aria-expanded={v.exp?.na}
                    aria-controls="r-na"
                    onClick={v.tog?.na}
                    style={{
                      width: "100%",
                      minHeight: "56px",
                      padding: "10px 14px",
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
                        flex: "1 1 auto",
                        minWidth: "0",
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "4px 16px",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <span style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                        <span style={{ fontWeight: "600", lineHeight: "1.35" }}>Not available here</span>
                        <span style={{ fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>
                          Nothing on this page is sent, published or run
                        </span>
                      </span>
                      <span style={{ fontSize: "13px", fontWeight: "600", color: "var(--prit)" }}>5 functions</span>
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
                      style={{ flex: "none", transform: `rotate(${v.rot?.na})` }}
                    >
                      <path d="M4 7l5 5 5-5" />
                    </svg>
                  </button>
                </h3>
                {v.opn?.na ? (
                  <div
                    id="r-na"
                    role="region"
                    aria-label="Not available here"
                    style={{
                      borderTop: "1px solid var(--ln)",
                      padding: "16px 14px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "16px",
                    }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.stack6min}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="hn1556" style={st.buttonHeld}>
                            ⊘ Send a real notice
                          </button>
                        </div>
                        <p id="hn1556" style={st.tinyMuted}>
                          Unavailable. Sending is not part of the pilot.
                        </p>
                      </div>
                      <div style={st.stack6min}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="hf1556" style={st.buttonHeld}>
                            ⊘ Contact the funder
                          </button>
                        </div>
                        <p id="hf1556" style={st.tinyMuted}>
                          Unavailable. Recording an answer for FND-003 tells nobody.
                        </p>
                      </div>
                      <div style={st.stack6min}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="hp1556" style={st.buttonHeld}>
                            ⊘ Publish a corrected report
                          </button>
                        </div>
                        <p id="hp1556" style={st.tinyMuted}>
                          Unavailable. Approval on this page issues nothing.
                        </p>
                      </div>
                      <div style={st.stack6min}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="hr1556" style={st.buttonHeld}>
                            ⊘ Lift the block on SCH-011 or run it
                          </button>
                        </div>
                        <p id="hr1556" style={st.tinyMuted}>
                          Unavailable. Nothing runs from this page.
                        </p>
                      </div>
                      <div style={st.stack6min}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="hx1556" style={st.buttonHeld}>
                            ⊘ Delete a copy someone holds
                          </button>
                        </div>
                        <p id="hx1556" style={st.tinyMuted}>
                          Unavailable. GeFi cannot reach a file outside it.
                        </p>
                      </div>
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
                        <strong>
                          61.2, 63.4 and 65.4 in the file; 210,000.00 other spending; 380,000.00 budget; 190,000.00 in the ledger
                        </strong>
                        <br />
                        source.values, budget.total, ledger.payroll
                        <br />
                        <span style={st.muted}>Fictional, chosen for this demo. No real file was read.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Records affected</strong>
                        <br />
                        case.affected
                        <br />
                        <span style={st.muted}>
                          Followed here from the links between records. Same rule as pull request #1871, error-corrections.ts, checked on 23
                          Dec 2026. Open, not merged. Nothing stores such links in GeFi.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Expected list and the check for missing or extra records</strong>
                        <br />
                        case.expected
                        <br />
                        <span style={st.muted}>Proposed on this board only.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Changes, approval by a second person, what a reader gets</strong>
                        <br />
                        correction.changes, correction.approvedBy, correction.reason
                        <br />
                        <span style={st.muted}>
                          Same rules as pull request #1871. That code checks only that the approver is not the preparer. Who may approve,
                          and that the run comes before the reports, is proposed here.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Placed, delivery failed, cannot be reached, acknowledged</strong>
                        <br />
                        notice.state
                        <br />
                        <span style={st.muted}>Same rules as pull request #1871. No test inbox exists in GeFi.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Items still open</strong>
                        <br />
                        case.open
                        <br />
                        <span style={st.muted}>
                          Same closing rules as pull request #1871. The check of the links, and the schedule, are added on this board.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Material from 19,000.00; file total within 1% of the ledger; SCH-011 rule</strong>
                        <br />
                        case.materiality, check.REG-009, schedule.blocked
                        <br />
                        <span style={st.muted}>Proposed rules, not approved.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Due times of SCH-011</strong>
                        <br />
                        schedule.nextDue
                        <br />
                        <span style={st.muted}>
                          Worked out with the schedule rule in pull request #1871: last business day, 09:00 Europe/London.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Copies served and opened</strong>
                        <br />
                        copy.openings
                        <br />
                        <span style={st.muted}>Demo data. Pull request #1861, open, counts openings in the same way.</span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>People, times, answers</strong>
                        <br />
                        None
                        <br />
                        <span style={st.muted}>Fictional. Written on this page only and lost when it is reloaded.</span>
                      </li>
                    </ul>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {v.park ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>This case is not open to J. Park</h3>
              </div>
              <p id="x1556" tabIndex={-1} role="status" style={st.answer}>
                J. Park is a read-only member of PRJ-014. This case belongs to another project.
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                No figure, recipient or copy is shown. A. Okafor, the owner, decides who may see the case. This access rule is proposed. To
                continue, choose another person under Demo conditions.
              </p>
            </section>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <label style={st.fieldLabel}>
                Acting as
                <select value={v.who} onChange={v.setWho} id="who1556" style={st.input}>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="AO">A. Okafor, treasurer and owner</option>
                  <option value="JP">J. Park, read-only</option>
                </select>
              </label>
              {v.see ? (
                <label style={st.fieldLabel}>
                  Links between records
                  <select value={v.ix} onChange={v.setIx} id="ix1556" style={st.input}>
                    <option value="ok">Complete</option>
                    <option value="late">A report was built after the hold</option>
                    <option value="miss">The method MDL-0021 is missing</option>
                    <option value="link">One link of RPT-0046 is lost</option>
                    <option value="circ">The links go round in a circle</option>
                  </select>
                </label>
              ) : null}
            </div>
            {v.see ? (
              <>
                <h4 style={st.h14}>Play an answer in the test inbox</h4>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Recipient
                    <select value={v.pr} onChange={v.setPr} id="pr1556" style={st.input}>
                      <option value="REC-41">REC-41</option>
                      <option value="REC-42">REC-42</option>
                      <option value="REC-43">REC-43</option>
                      <option value="REC-44">REC-44</option>
                      <option value="REC-49">REC-49, not on the list</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    What happens
                    <select value={v.pe} onChange={v.setPe} id="pe1556" style={st.input}>
                      <option value="acknowledged">The recipient acknowledges</option>
                      <option value="delivery_failed">The delivery fails</option>
                      <option value="offline_copy_reported">The recipient reports an offline copy</option>
                    </select>
                  </label>
                  <div style={st.row}>
                    <button type="button" onClick={v.peGo} style={st.button}>
                      Play it
                    </button>
                  </div>
                </div>
                {v.mI ? (
                  <p id="mI1556" tabIndex={-1} role="status" style={st.callout}>
                    {v.mI}
                  </p>
                ) : null}
              </>
            ) : null}
            {v.see ? (
              <p style={st.smallMuted}>Who may do what is proposed. A refused action says who can do it. J. Park cannot open this case.</p>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you did in this demo</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.see ? (
              <>
                {v.logNone ? <p style={st.smallMuted}>Nothing yet. Each action is listed here.</p> : null}
                <ul style={st.bulletList}>
                  {(v.log ?? []).map((l: Values, i0: number) => (
                    <li key={i0} className={css.num} style={st.anywhere}>
                      {l?.t}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {v.park ? <p style={st.smallMuted}>Not shown. The list can reveal the case.</p> : null}
          </section>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Three corrections wait for M. Haddad</h3>
          </div>
          <p style={st.lead}>
            R. Lindqvist prepared RUN-2331, RPT-0045 v2 and RPT-0046 v2 and requested the re-review, REV-0141. M. Haddad approves or returns
            each one, RUN-2331 first, because both reports rest on it. Until then the wrong versions stay on hold and the case cannot close.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Review them as M. Haddad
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
            <h3 style={st.h18}>Nothing used this record</h3>
          </div>
          <p style={st.lead}>Nothing used RPT-0039: no other record depends on it. An empty list is a result here, not a missing trace.</p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimary}>
              Trace from RPT-0039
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
            <h3 style={st.h18}>Following the links from DS-044</h3>
          </div>
          <p style={st.lead}>
            Going from the file to the run, the review, the reports, the funding package, the schedule and the copies. No count is shown
            until the whole list is checked.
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
            <h3 style={st.h18}>This case is not open to J. Park</h3>
          </div>
          <p style={st.lead}>
            J. Park is a read-only member of PRJ-014, and this case belongs to another project. No figure, recipient or copy is shown. A.
            Okafor decides who may see the case. This access rule is proposed, not in the product.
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
            <h3 style={st.h18}>A report was built after the hold</h3>
          </div>
          <p style={st.lead}>
            RPT-0048 was built from RUN-2330 on 15 Dec 2026, after the other records were put on hold. The trace now finds one record more
            than the list written down before. A. Okafor must put it on hold too.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the trace as A. Okafor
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
            <h3 style={st.h18}>The notice to REC-43 failed</h3>
          </div>
          <p style={st.lead}>
            The test inbox could not deliver the notice for CPY-0023. A failed delivery is not an answer, and it is not the same as cannot
            be reached. Try again, or A. Okafor records with a reason that REC-43 cannot be reached.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Go to the notices
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1556() {
  return <IssueScreen issue={1556} screen={Screen} context={Context} view={View} />;
}
