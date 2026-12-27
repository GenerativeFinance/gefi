"use client";
// #1553 Recipient-specific report copy and revocation
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1553.mjs";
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
      {v.is?.primary && v.kpO ? (
        <div style={st.kpiGrid}>
          <Kpi label="S. Brandt would see" value={v.k1} note={v.k1s} />
          <Kpi label="Totals in the copy" value={v.k2} note={v.k2s} />
          <Kpi label="This exact copy" value={v.k3} note={v.k3s} />
          <Kpi label="End of access" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.see ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is this exact copy safe to approve for S. Brandt?</h3>
                  <span style={st.pill}>Calculated here, demo data</span>
                </div>
                <p id="out1553" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.ncO ? (
                  <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>{v.nc}</p>
                ) : null}
                <p style={st.text}>{v.nx}</p>
                <div role="group" aria-label="Copy shown on this page" style={st.wrap8}>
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
                {v.narrow ? (
                  <>
                    <div role="group" aria-label="View" style={st.wrap8}>
                      {(v.nvs ?? []).map((o: Values, i0: number) => (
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
                      id="nv1553"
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
                      {v.nvT}
                    </p>
                  </>
                ) : null}
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <div style={{ display: "grid", gridTemplateColumns: v.cols, columnGap: "14px" }}>
                    {v.shL ? (
                      <div
                        style={{
                          padding: "12px 14px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px",
                          minWidth: "0",
                          background: "var(--s2)",
                          borderRadius: "8px 8px 0 0",
                        }}
                      >
                        <h4 style={{ margin: "0", fontSize: "15px", lineHeight: "1.4" }}>Full report (controller view)</h4>
                        <span style={{ fontSize: "12px", lineHeight: "1.5" }}>{v.lH}</span>
                        <span style={{ fontSize: "12px", lineHeight: "1.5" }}>{v.lA}</span>
                      </div>
                    ) : null}
                    {v.shR ? (
                      <div
                        style={{
                          padding: "12px 14px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "2px",
                          minWidth: "0",
                          background: "var(--pcard)",
                          color: "var(--ptx)",
                          borderRadius: "8px 8px 0 0",
                        }}
                      >
                        <h4 style={{ margin: "0", fontSize: "15px", lineHeight: "1.4" }}>{v.pH}</h4>
                        <span style={{ fontSize: "12px", lineHeight: "1.5" }}>{v.rH}</span>
                        <span style={{ fontSize: "12px", lineHeight: "1.5" }}>{v.rA}</span>
                      </div>
                    ) : null}
                  </div>
                  {(v.secs ?? []).map((x: Values, i0: number) => (
                    <div key={i0} style={{ display: "grid", gridTemplateColumns: v.cols, columnGap: "14px" }}>
                      {v.shL ? (
                        <div
                          style={{
                            padding: "10px 14px",
                            borderTop: "1px solid var(--ln)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "8px",
                            minWidth: "0",
                          }}
                        >
                          <div style={{ display: "flex", gap: "12px", alignItems: "center", justifyContent: "space-between" }}>
                            <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: "0" }}>
                              <h5 style={{ margin: "0", fontSize: "13px", lineHeight: "1.4" }}>{x?.t}</h5>
                              {x?.fold ? <span style={{ fontSize: "13px", lineHeight: "1.45", color: "var(--wa)" }}>{x?.lw}</span> : null}
                            </div>
                            {x?.fold ? (
                              <div style={st.noShrink}>
                                <button aria-label={x?.ba} type="button" aria-pressed={x?.op} onClick={x?.tg} style={st.choice}>
                                  {x?.bt}
                                </button>
                              </div>
                            ) : null}
                          </div>
                          {x?.lOn ? (
                            <ul style={st.plainListTight}>
                              {(x?.L ?? []).map((r: Values, i2: number) => (
                                <li
                                  key={i2}
                                  style={{ display: "flex", flexDirection: "column", gap: "2px", fontSize: "13px", lineHeight: "1.45" }}
                                >
                                  <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                                    <span style={st.anywhere}>{r?.t}</span>
                                    <span className={css.num} style={{ whiteSpace: "nowrap", fontWeight: "600" }}>
                                      {r?.v}
                                    </span>
                                  </span>
                                  {r?.w ? <span style={{ color: "var(--wa)" }}>{r?.w}</span> : null}
                                  {r?.c ? <span style={st.muted}>{r?.c}</span> : null}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}
                      {v.shR ? (
                        <div
                          style={{
                            padding: "10px 14px",
                            borderTop: "1px solid var(--pln)",
                            background: "var(--pcard)",
                            color: "var(--ptx)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "8px",
                            minWidth: "0",
                          }}
                        >
                          <h5 style={{ margin: "0", fontSize: "13px", lineHeight: "1.4" }}>{x?.t}</h5>
                          {x?.rOn ? (
                            <ul style={st.plainListTight}>
                              {(x?.R ?? []).map((r: Values, i2: number) => (
                                <li
                                  key={i2}
                                  style={{ display: "flex", flexDirection: "column", gap: "2px", fontSize: "13px", lineHeight: "1.45" }}
                                >
                                  <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "0 12px" }}>
                                    <span style={st.anywhere}>{r?.t}</span>
                                    <span className={css.num} style={{ whiteSpace: "nowrap", fontWeight: "600" }}>
                                      {r?.v}
                                    </span>
                                  </span>
                                  {r?.c ? <span style={{ color: "var(--pmu)" }}>{r?.c}</span> : null}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          {x?.rn ? (
                            <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.45", color: "var(--pmu)" }}>
                              <strong>Added to this copy on 15 Dec 2026, not in the report:</strong> {x?.rn}
                            </p>
                          ) : null}
                          {x?.rw ? <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.45", color: "var(--pmu)" }}>{x?.rw}</p> : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
                <p id="tot1553" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.tT}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                    gap: "10px",
                    alignItems: "start",
                  }}
                >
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
                    <span style={{ fontSize: "13px", lineHeight: "1.45", fontWeight: "600" }}>{v.c1?.t}</span>
                    <span className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                      {v.c1?.f}
                    </span>
                    <span className={css.num} style={{ fontSize: "14px", lineHeight: "1.5", fontWeight: "600", color: v.c1?.c }}>
                      {v.c1?.r}
                    </span>
                  </div>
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
                    <span style={{ fontSize: "13px", lineHeight: "1.45", fontWeight: "600" }}>{v.c2?.t}</span>
                    <span className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                      {v.c2?.f}
                    </span>
                    <span className={css.num} style={{ fontSize: "14px", lineHeight: "1.5", fontWeight: "600", color: v.c2?.c }}>
                      {v.c2?.r}
                    </span>
                  </div>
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
                    <span style={{ fontSize: "13px", lineHeight: "1.45", fontWeight: "600" }}>{v.c3?.t}</span>
                    <span className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                      {v.c3?.f}
                    </span>
                    <span className={css.num} style={{ fontSize: "14px", lineHeight: "1.5", fontWeight: "600", color: v.c3?.c }}>
                      {v.c3?.r}
                    </span>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Could a withheld value be worked out from a total?</h3>
                  <span style={st.pill}>Test; the rule is proposed</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    {v.trOn ? (
                      <>
                        <ol
                          aria-label="The sum, line by line"
                          style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column" }}
                        >
                          {(v.tl ?? []).map((r: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                display: "grid",
                                gridTemplateColumns: "28px minmax(0, 1fr) auto",
                                gap: "0 8px",
                                padding: "7px 0",
                                borderBottom: r?.b,
                                fontSize: "13px",
                                lineHeight: "1.45",
                              }}
                            >
                              <span style={st.muted}>{r?.o}</span>
                              <span style={st.anywhere}>{r?.t}</span>
                              <span className={css.num} style={{ whiteSpace: "nowrap", fontWeight: "600", color: r?.c }}>
                                {r?.v}
                              </span>
                            </li>
                          ))}
                        </ol>
                        <div
                          style={{
                            border: `2px solid ${v.trC}`,
                            borderRadius: "10px",
                            padding: "12px 14px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "2px",
                          }}
                        >
                          <span style={{ fontSize: "13px", lineHeight: "1.45" }}>{v.trL}</span>
                          <span
                            className={css.num}
                            style={{ fontSize: "24px", lineHeight: "1.25", fontWeight: "700", color: v.trC, overflowWrap: "anywhere" }}
                          >
                            {v.trV}
                          </span>
                          <span style={{ fontSize: "13px", lineHeight: "1.45", color: "var(--mu)" }}>{v.trN}</span>
                        </div>
                      </>
                    ) : null}
                    {v.trNo ? (
                      <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                        There is no sum to show for this test.
                      </p>
                    ) : null}
                  </div>
                  <div style={st.stack12min}>
                    <p id="tr1553" tabIndex={-1} role="status" style={st.answer}>
                      {v.qT}
                    </p>
                    <p style={st.text}>{v.qP}</p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.opP} onClick={v.opF} style={st.choice}>
                        {v.opT}
                      </button>
                    </div>
                    <label style={st.fieldLabel}>
                      Or test another change
                      <select value={v.trv} onChange={v.setTr} id="ts1553" style={st.input}>
                        <option value="dsp">None: the copy on this page</option>
                        <option value="ops">Show Operations</option>
                        <option value="opsx">Show Operations, hide total payroll</option>
                        <option value="w12">Show 12 of the 13 weeks</option>
                        <option value="w13">Show all 13 weeks</option>
                        <option value="fin">Show Finance</option>
                        <option value="ven">Show vendor payment PAY-0208</option>
                        <option value="m10">Smallest group 10 instead of 5</option>
                        <option value="m3">Smallest group 3, show Operations and Finance</option>
                        <option value="risk">Policy written for the risk committee</option>
                        <option value="end">End of access set to now</option>
                        <option value="r42">Copy the open draft of RPT-0042</option>
                      </select>
                    </label>
                    <p style={st.smallMuted}>{v.trB}</p>
                    <p style={st.tinyMutedText}>{v.trS} It cannot know what S. Brandt learned elsewhere.</p>
                  </div>
                </div>
              </section>
              <div style={st.columns}>
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Who is it for? Audience confirmation</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p id="au1553" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.aT}
                    </p>
                    {v.aRO ? (
                      <dl style={st.factList}>
                        {(v.aD ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                    {v.aF ? (
                      <>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Recipient
                            <select
                              value={v.fR}
                              onChange={v.setR}
                              id="fr1553"
                              aria-invalid={v.inv?.eR}
                              aria-describedby="e-fr1553"
                              style={st.input}
                            >
                              <option value="">Choose a person</option>
                              <option value="SB">S. Brandt, Harbour Advisory (demo)</option>
                            </select>
                          </label>
                          <label style={st.fieldLabel}>
                            Last day of access
                            <input
                              type="text"
                              id="fd1553"
                              value={v.fD}
                              onChange={v.setD}
                              aria-invalid={v.inv?.eD}
                              aria-describedby="e-fd1553"
                              style={st.input}
                            />
                          </label>
                        </div>
                        {v.eR ? (
                          <p role="alert" id="e-fr1553" style={st.fieldError}>
                            {v.eR}
                          </p>
                        ) : null}
                        {v.eD ? (
                          <p role="alert" id="e-fd1553" style={st.fieldError}>
                            {v.eD}
                          </p>
                        ) : null}
                        <label style={st.fieldLabel}>
                          Purpose
                          <input
                            type="text"
                            id="fp1553"
                            value={v.fP}
                            onChange={v.setP}
                            aria-invalid={v.inv?.eP}
                            aria-describedby="e-fp1553"
                            style={st.input}
                          />
                        </label>
                        {v.eP ? (
                          <p role="alert" id="e-fp1553" style={st.fieldError}>
                            {v.eP}
                          </p>
                        ) : null}
                        <p style={st.tinyMutedText}>
                          Checked for known markers, payment numbers and amounts in digits. The reviewer reads the rest.
                        </p>
                        <label style={st.checkRow}>
                          <input type="checkbox" checked={!!v.fS} onChange={v.setS} style={st.checkbox} />
                          Leave the Sales figure out
                        </label>
                        <p style={st.tinyMutedText}>Access ends at 17:00 UTC on the last day. The demo policy allows 31 days.</p>
                        <div style={st.row}>
                          <button type="button" onClick={v.save} style={st.button}>
                            Save changes
                          </button>
                        </div>
                      </>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.conf} style={st.button}>
                        Confirm audience
                      </button>
                    </div>
                    {v.mA ? (
                      <p id="mA1553" tabIndex={-1} role="status" style={st.callout}>
                        {v.mA}
                      </p>
                    ) : null}
                    <p style={st.tinyMutedText}>
                      Any saved change makes a different copy, so both steps start again. A policy names one person, audience, purpose and
                      end. Rules by role are not built.
                    </p>
                  </section>
                  {v.hasKept ? (
                    <section style={st.panel}>
                      <div style={st.rowBetween}>
                        <h3 style={st.h15}>Copies already decided</h3>
                        <span style={st.pill}>Demo data, simulated here</span>
                      </div>
                      <ul style={st.plainList}>
                        {(v.kept ?? []).map((v_0: Values, i0: number) => (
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
                    </section>
                  ) : null}
                </div>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Second approval of the exact copy</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  <p id="ap1553" tabIndex={-1} role="status" style={st.textStrong}>
                    {v.apT}
                  </p>
                  <dl style={st.factList}>
                    {(v.cov ?? []).map((d: Values, i0: number) => (
                      <div key={i0} style={st.factRow}>
                        <dt style={st.factLabel}>{d?.k}</dt>
                        <dd className={css.num} style={st.factValue}>
                          {d?.v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {v.apO ? (
                    <>
                      <label style={st.fieldLabel}>
                        {v.wyL}
                        <input
                          type="text"
                          id="wy1553"
                          value={v.why}
                          onChange={v.setWhy}
                          aria-invalid={v.inv?.eW}
                          aria-describedby="e-wy1553"
                          style={st.input}
                        />
                      </label>
                      {v.eW ? (
                        <p role="alert" id="e-wy1553" style={st.fieldError}>
                          {v.eW}
                        </p>
                      ) : null}
                      <div style={st.row}>
                        <button type="button" onClick={v.appr} style={st.buttonPrimary}>
                          Approve this exact copy
                        </button>
                        <button type="button" onClick={v.chgs} style={st.button}>
                          Ask for changes
                        </button>
                      </div>
                    </>
                  ) : null}
                  {v.mP ? (
                    <p id="mP1553" tabIndex={-1} role="status" style={st.callout}>
                      {v.mP}
                    </p>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.asP} onClick={v.asF} style={st.choice}>
                      {v.asT}
                    </button>
                  </div>
                  {v.asO ? (
                    <div style={st.stack8min}>
                      <ul style={st.bulletList}>
                        {(v.hist ?? []).map((r: Values, i0: number) => (
                          <li key={i0} className={css.num} style={st.anywhere}>
                            {r?.t}
                          </li>
                        ))}
                      </ul>
                      {v.asC ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.asGo} style={st.button}>
                            {v.asB}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              </div>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What can revocation still stop?</h3>
                  <span style={st.pill}>Simulated as if issued; the rule is proposed</span>
                </div>
                <p id="rv1553" tabIndex={-1} role="status" style={st.answer}>
                  {v.rT}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                    gap: "10px",
                    alignItems: "start",
                  }}
                >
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
                    <h4 style={st.h14}>Stopped at once</h4>
                    <p style={st.small}>{v.r1}</p>
                  </div>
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
                    <h4 style={st.h14}>Not stopped</h4>
                    <p style={st.small}>{v.r2}</p>
                  </div>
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
                    <h4 style={st.h14}>Still owed</h4>
                    <p style={st.small}>{v.r3}</p>
                  </div>
                </div>
                <div style={st.columns}>
                  <div style={st.stack12min}>
                    <h4 style={st.h14}>Test who could open {v.cid}</h4>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end" }}>
                      <label
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          fontSize: "13px",
                          fontWeight: "600",
                          flex: "1 1 150px",
                          minWidth: "0",
                        }}
                      >
                        Moment
                        <select value={v.rW} onChange={v.setRW} id="rw1553" style={st.input}>
                          <option value="now">Now</option>
                          <option value="before">Just before the end</option>
                          <option value="at">At the end of access</option>
                        </select>
                      </label>
                      <label
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "4px",
                          fontSize: "13px",
                          fontWeight: "600",
                          flex: "2 1 200px",
                          minWidth: "0",
                        }}
                      >
                        Reader and conditions
                        <select value={v.rC} onChange={v.setRC} id="rc1553" style={st.input}>
                          <option value="ok">S. Brandt, as approved</option>
                          <option value="jp">J. Park, same copy</option>
                          <option value="mk">S. Brandt, other purpose</option>
                          <option value="ds">Terms of DS-052 changed</option>
                          <option value="ap">Copy approval withdrawn</option>
                          <option value="run">Run approval withdrawn</option>
                          <option value="oth">Access used on another copy</option>
                        </select>
                      </label>
                      <button type="button" onClick={v.read} style={st.button}>
                        Test this read
                      </button>
                    </div>
                    {v.mR ? (
                      <p id="mR1553" tabIndex={-1} role="status" style={st.callout}>
                        {v.mR}
                      </p>
                    ) : null}
                    <p style={st.tinyMutedText}>
                      Person, purpose, time, terms and approvals are checked at every read. Checking them again when the copy is prepared is
                      only proposed.
                    </p>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Read record: copy, time and outcome only</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("22%")}>
                              Copy
                            </th>
                            <th scope="col" style={st.columnHead("34%")}>
                              Time, UTC
                            </th>
                            <th scope="col" style={st.columnHead("44%")}>
                              Outcome
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.rlog ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Read record: copy, time and outcome only</div>
                        <ul style={st.plainList}>
                          {(v.rlog ?? []).map((r: Values, i0: number) => (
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
                                  <dt style={st.factLabel}>Outcome</dt>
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
                    {v.rlM ? (
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.rlP} onClick={v.rlF} style={st.choice}>
                          {v.rlT}
                        </button>
                      </div>
                    ) : null}
                    <p style={st.tinyMutedText}>
                      It never holds a figure. Refused reads need no notice. A test at a later moment has not happened, so it is not
                      recorded or counted.
                    </p>
                  </div>
                  <div style={st.stack12min}>
                    <h4 style={st.h14}>Take access back</h4>
                    <label style={st.fieldLabel}>
                      Reason for revoking, at least 10 characters
                      <input
                        type="text"
                        id="rr1553"
                        value={v.rvR}
                        onChange={v.setRv}
                        aria-invalid={v.inv?.eV}
                        aria-describedby="e-rr1553"
                        style={st.input}
                      />
                    </label>
                    {v.eV ? (
                      <p role="alert" id="e-rr1553" style={st.fieldError}>
                        {v.eV}
                      </p>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.rev} style={st.button}>
                        Revoke access
                      </button>
                    </div>
                    {v.mV ? (
                      <p id="mV1553" tabIndex={-1} role="status" style={st.callout}>
                        {v.mV}
                      </p>
                    ) : null}
                    <h4 style={st.h14}>Replace it with newer figures</h4>
                    <p style={st.smallMuted}>{v.rpP}</p>
                    <div style={st.row}>
                      {v.mk7 ? (
                        <button type="button" onClick={v.mk7F} style={st.button}>
                          Prepare CPY-0007 from version 2
                        </button>
                      ) : null}
                      {v.sw7 ? (
                        <button type="button" onClick={v.sw7F} style={st.button}>
                          Replace CPY-0006 with CPY-0007
                        </button>
                      ) : null}
                      <button type="button" aria-pressed={v.dfP} onClick={v.dfF} style={st.choice}>
                        {v.dfT}
                      </button>
                    </div>
                    {v.mN ? (
                      <p id="mN1553" tabIndex={-1} role="status" style={st.callout}>
                        {v.mN}
                      </p>
                    ) : null}
                  </div>
                </div>
                {v.dfO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Version 1 and version 2, USD{v.dfC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("34%")}>
                              Figure
                            </th>
                            <th scope="col" style={st.columnHead("22%", "right")}>
                              Version 1
                            </th>
                            <th scope="col" style={st.columnHead("22%", "right")}>
                              Version 2
                            </th>
                            <th scope="col" style={st.columnHead("22%", "right")}>
                              Change
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.diff ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>Version 1 and version 2, USD{v.dfC}</div>
                        <ul style={st.plainList}>
                          {(v.diff ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Version 1</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Version 2</dt>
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
                    <p style={st.smallMuted}>
                      A customer paid 7,500 before 1 January. The 30,000 due on 20 January became 12,500 on 24 February. Payroll and
                      suppliers did not change.
                    </p>
                  </>
                ) : null}
              </section>
              <div style={st.columns}>
                <div style={st.stack16min}>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Is anything hidden in the files?</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p id="fl1553" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.fT}
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.flP} onClick={v.flF} style={st.choice}>
                        {v.flT}
                      </button>
                    </div>
                    {v.flO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Protected items found in each place</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("46%")}>
                                  Place
                                </th>
                                <th scope="col" style={st.columnHead("30%", "right")}>
                                  Columns only hidden
                                </th>
                                <th scope="col" style={st.columnHead("24%", "right")}>
                                  New copy
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.files ?? []).map((r: Values, i0: number) => (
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
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Protected items found in each place</div>
                            <ul style={st.plainList}>
                              {(v.files ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Columns only hidden</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>New copy</dt>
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
                    <p style={st.tinyMutedText}>
                      The check looks for marked names and withheld amounts in simulated text. A purpose is checked for marked names,
                      payment numbers and amounts in digits only. The web app and API make no PDF, workbook or slides of a report today.
                    </p>
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Not available here</h3>
                    </div>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.stack6min}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="hi1553" style={st.buttonHeld}>
                            ⊘ Issue to S. Brandt
                          </button>
                        </div>
                        <p id="hi1553" style={st.tinyMuted}>
                          Unavailable, also after approval. No link or file is made. Someone without access may get a total from private
                          data only if the data owner approves that share: the person, the purpose and the end date.
                        </p>
                      </div>
                      <div style={st.stack6min}>
                        <div style={st.row}>
                          <button type="button" aria-disabled="true" aria-describedby="hn1553" style={st.buttonHeld}>
                            ⊘ Send the notice
                          </button>
                        </div>
                        <p id="hn1553" style={st.tinyMuted}>
                          Unavailable. The page only lists who would need one.
                        </p>
                      </div>
                    </div>
                  </section>
                </div>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Ways to share</h3>
                    <span style={st.pill}>Proposed, not in the product</span>
                  </div>
                  <p style={st.smallMuted}>Each way states the same eight facts. Open one to read them.</p>
                  <ul style={st.plainList}>
                    {(v.ways ?? []).map((v_0: Values, i0: number) => (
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
                </section>
              </div>
            </>
          ) : null}
          {v.shut ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>{v.shH}</h3>
              </div>
              <p id="x1553" tabIndex={-1} role="status" style={st.answer}>
                {v.shT}
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>{v.shP}</p>
            </section>
          ) : null}
          {v.non ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>No open copy for S. Brandt</h3>
                <span style={st.pill}>Demo data</span>
              </div>
              <p id="nt1553" tabIndex={-1} role="status" style={st.answer}>
                No copy has been prepared since CPY-0005 ended.
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                CPY-0005 ended on 10 Dec 2026, 17:00 UTC. RPT-0044 stays private: only R. Lindqvist, M. Haddad and A. Okafor can open it.
                Nobody outside has access.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.mk6} style={st.buttonPrimary}>
                  Prepare CPY-0006
                </button>
              </div>
              {v.m0 ? (
                <p id="m01553" tabIndex={-1} role="status" style={st.callout}>
                  {v.m0}
                </p>
              ) : null}
            </section>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  Acting as
                  <select value={v.who} onChange={v.setWho} id="who1553" style={st.input}>
                    <option value="RL">R. Lindqvist, analyst</option>
                    <option value="MH">M. Haddad, reviewer</option>
                    <option value="AO">A. Okafor, treasurer and owner</option>
                    <option value="KO">K. Osei, independent reviewer</option>
                    <option value="JP">J. Park, read-only</option>
                  </select>
                </label>
                {v.dcO ? (
                  <label style={st.fieldLabel}>
                    Marker hidden in the new copy
                    <select value={v.pl} onChange={v.setPl} id="pl1553" style={st.input}>
                      <option value="">Nowhere</option>
                      <option value="PDF properties">PDF properties</option>
                      <option value="PDF comments">PDF comments</option>
                      <option value="Attachments">Attachments</option>
                      <option value="Hidden workbook sheet">Hidden workbook sheet</option>
                      <option value="Workbook cells">Workbook cells</option>
                      <option value="Chart data">Chart data</option>
                      <option value="Alternative text">Alternative text</option>
                      <option value="File names">File names</option>
                    </select>
                  </label>
                ) : null}
              </div>
              {v.dcO ? (
                <label style={st.checkRow}>
                  <input type="checkbox" checked={!!v.cent} onChange={v.setCent} style={st.checkbox} />
                  Make the approved run differ by USD 0.01
                </label>
              ) : null}
              {v.dcR ? (
                <label style={st.checkRow}>
                  <input type="checkbox" checked={!!v.r135} onChange={v.setR135} style={st.checkbox} />
                  REV-0135, the review of version 2, is approved (test)
                </label>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.see ? (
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
                          <strong>Opening cash, net change, closing cash, receipts, payroll, suppliers, 13 weeks</strong>
                          <br />
                          report.figures[].value
                          <br />
                          <span style={st.muted}>
                            Demo figures from the finished 13-week cash review, #1550. Version 1 is its original forecast, known on 27 Nov
                            2026. Version 2 is its revised forecast, known on 14 Dec 2026. Source DS-052, demo cash records of Northwind.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Payroll by team and by person, people behind each figure</strong>
                          <br />
                          report.figures[].contributors
                          <br />
                          <span style={st.muted}>Fictional, chosen for this demo. Protected names are marked RESTRICTED.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Shown, withheld and refused</strong>
                          <br />
                          copy.sections, copy.withheld
                          <br />
                          <span style={st.muted}>
                            Calculated here with the rule proposed in pull request #1861: recipient copies. It is open, not merged.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Values worked out through net change or a single payment</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>Found by a wider check on this page. The code in #1861 does not have it.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Demo fingerprint</strong>
                          <br />
                          copy.fingerprint
                          <br />
                          <span style={st.muted}>
                            Calculated here from the figures, notes, recipient, purpose, end and policy. It is not a security seal.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Approval, end, revocation, replacement, read record</strong>
                          <br />
                          grant.expiresAt, grant.revokedAt, grant.replacedAt, read.outcome
                          <br />
                          <span style={st.muted}>Order of checks from #1861. Nothing in the product sets a revoked or replaced time.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Changes to source terms and passing on</strong>
                          <br />
                          source.terms
                          <br />
                          <span style={st.muted}>
                            Proposed in pull request #1850, open. DS-031 v3 forbids passing data on, also on the finished external model
                            review, #1546.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>31-day limit, 17:00 UTC, separate audience confirmation</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>Chosen for this demo. The owner has not decided them.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Data owner’s approval of each share, and a review for each use</strong>
                          <br />
                          None
                          <br />
                          <span style={st.muted}>
                            Decided by the owner on 25 Dec 2026. Legal counsel has not reviewed the sharing rule. Neither is built. This
                            page records no approval by the data owner: confirming the audience is not one. Who the data owner of DS-052 is,
                            is not recorded.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Five ways to share</strong>
                          <br />
                          sharing.method
                          <br />
                          <span style={st.muted}>
                            The eight labels are on the main branch, for data sharing. The texts here are adapted to a report.
                          </span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What you did in this demo</h3>
                  <button type="button" onClick={v.reset} style={st.button}>
                    Reset demo
                  </button>
                </div>
                {v.noP ? (
                  <>
                    {v.logNone ? (
                      <p style={st.smallMuted}>Nothing yet. Changes, decisions, test reads and refusals are listed here.</p>
                    ) : null}
                    <ul style={st.bulletList}>
                      {(v.log ?? []).map((l: Values, i0: number) => (
                        <li key={i0} className={css.num} style={st.anywhere}>
                          {l?.t}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
                {v.shut ? <p style={st.smallMuted}>Not shown. The list names parts of the report.</p> : null}
              </section>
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
            <h3 style={st.h18}>CPY-0006 waits for M. Haddad</h3>
          </div>
          <p style={st.lead}>
            A. Okafor has confirmed the audience. M. Haddad, the second reviewer, now approves this exact copy or asks for changes. The page
            checks the figures only. The source terms, S. Brandt’s identity and the data owner’s approval of this share are not checked.
            Approval does not send it: issuing is held.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the second approval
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
            <h3 style={st.h18}>No open copy for S. Brandt</h3>
          </div>
          <p style={st.lead}>
            CPY-0005 ended on 10 Dec 2026, and no copy has been prepared since. The report stays private to the three people who can open
            it.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page without an open copy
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
            <h3 style={st.h18}>Building the copy for S. Brandt</h3>
          </div>
          <p style={st.lead}>
            Choosing the figures the policy allows, then checking the totals and whether a withheld figure could be worked out. No figure is
            shown until every check is done. This state is for the demo; the check itself is instant.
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
            <h3 style={st.h18}>This report is not shared with J. Park</h3>
          </div>
          <p style={st.lead}>
            J. Park has no access to it. Nothing about the report is shown. A. Okafor, the owner, decides who has access. This access rule
            is part of the demo, not the product.
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimaryBase}>
              See the page as J. Park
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
            <h3 style={st.h18}>The approval ended when the copy changed</h3>
          </div>
          <p style={st.lead}>
            M. Haddad approved CPY-0006. Then R. Lindqvist changed the last day from 15 Jan 2027 to 14 Jan 2027. That is a different copy,
            so A. Okafor must confirm it again and M. Haddad must decide again.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the changed copy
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
            <h3 style={st.h18}>Access to CPY-0005 has ended</h3>
          </div>
          <p style={st.lead}>
            It ended on 10 Dec 2026, 17:00 UTC, so every later read is refused. S. Brandt opened it once, so a saved copy may exist.
            CPY-0006 is the new copy. It needs its own approval.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the ended copy
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1553() {
  return <IssueScreen issue={1553} screen={Screen} context={Context} view={View} />;
}
