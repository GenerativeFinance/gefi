"use client";
// #1517 Delegated access lifecycle and access review
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1517.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · {v.prj}</> : null}</span>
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
      {v.is?.primary ? (
        <>
          {v.full ? (
            <div style={st.kpiGrid}>
              <Kpi label="Access to PRJ-028 now" value={v.k1} note={v.k1s} />
              <Kpi label="Directory changes pending" value={v.k2} note={v.k2s} />
              <Kpi label="Requests for higher access" value={v.k3} note={v.k3s} />
              <Kpi label="Review findings open" value={v.k4} note={v.k4s} />
            </div>
          ) : null}
          {v.emA ? (
            <div style={st.kpiGrid}>
              <Kpi label="Access to PRJ-028 now" value={v.k1} note={v.k1s} />
              <Kpi label="Directory changes pending" value={v.k2} note={v.k2s} />
              <Kpi label="Requests for higher access" value={v.k3} note={v.k3s} />
              <Kpi label="Access review" value={v.k4} note={v.k4s} />
            </div>
          ) : null}
        </>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.shut ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>This page is not open to you</h3>
                <span style={st.pill}>Access rule: proposed</span>
              </div>
              <p id="dn1517" tabIndex={-1} role="status" style={st.answer}>
                There is nothing here for you to see or decide.
              </p>
              <p style={st.text}>
                A. Okafor, the administrator, decides who may see it. To continue the review of this design, choose another person under
                Demo conditions.
              </p>
            </section>
          ) : null}
          {v.any ? (
            <>
              {v.bnO ? (
                <div
                  id="bn1517"
                  tabIndex={-1}
                  role="alert"
                  style={{
                    border: "1px solid var(--wa)",
                    borderRadius: "10px",
                    padding: "12px 14px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                    fontSize: "14px",
                    lineHeight: "1.5",
                    overflowWrap: "anywhere",
                  }}
                >
                  <span style={{ fontWeight: "600" }}>{v.bnT}</span>
                  <span>{v.bnP}</span>
                  {v.bnA ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.doSync} style={st.buttonPrimary}>
                        Read the directory again (simulated)
                      </button>
                    </div>
                  ) : null}
                  {v.bnD ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.doBn} style={st.button}>
                        See what the outage does
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {v.ao && v.mD ? (
                <p id="mgD1517" tabIndex={-1} role="status" style={st.callout}>
                  {v.mD}
                </p>
              ) : null}
            </>
          ) : null}
          {v.emV ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Is anything waiting?</h3>
                <span style={st.pill}>Example</span>
              </div>
              <p id="hd1517" tabIndex={-1} role="status" style={st.answerLarge}>
                {v.emH}
              </p>
              <p style={st.text}>{v.emP}</p>
              <div style={st.row}>
                <button type="button" onClick={v.emGo} style={st.buttonPrimary}>
                  Show the example with open changes
                </button>
              </div>
            </section>
          ) : null}
          {v.full ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What would I. Falk lose, and is it applied?</h3>
                  <span style={st.pill}>Preview only, rules proposed</span>
                </div>
                <p id="hd1517" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                <div role="group" aria-label="Role to compare with analyst" style={st.wrap8}>
                  {(v.tgs ?? []).map((o: Values, i0: number) => (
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
                {v.toN ? <p style={st.small}>{v.toN}</p> : null}
                <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "flex-start" }}>
                  <div style={{ flex: "999 1 440px", minWidth: "0" }}>
                    <div id="ls1517" tabIndex={-1} style={st.stack12min}>
                      {(v.grp ?? []).map((u: Values, i0: number) => (
                        <div key={i0} style={st.stack6}>
                          <h4 style={{ margin: "0", fontSize: "13px", lineHeight: "1.35", color: u?.c }}>{u?.h}</h4>
                          <ul style={st.plainListTight}>
                            {(u?.x ?? []).map((i: Values, i2: number) => (
                              <li key={i2} style={{ display: "grid", gridTemplateColumns: v.gc, gap: "6px 10px", alignItems: "stretch" }}>
                                <span
                                  style={{
                                    display: "flex",
                                    flexDirection: "column",
                                    justifyContent: "center",
                                    minWidth: "0",
                                    fontSize: "13px",
                                    lineHeight: "1.4",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  <span style={{ fontWeight: "600" }}>
                                    {i?.k}, {i?.id}
                                  </span>
                                  <span style={st.tinyNote}>{i?.t}</span>
                                </span>
                                <span
                                  style={{
                                    border: "1px solid var(--control-border)",
                                    background: "var(--s3)",
                                    borderRadius: "8px",
                                    padding: "5px 10px",
                                    fontSize: "13px",
                                    lineHeight: "1.4",
                                    minWidth: "0",
                                    overflowWrap: "anywhere",
                                  }}
                                >
                                  <span style={st.tinyNote}>Now: </span>
                                  {i?.a}
                                </span>
                                <span
                                  style={{
                                    border: i?.bd,
                                    background: i?.bg,
                                    borderRadius: "8px",
                                    padding: "5px 10px",
                                    fontSize: "13px",
                                    lineHeight: "1.4",
                                    minWidth: "0",
                                    overflowWrap: "anywhere",
                                    display: "flex",
                                    flexDirection: "column",
                                  }}
                                >
                                  <span>
                                    <span style={st.tinyNote}>After: </span>
                                    <span style={{ fontWeight: "600", color: i?.c }}>{i?.b}</span>
                                  </span>
                                  {i?.nt ? <span style={st.tinyNote}>{i?.nt}</span> : null}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div style={{ flex: "1 1 280px", minWidth: "0" }}>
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
                        id="nx1517"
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
                      <p style={st.small}>{v.nxP}</p>
                      {v.lateV ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.doRf} style={st.buttonPrimary}>
                            Refresh the preview (simulated)
                          </button>
                        </div>
                      ) : null}
                      {v.wfV ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.doBk} style={st.buttonPrimary}>
                            Back to read-only
                          </button>
                        </div>
                      ) : null}
                      {v.owV ? (
                        <>
                          <label style={st.fieldLabel}>
                            New owner of the weekly report
                            <select value={v.own} onChange={v.setOwn} id="ow1517" style={st.input}>
                              <option value="">Nobody yet</option>
                              <option value="RL">R. Lindqvist, analyst</option>
                              <option value="EQ">E. Quist (demo), analyst</option>
                              <option value="AO">A. Okafor, project lead</option>
                            </select>
                          </label>
                          <p style={st.tinyMutedText}>{v.takeT}</p>
                          {v.bM ? (
                            <div style={st.row}>
                              <button type="button" onClick={v.doRec} style={st.buttonPrimary}>
                                {v.bT}
                              </button>
                            </div>
                          ) : null}
                          {v.bL ? (
                            <div style={st.row}>
                              <button type="button" onClick={v.doRec} style={st.button}>
                                {v.bT}
                              </button>
                              {v.wdM ? (
                                <button type="button" onClick={v.doWd} style={st.buttonPrimary}>
                                  {v.wdT}
                                </button>
                              ) : null}
                              {v.wdV ? (
                                <button type="button" onClick={v.doWd} style={st.button}>
                                  {v.wdT}
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      {v.mP ? (
                        <p id="mgP1517" tabIndex={-1} role="status" style={st.callout}>
                          {v.mP}
                        </p>
                      ) : null}
                      {v.rcO ? (
                        <div style={st.boxStrong}>
                          <h4 style={st.h14}>What was recorded</h4>
                          <dl style={st.factList}>
                            {(v.rc ?? []).map((d: Values, i0: number) => (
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
                      {v.gnO ? (
                        <ul style={st.plainList}>
                          {(v.gn ?? []).map((l: Values, i0: number) => (
                            <li key={i0} style={{ fontSize: "12px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                              {l?.t}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="ap1517" style={st.buttonHeld}>
                          ⊘ Apply the change
                        </button>
                      </div>
                      <p id="ap1517" style={st.tinyMuted}>
                        Unavailable. No directory is connected, and nothing here can change a member.
                      </p>
                    </div>
                  </div>
                </div>
                <div style={st.row}>
                  <div style={st.row}>
                    <button type="button" id="md1517" aria-expanded={v.mdP} onClick={v.mdF} style={st.choice}>
                      {v.mdT}
                    </button>
                  </div>
                  <p style={st.smallMuted}>Files and reports already downloaded cannot be called back.</p>
                </div>
                {v.mdO ? (
                  <dl style={st.factList}>
                    {(v.made ?? []).map((d: Values, i0: number) => (
                      <div key={i0} style={st.factRow}>
                        <dt style={st.factLabel}>{d?.k}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {d?.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which directory changes are only pending, and what is confirmed?</h3>
                  <span style={st.pill}>Simulated here, proposed</span>
                </div>
                <p id="dh1517" tabIndex={-1} role="status" style={st.answer}>
                  {v.dhT}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div
                    style={{
                      border: "1px dashed var(--wa)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      minWidth: "0",
                    }}
                  >
                    <span style={{ fontWeight: "600", color: "var(--wa)" }}>{v.pN}</span>
                    {v.dNew ? (
                      <ul style={st.plainList}>
                        {(v.pendL ?? []).map((q: Values, i0: number) => (
                          <li
                            key={i0}
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: "2px",
                              fontSize: "13px",
                              lineHeight: "1.5",
                              overflowWrap: "anywhere",
                            }}
                          >
                            <span style={{ fontWeight: "600" }}>{q?.t}</span>
                            <span style={st.muted}>{q?.p}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {v.dOld ? <p style={st.smallMuted}>Changes since the last reading are not known.</p> : null}
                  </div>
                  <div
                    style={{
                      border: "1px dashed var(--bad)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      minWidth: "0",
                    }}
                  >
                    <span style={{ fontWeight: "600", color: "var(--bad)" }}>{v.sN}</span>
                    {v.dNew ? (
                      <ul style={st.plainList}>
                        {(v.stopL ?? []).map((q: Values, i0: number) => (
                          <li
                            key={i0}
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: "2px",
                              fontSize: "13px",
                              lineHeight: "1.5",
                              overflowWrap: "anywhere",
                            }}
                          >
                            <span style={{ fontWeight: "600" }}>{q?.t}</span>
                            <span style={st.muted}>{q?.p}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {v.dOld ? <p style={st.smallMuted}>Changes since the last reading are not known.</p> : null}
                  </div>
                  <div
                    style={{
                      border: "1px solid var(--ok)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      minWidth: "0",
                    }}
                  >
                    <span style={{ fontWeight: "600", color: "var(--ok)" }}>{v.cN}</span>
                    <ul style={st.plainList}>
                      {(v.confL ?? []).map((q: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                            fontSize: "13px",
                            lineHeight: "1.5",
                            overflowWrap: "anywhere",
                          }}
                        >
                          <span style={{ fontWeight: "600" }}>{q?.t}</span>
                          <span style={st.muted}>{q?.p}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div style={st.boxStrong}>
                  <h4 style={st.h14}>When would I. Falk’s change be confirmed?</h4>
                  <p style={st.small}>
                    Only when each changed item is tried again and every try is refused. A receipt alone is not enough. This is a test copy:
                    it changes nothing above.
                  </p>
                  {v.ckTag ? <p style={st.small}>{v.ckTag}</p> : null}
                  {v.ckN ? (
                    <div role="group" aria-label="Result of trying again" style={st.wrap8}>
                      {(v.ckp ?? []).map((o: Values, i0: number) => (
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
                  <p
                    id="cf1517"
                    tabIndex={-1}
                    role="status"
                    style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", color: v.cfC, fontWeight: "600", overflowWrap: "anywhere" }}
                  >
                    {v.cfT}
                  </p>
                  {v.ckL ? (
                    <ul
                      style={{
                        listStyle: "none",
                        margin: "0",
                        padding: "0",
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                        gap: "6px 16px",
                      }}
                    >
                      {(v.cks ?? []).map((r: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            gap: "10px",
                            borderTop: "1px solid var(--ln)",
                            paddingTop: "6px",
                            fontSize: "13px",
                            lineHeight: "1.45",
                          }}
                        >
                          <span style={{ minWidth: "0", overflowWrap: "anywhere" }}>
                            <span style={{ fontWeight: "600" }}>{r?.a}</span>
                            <br />
                            <span style={st.muted}>{r?.b}</span>
                          </span>
                          <span style={{ flex: "none", fontWeight: "600", color: r?.col }}>{r?.c}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div style={st.row}>
                  <div style={st.row}>
                    <button type="button" id="mt1517" aria-expanded={v.mtP} onClick={v.mtF} style={st.choice}>
                      {v.mtT}
                    </button>
                  </div>
                  <button type="button" aria-disabled="true" aria-describedby="cn1517" style={st.buttonHeld}>
                    ⊘ Connect a directory
                  </button>
                  <p id="cn1517" style={{ margin: "0", flex: "1 1 260px", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>
                    {v.dcT} Connecting a real one is unavailable (#1272).
                  </p>
                </div>
                {v.mtO ? (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>Who is it?</h4>
                      <p style={st.smallMuted}>
                        A person is found by directory and directory number, never by address. A changed address never joins two accounts.
                      </p>
                      <label style={st.fieldLabel}>
                        Try a sign-in
                        <select value={v.sk} onChange={v.setSk} id="sk1517" style={st.input}>
                          <option value="same">Number 4102, same address</option>
                          <option value="neu">Number 4102, new address</option>
                          <option value="eq">Number 4102, with E. Quist’s address</option>
                          <option value="oth">Number 4111, with I. Falk’s address</option>
                          <option value="dir">4102 in another directory, I. Falk’s address</option>
                          <option value="dirn">4102 in another directory, new address</option>
                          <option value="gone">Number 4098, a person who left</option>
                          <option value="join">Number 4107, a new person</option>
                          <option value="unp">Number 4107, address not proved</option>
                        </select>
                      </label>
                      <p
                        id="sr1517"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "14px",
                          lineHeight: "1.5",
                          color: v.skC,
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.skT}
                      </p>
                    </div>
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>Which role follows from a group?</h4>
                      <label style={st.fieldLabel}>
                        Group rules
                        <select value={v.gv} onChange={v.setGv} id="gv1517" style={st.input}>
                          <option value="2">Version 2, in use</option>
                          <option value="1">Version 1</option>
                        </select>
                      </label>
                      <p style={st.smallMuted}>{v.gvT}</p>
                      <dl style={st.factList}>
                        {(v.gvR ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <p style={st.smallMuted}>
                        A group without a rule gives no access, even beside a group that has one. Two groups with two roles stop, and an
                        administrator decides.
                      </p>
                    </div>
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
          {v.list ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Who has access, and until when?</h3>
                <span style={st.pill}>Demo data, roles proposed</span>
              </div>
              <p id="ac1517" tabIndex={-1} role="status" style={st.answer}>
                {v.accT}
              </p>
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>{v.accC}</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("26%")}>
                        Person or service
                      </th>
                      <th scope="col" style={st.columnHead("23%")}>
                        Role in this project
                      </th>
                      <th scope="col" style={st.columnHead("18%")}>
                        Access ends
                      </th>
                      <th scope="col" style={st.columnHead("17%")}>
                        Last used
                      </th>
                      <th scope="col" style={st.columnHead("16%")}>
                        State
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.acc ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>{v.accC}</div>
                  <ul style={st.plainList}>
                    {(v.acc ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Role in this project</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Access ends</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.c}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Last used</dt>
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
              <div style={st.row}>
                <div style={st.row}>
                  <button type="button" id="al1517" aria-expanded={v.alP} onClick={v.alF} style={st.choice}>
                    {v.alT}
                  </button>
                </div>
                <div style={st.row}>
                  <button type="button" id="rl1517" aria-expanded={v.rlP} onClick={v.rlF} style={st.choice}>
                    {v.rlT}
                  </button>
                </div>
                {v.alN ? (
                  <p
                    style={{
                      margin: "0",
                      fontSize: "12px",
                      lineHeight: "1.5",
                      color: "var(--mu)",
                      overflowWrap: "anywhere",
                      flex: "1 1 300px",
                    }}
                  >
                    {v.alX}
                  </p>
                ) : null}
              </div>
              {v.rlO ? (
                <>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Rights inside a project, proposed</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("24%")}>
                            Role
                          </th>
                          <th scope="col" style={st.columnHead("48%")}>
                            May do
                          </th>
                          <th scope="col" style={st.columnHead("28%")}>
                            Can the directory give it?
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.rights ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Rights inside a project, proposed</div>
                      <ul style={st.plainList}>
                        {(v.rights ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>May do</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Can the directory give it?</dt>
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
                  <p style={st.smallMuted}>
                    Organisation administrator is separate. It manages people and gives no right inside a project by itself. An analyst is
                    the preparer. Auditor and read-only have the same rights inside a project today.
                  </p>
                </>
              ) : null}
            </section>
          ) : null}
          {v.full ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Who may have higher access for a time?</h3>
                  <span style={st.pill}>Proposed, simulated here</span>
                </div>
                <p style={st.text}>
                  A second person must approve it, with a reason and an end of at most 7 days. Nobody approves for themselves.
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>ELV-0001, for E. Quist (demo)</h4>
                    <p
                      id="e11517"
                      tabIndex={-1}
                      role="status"
                      style={{
                        margin: "0",
                        fontSize: "15px",
                        lineHeight: "1.5",
                        color: v.e1C,
                        fontWeight: "600",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.e1T}
                    </p>
                    <dl style={st.factList}>
                      {(v.e1 ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {v.e1W ? (
                      <ul style={st.plainList}>
                        {(v.e1w ?? []).map((l: Values, i0: number) => (
                          <li key={i0} style={{ fontSize: "12px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                            {l?.t}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {v.e1O ? (
                      <>
                        <label style={st.fieldLabel}>
                          Reason, needed to refuse
                          <input
                            type="text"
                            id="nr1517"
                            value={v.nr}
                            onChange={v.setNr}
                            aria-invalid={v.inv?.err?.nr}
                            aria-describedby="e-nr1517"
                            style={st.input}
                          />
                        </label>
                        {v.err?.nr ? (
                          <p role="alert" id="e-nr1517" style={st.fieldError}>
                            {v.err?.nr}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.doOk} style={st.buttonPrimary}>
                            Approve (simulated)
                          </button>
                          <button type="button" onClick={v.doNo} style={st.button}>
                            Refuse (simulated)
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.mE ? (
                      <p id="mgE1517" tabIndex={-1} role="status" style={st.callout}>
                        {v.mE}
                      </p>
                    ) : null}
                    {v.grO ? (
                      <div style={st.stack6min}>
                        <h4 style={st.h14}>Role by the second, UTC, if it were real</h4>
                        <dl style={st.factList}>
                          {(v.grL ?? []).map((d: Values, i0: number) => (
                            <div key={i0} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                        <p style={st.smallMuted}>{v.grT}</p>
                      </div>
                    ) : null}
                  </div>
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>ELV-0002, for A. Okafor</h4>
                    <p
                      id="e21517"
                      tabIndex={-1}
                      role="status"
                      style={{
                        margin: "0",
                        fontSize: "15px",
                        lineHeight: "1.5",
                        color: v.e2C,
                        fontWeight: "600",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {v.e2T}
                    </p>
                    <dl style={st.factList}>
                      {(v.e2 ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {v.e2O ? (
                      <>
                        <p style={st.small}>
                          A. Okafor asked and is the only administrator. A second one would have to exist first. The better way: M. Haddad
                          is already independent validator here and can check the result.
                        </p>
                        <div style={st.row}>
                          <button type="button" onClick={v.doOwn} style={st.button}>
                            Show why I cannot approve it
                          </button>
                          <button type="button" onClick={v.doOut} style={st.button}>
                            Withdraw it
                          </button>
                        </div>
                      </>
                    ) : null}
                    {v.mO ? (
                      <p id="mgO1517" tabIndex={-1} role="status" style={st.callout}>
                        {v.mO}
                      </p>
                    ) : null}
                  </div>
                </div>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="gv_1517" style={st.buttonHeld}>
                    ⊘ Give real access
                  </button>
                  <p id="gv_1517" style={{ margin: "0", flex: "1 1 260px", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" }}>
                    Unavailable in the pilot. Approving here is a note in this demo and changes nobody’s access.
                  </p>
                </div>
              </section>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                  gap: "16px",
                  alignItems: "start",
                }}
              >
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Can the only owner be removed?</h3>
                    <span style={st.pill}>Rule on main, #2054. Simulated here</span>
                  </div>
                  <p
                    id="ow_1517"
                    tabIndex={-1}
                    role="status"
                    style={{ margin: "0", fontSize: "16px", lineHeight: "1.5", color: v.oC, fontWeight: "600", overflowWrap: "anywhere" }}
                  >
                    {v.oT}
                  </p>
                  {v.oPO ? <p style={st.text}>{v.oP}</p> : null}
                  <label style={st.fieldLabel}>
                    Try a change to A. Okafor
                    <select value={v.oa} onChange={v.setOa} id="oa1517" style={st.input}>
                      <option value="rem">Remove from the organisation</option>
                      <option value="rdr">Make read-only</option>
                      <option value="adm">Make administrator, no longer owner</option>
                      <option value="keep">Keep as owner</option>
                    </select>
                  </label>
                  <label style={st.fieldLabel}>
                    Who else is there?
                    <select value={v.oo} onChange={v.setOo} id="oo1517" style={st.input}>
                      <option value="none">No other owner, as now</option>
                      <option value="adm">A second administrator, not an owner</option>
                      <option value="off">A second owner, account closed</option>
                      <option value="on">A second owner who can sign in</option>
                    </select>
                  </label>
                  <div style={st.row}>
                    <button type="button" id="em1517" aria-expanded={v.emP} onClick={v.emF} style={st.choice}>
                      {v.emT}
                    </button>
                  </div>
                  {v.emO ? (
                    <>
                      <ol
                        style={{
                          margin: "0",
                          paddingLeft: "18px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          fontSize: "13px",
                          lineHeight: "1.5",
                        }}
                      >
                        <li>Two named people confirm the need.</li>
                        <li>Reason and end time are written down.</li>
                        <li>Access is given for the shortest time.</li>
                        <li>Every step is recorded.</li>
                        <li>Someone who did not take part reviews it.</li>
                      </ol>
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="er1517" style={st.buttonHeld}>
                          ⊘ Start emergency access
                        </button>
                      </div>
                      <p id="er1517" style={st.tinyMuted}>
                        Unavailable. Use only if no owner can sign in. The two people are not named yet. For GeFi itself, the owner decided on 23 Dec 2026 to hold emergency access, with each use logged and reviewed (#1258).
                      </p>
                    </>
                  ) : null}
                </section>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What if the directory is down?</h3>
                    <span style={st.pill}>Example, simulated</span>
                  </div>
                  <p
                    id="ou1517"
                    tabIndex={-1}
                    role="status"
                    style={{ margin: "0", fontSize: "16px", lineHeight: "1.5", color: v.wkC, fontWeight: "600", overflowWrap: "anywhere" }}
                  >
                    {v.wkT}
                  </p>
                  <p style={st.small}>Example from 10:45 UTC. An open session ends at most 60 minutes after it began.</p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      Signed in at
                      <select value={v.sg} onChange={v.setSg} id="sg1517" style={st.input}>
                        <option value="10:30">10:30, A. Okafor</option>
                        <option value="09:50">09:50, someone else</option>
                        <option value="10:50">10:50, a new sign-in</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Time now, UTC
                      <select value={v.nw} onChange={v.setNw} id="nw1517" style={st.input}>
                        <option value="11:00">11:00</option>
                        <option value="11:29">11:29</option>
                        <option value="11:30">11:30</option>
                      </select>
                    </label>
                  </div>
                  <label style={st.checkRow}>
                    <input type="checkbox" checked={!!v.si} onChange={v.setSi} style={st.checkbox} />
                    The access check itself does not answer either
                  </label>
                  <p style={st.smallMuted}>{v.wkD}</p>
                </section>
              </div>
            </>
          ) : null}
          {v.eqv ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Do you have higher access?</h3>
                <span style={st.pill}>Proposed, simulated here</span>
              </div>
              <p id="hd1517" tabIndex={-1} role="status" style={st.answerLarge}>
                {v.eqH}
              </p>
              <p style={st.text}>{v.eqP}</p>
              <div style={st.boxStrong}>
                <h4 style={st.h14}>ELV-0001, your request</h4>
                <p
                  id="e11517"
                  tabIndex={-1}
                  role="status"
                  style={{ margin: "0", fontSize: "15px", lineHeight: "1.5", color: v.e1C, fontWeight: "600", overflowWrap: "anywhere" }}
                >
                  {v.e1T}
                </p>
                <dl style={st.factList}>
                  {(v.e1 ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                {v.e1W ? (
                  <ul style={st.plainList}>
                    {(v.e1w ?? []).map((l: Values, i0: number) => (
                      <li key={i0} style={{ fontSize: "12px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                        {l?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {v.reN ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.opRe} style={st.button}>
                      Change my request
                    </button>
                    <button type="button" onClick={v.doWe} style={st.button}>
                      Withdraw my request (simulated)
                    </button>
                  </div>
                ) : null}
                {v.reY ? (
                  <>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <div>
                        <label style={st.fieldLabel}>
                          End date
                          <input
                            type="date"
                            id="rd1517"
                            value={v.rd}
                            onChange={v.setRd}
                            aria-invalid={v.inv?.err?.rd}
                            aria-describedby="e-rd1517"
                            style={st.input}
                          />
                        </label>
                      </div>
                      <label style={st.fieldLabel}>
                        End time, UTC, such as 17:00
                        <input
                          type="text"
                          id="rt1517"
                          value={v.rt}
                          onChange={v.setRt}
                          aria-invalid={v.inv?.err?.rt}
                          aria-describedby="e-rt1517"
                          style={st.input}
                        />
                      </label>
                    </div>
                    <p style={st.smallMuted}>{v.rdW}</p>
                    {v.err?.rd ? (
                      <p role="alert" id="e-rd1517" style={st.fieldError}>
                        {v.err?.rd}
                      </p>
                    ) : null}
                    {v.err?.rt ? (
                      <p role="alert" id="e-rt1517" style={st.fieldError}>
                        {v.err?.rt}
                      </p>
                    ) : null}
                    <label style={st.fieldStack}>
                      Reason
                      <textarea
                        id="rr1517"
                        rows={2}
                        maxLength={2000}
                        value={v.rr}
                        onChange={v.setRr}
                        aria-invalid={v.inv?.err?.rr}
                        aria-describedby="e-rr1517"
                        style={st.textarea}
                      />
                    </label>
                    {v.err?.rr ? (
                      <p role="alert" id="e-rr1517" style={st.fieldError}>
                        {v.err?.rr}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.doRe} style={st.buttonPrimary}>
                        Save the change (simulated)
                      </button>
                      <button type="button" onClick={v.doRx} style={st.button}>
                        Cancel
                      </button>
                    </div>
                  </>
                ) : null}
                {v.mE ? (
                  <p id="mgE1517" tabIndex={-1} role="status" style={st.callout}>
                    {v.mE}
                  </p>
                ) : null}
                {v.grO ? (
                  <div style={st.stack6min}>
                    <h4 style={st.h14}>Role by the second, UTC, if it were real</h4>
                    <dl style={st.factList}>
                      {(v.grL ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <p style={st.smallMuted}>{v.grT}</p>
                  </div>
                ) : null}
              </div>
              <p style={st.smallMuted}>Only A. Okafor can approve or refuse it. You cannot decide on your own request.</p>
            </section>
          ) : null}
          {v.revw ? (
            <>
              {v.tw ? (
                <div id="hd1517" tabIndex={-1} style={{ fontSize: "14px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                  You check this review. You have no access to the project itself, so its content is not shown.
                </div>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What did the access review AR-2026-Q4 find?</h3>
                  <span style={st.pill}>Demo data, decisions simulated</span>
                </div>
                <p id="rv1517" tabIndex={-1} role="status" style={st.answer}>
                  {v.rvT}
                </p>
                <ul style={st.plainList}>
                  {(v.fnd ?? []).map((f: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button type="button" id={f?.id} aria-expanded={f?.exp} onClick={f?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{f?.t}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: f?.col }}>{f?.st}</span>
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
                          style={{ flex: "none", transform: `rotate(${f?.rot})` }}
                        >
                          <path d="M4 7l5 5 5-5" />
                        </svg>
                      </button>
                      {f?.open ? (
                        <div style={st.disclosureBody}>
                          <p style={st.small}>{f?.p}</p>
                          {f?.has ? (
                            <dl style={st.factList}>
                              {(f?.d ?? []).map((z: Values, i2: number) => (
                                <div key={i2} style={st.factRow}>
                                  <dt style={st.factLabel}>{z?.k}</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {z?.v}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          ) : null}
                          {f?.form ? (
                            <>
                              <div id="fg1517" tabIndex={-1}>
                                <div role="group" aria-label="Decision" style={st.wrap8}>
                                  {(f?.cs ?? []).map((o: Values, i2: number) => (
                                    <button
                                      key={i2}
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
                              {v.err?.fc ? (
                                <p role="alert" id="e-fc1517" style={st.fieldError}>
                                  {v.err?.fc}
                                </p>
                              ) : null}
                              <label style={st.fieldLabel}>
                                Reason
                                <input
                                  type="text"
                                  id="fr1517"
                                  value={v.fr}
                                  onChange={v.setFr}
                                  aria-invalid={v.inv?.err?.fr}
                                  aria-describedby="e-fr1517"
                                  style={st.input}
                                />
                              </label>
                              {v.err?.fr ? (
                                <p role="alert" id="e-fr1517" style={st.fieldError}>
                                  {v.err?.fr}
                                </p>
                              ) : null}
                              <p style={st.tinyMutedText}>The evidence prints this reason. Leave out names and record numbers.</p>
                              <div style={st.row}>
                                <button type="button" onClick={f?.sv} style={st.buttonPrimary}>
                                  Save this decision (simulated)
                                </button>
                              </div>
                            </>
                          ) : null}
                          {f?.chg ? (
                            <div style={st.row}>
                              <button type="button" onClick={f?.ce} style={st.button}>
                                Change this decision
                              </button>
                            </div>
                          ) : null}
                          {f?.no ? (
                            <>
                              <p style={st.smallMuted}>{f?.nt}</p>
                              <div style={st.row}>
                                <button type="button" onClick={f?.ng} style={st.button}>
                                  {f?.nb}
                                </button>
                              </div>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {v.mR ? (
                  <p id="mgR1517" tabIndex={-1} role="status" style={st.callout}>
                    {v.mR}
                  </p>
                ) : null}
                <div style={st.row}>
                  <div style={st.row}>
                    <button type="button" id="ev1517" aria-expanded={v.evP} onClick={v.evF} style={st.choice}>
                      {v.evT}
                    </button>
                  </div>
                  <p
                    style={{
                      margin: "0",
                      fontSize: "13px",
                      lineHeight: "1.5",
                      color: "var(--mu)",
                      overflowWrap: "anywhere",
                      flex: "1 1 260px",
                    }}
                  >
                    {v.rvP}
                  </p>
                </div>
                {v.evO ? (
                  <>
                    {v.evBad ? (
                      <p role="alert" style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--bad)" }}>
                        {v.evBT}
                      </p>
                    ) : null}
                    {v.evOk ? (
                      <div style={st.stack12min}>
                        <p style={st.small}>{v.evF2}</p>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Entries, with references instead of names</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("14%")}>
                                  Reference
                                </th>
                                <th scope="col" style={st.columnHead("20%")}>
                                  Kind
                                </th>
                                <th scope="col" style={st.columnHead("24%")}>
                                  Role
                                </th>
                                <th scope="col" style={st.columnHead("24%")}>
                                  Ends
                                </th>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Findings
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.erow ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Entries, with references instead of names</div>
                            <ul style={st.plainList}>
                              {(v.erow ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Kind</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Role</dt>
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
                                      <dt style={st.factLabel}>Findings</dt>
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
                            <caption style={st.caption}>Findings and decisions</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("22%")}>
                                  About
                                </th>
                                <th scope="col" style={st.columnHead("30%")}>
                                  Finding
                                </th>
                                <th scope="col" style={st.columnHead("22%")}>
                                  Decision
                                </th>
                                <th scope="col" style={st.columnHead("26%")}>
                                  Reason
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.efnd ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Findings and decisions</div>
                            <ul style={st.plainList}>
                              {(v.efnd ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Finding</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Decision</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Reason</dt>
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
                          No names, addresses, record or directory numbers, or group names. This is not anonymous: only one entry is a
                          project lead, so a reader inside Northwind can guess who it is. The check of the reasons knows only the names and
                          kinds of record number in this demo.
                        </p>
                        <div style={st.row}>
                          <button type="button" id="tx1517" aria-expanded={v.txP} onClick={v.txF} style={st.choice}>
                            {v.txT}
                          </button>
                        </div>
                        {v.txO ? (
                          <ul
                            style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}
                          >
                            {(v.etx ?? []).map((l: Values, i0: number) => (
                              <li key={i0} className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                                {l?.t}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="se1517" style={st.buttonHeld}>
                            ⊘ Send the evidence outside Northwind
                          </button>
                        </div>
                        <p id="se1517" style={st.tinyMuted}>
                          Unavailable. It stays on this page. Recipients, place and retention are not decided.
                        </p>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </section>
            </>
          ) : null}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1517" style={st.input}>
                  <option value="AO">A. Okafor, owner and only administrator</option>
                  <option value="TW">T. Weber, checks the review</option>
                  <option value="EQ">E. Quist (demo), analyst</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="JP">J. Park, read-only</option>
                </select>
              </label>
              {v.ltV ? (
                <div style={st.row}>
                  <button type="button" onClick={v.doLt} style={st.button}>
                    Let a job start to wait after the preview
                  </button>
                </div>
              ) : null}
              {v.full ? (
                <div style={st.stack8min}>
                  <label style={st.fieldLabel}>
                    Two organisations with similar project names
                    <select value={v.op} onChange={v.setOp} id="op1517" style={st.input}>
                      <option value="NW:PRJ-028">Northwind opens PRJ-028</option>
                      <option value="NW:PRJ-029">Northwind opens PRJ-029</option>
                      <option value="NW:PRJ-999">Northwind opens PRJ-999, which does not exist</option>
                      <option value="EM:PRJ-029">Eastmere Analytics (demo) opens PRJ-029</option>
                      <option value="EM:PRJ-028">Eastmere Analytics (demo) opens PRJ-028</option>
                    </select>
                  </label>
                  <p id="or1517" tabIndex={-1} role="status" style={st.textStrong}>
                    {v.opT}
                  </p>
                  <p style={st.tinyMutedText}>
                    A test view for the design reviewer. A real person at Northwind never learns that PRJ-029 exists.
                  </p>
                </div>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.full ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What is not built yet?</h3>
                    <span style={st.pill}>Unavailable today</span>
                  </div>
                  <p style={st.text}>
                    GeFi has no directory connection, role preview, higher access with approval or access review screen. A role change today
                    would not stop a waiting job.
                  </p>
                  <div style={st.row}>
                    <button type="button" id="lm1517" aria-expanded={v.lmP} onClick={v.lmF} style={st.choice}>
                      {v.lmT}
                    </button>
                  </div>
                  {v.lmO ? (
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
                            <dt style={st.factLabel}>A. Okafor</dt>
                            <dd className={css.num} style={st.factValue}>
                              Everything on this page
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>T. Weber</dt>
                            <dd className={css.num} style={st.factValue}>
                              The access review and its evidence
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>E. Quist (demo)</dt>
                            <dd className={css.num} style={st.factValue}>
                              Their own request only
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Others</dt>
                            <dd className={css.num} style={st.factValue}>
                              Nothing. Analysts could ask for higher access (proposed)
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Fields shown</dt>
                            <dd className={css.num} style={st.factValue}>
                              Item, role, dates, directory number. Never an address
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Place, retention</dt>
                            <dd className={css.num} style={st.factValue}>
                              Not decided
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Leaves Northwind</dt>
                            <dd className={css.num} style={st.factValue}>
                              Nothing
                            </dd>
                          </div>
                        </dl>
                      </div>
                      <div style={st.stack8min}>
                        <h4 style={st.h14}>Open limits</h4>
                        <ul style={st.bulletList}>
                          <li>A refused change leaves no record today. Recording refusals is proposed.</li>
                          <li>
                            Ended access stops new reads of a project today, and finished runs keep their author. Stopping jobs, links and
                            schedules is proposed.
                          </li>
                          <li>A role holds for the whole organisation today. The project roles here are proposed.</li>
                          <li>Service accounts, group rules and a numbered list of directory changes do not exist.</li>
                          <li>No sign-in service requires a second step yet.</li>
                        </ul>
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}
              {v.any ? (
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
                          <strong>People, items, dates, directory, requests, findings</strong>
                          <br />
                          member, projectPermission, directoryEvent, accessRequest, reviewFinding
                          <br />
                          <span style={st.muted}>Fictional demo data for this board.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>
                            Sign-in by directory and number, account closed, end time, 60-minute session, not found for another organisation
                          </strong>
                          <br />
                          subject, disabledAt, expiresAt, session
                          <br />
                          <span style={st.muted}>
                            On main, a81d26931, checked on 24 Dec 2026 (authorization.ts, project-admission.ts, browser-sessions.ts).
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Only owner, address of another account</strong>
                          <br />
                          last_owner_required, email_in_use
                          <br />
                          <span style={st.muted}>
                            On main since 25 Dec 2026, #2054 (member-routes.ts). This page does not call it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Findings: not used, ends soon, outside reviewer without an end</strong>
                          <br />
                          dormantAfterDays, expiringWithinDays
                          <br />
                          <span style={st.muted}>
                            #2016 at 9ad2a38a9, checked on 24 Dec 2026. Merged into the branch of open pull request #1903, not
                            into main. Ended access, service accounts, groups and the only owner are added here.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>End of a project permission may not be in the past</strong>
                          <br />
                          grant_expiry_in_past
                          <br />
                          <span style={st.muted}>
                            On main since 25 Dec 2026, merged with #2054 (project-grant-routes.ts). This page does not call it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Before and after, receipt, confirmation, group rules, higher access, decisions, evidence</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed by this board only. Order of work: #1250.</span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
              {v.any ? (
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
          <p style={st.lead}>{v.nxT}</p>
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
            <h3 style={st.h18}>Nothing is waiting</h3>
          </div>
          <p style={st.lead}>{v.emS}</p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page without open changes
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
            <h3 style={st.h18}>Reading the access list</h3>
          </div>
          <p style={st.lead}>
            People come first, then what each of them can open. This is an example of the short wait. No name, number or effect is shown
            until both have been read.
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
            <h3 style={st.h18}>This page is not open to you</h3>
          </div>
          <p style={st.lead}>
            There is nothing here for you to see or decide. A. Okafor, the administrator, decides who may see it.{v.dnX}
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimaryBase}>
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
            <h3 style={st.h18}>The directory data is 8 hours old</h3>
          </div>
          <p style={st.lead}>{v.stP}</p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the page with old directory data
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
            <h3 style={st.h18}>The directory does not answer</h3>
          </div>
          <p style={st.lead}>
            Example from 10:45 UTC. Nobody can sign in. An open session ends at most 60 minutes after it began. New people and directory
            removals wait. People are found by directory and directory number, never by address. The button resets the demo and loads this
            example.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the page during the outage
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1517() {
  return <IssueScreen issue={1517} screen={Screen} context={Context} view={View} />;
}
