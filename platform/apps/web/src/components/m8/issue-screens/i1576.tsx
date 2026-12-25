"use client";
// #1576 Institution budget and usage statement
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1576.mjs";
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
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.kaL} value={v.ka} note={v.kaS} />
          <Kpi label="Used" value={v.ku} note={v.kuS} />
          <Kpi label="Reserved" value={v.kr} note={v.krS} />
          <Kpi label="Needs a person" value={v.kn} note={v.knS} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.den ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Budget</h3>
                <span style={st.pill}>Access rule: proposed</span>
              </div>
              <p id="dn1576" tabIndex={-1} role="status" style={st.answerLarge}>
                There is nothing here for you to see.
              </p>
              <p style={st.text}>
                The budget page is not open to your role. A. Okafor, the administrator, decides who may see it. To continue in this demo,
                choose another person under Demo conditions.
              </p>
            </section>
          ) : null}
          {v.nop ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>What can be spent?</h3>
                <span style={st.pill}>Example</span>
              </div>
              <p id="no1576" tabIndex={-1} role="status" style={st.answerLarge}>
                Nothing can be shown. There is no approved package.
              </p>
              <p style={st.text}>
                A package needs an approver and a date. Without them there is no allowance, no amount, no statement and no price. A. Okafor,
                the budget owner, would have to approve one first.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.noGo} style={st.buttonPrimary}>
                  Go back to the approved demo package
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What can still be spent in December, and what needs a decision?</h3>
                  <span style={st.pill}>Demo data</span>
                </div>
                <p id="hd1576" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.late ? (
                  <div
                    style={{
                      border: "1px solid var(--wa)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                    }}
                  >
                    <p
                      id="lt1576"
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
                      {v.ltT}
                    </p>
                    <div style={st.row}>
                      <button type="button" onClick={v.ltGo} style={st.buttonPrimary}>
                        Let the two events arrive (simulated)
                      </button>
                    </div>
                  </div>
                ) : null}
                {v.mL ? (
                  <p id="ml1576" tabIndex={-1} role="status" style={st.callout}>
                    {v.mL}
                  </p>
                ) : null}
                <div role="img" aria-label={v.bA}>
                  <span
                    aria-hidden="true"
                    style={{
                      display: "flex",
                      height: "30px",
                      border: "1px solid var(--control-border)",
                      borderRadius: "4px",
                      overflow: "hidden",
                      background: "var(--bg)",
                    }}
                  >
                    <span style={{ width: v.bz?.u, background: "var(--prit)", flex: "none" }} />
                    <span
                      style={{
                        width: v.bz?.v,
                        background: "repeating-linear-gradient(45deg, var(--wa) 0 4px, var(--pwa) 4px 8px)",
                        flex: "none",
                      }}
                    />
                  </span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))", gap: "12px 20px" }}>
                  <div style={{ display: "flex", gap: "10px", minWidth: "0" }}>
                    <span
                      aria-hidden="true"
                      style={{
                        boxSizing: "border-box",
                        flex: "none",
                        marginTop: "3px",
                        width: "14px",
                        height: "14px",
                        borderRadius: "3px",
                        border: "1px solid var(--control-border)",
                        background: "var(--prit)",
                      }}
                    />
                    <span style={{ display: "flex", flexDirection: "column", minWidth: "0", fontSize: "13px", lineHeight: "1.5" }}>
                      <span>{v.buL}</span>
                      <strong className={css.num} style={{ fontSize: "16px" }}>
                        {v.bu}
                      </strong>
                      <span className={css.num} style={st.tinyNote}>
                        {v.buS}
                      </span>
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "10px", minWidth: "0" }}>
                    <span
                      aria-hidden="true"
                      style={{
                        boxSizing: "border-box",
                        flex: "none",
                        marginTop: "3px",
                        width: "14px",
                        height: "14px",
                        borderRadius: "3px",
                        border: "1px solid var(--control-border)",
                        background: "repeating-linear-gradient(45deg, var(--wa) 0 4px, var(--pwa) 4px 8px)",
                      }}
                    />
                    <span style={{ display: "flex", flexDirection: "column", minWidth: "0", fontSize: "13px", lineHeight: "1.5" }}>
                      <span>Reserved</span>
                      <strong className={css.num} style={{ fontSize: "16px" }}>
                        {v.br}
                      </strong>
                      <span className={css.num} style={st.tinyNote}>
                        {v.brS}
                      </span>
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "10px", minWidth: "0" }}>
                    <span
                      aria-hidden="true"
                      style={{
                        boxSizing: "border-box",
                        flex: "none",
                        marginTop: "3px",
                        width: "14px",
                        height: "14px",
                        borderRadius: "3px",
                        border: "1px solid var(--control-border)",
                        background: "var(--bg)",
                      }}
                    />
                    <span style={{ display: "flex", flexDirection: "column", minWidth: "0", fontSize: "13px", lineHeight: "1.5" }}>
                      <span>Available</span>
                      <strong className={css.num} style={{ fontSize: "16px" }}>
                        {v.ba}
                      </strong>
                      <span className={css.num} style={st.tinyNote}>
                        {v.baS}
                      </span>
                    </span>
                  </div>
                </div>
                <p style={st.small}>{v.bE}</p>
                <p style={st.text}>{v.nxL}</p>
              </section>
              {v.full ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Which decisions wait for a person?</h3>
                    <span style={st.pill}>Rights proposed, steps simulated</span>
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
                      <h4 style={st.h14}>{v.pfH}</h4>
                      <p
                        id="pr1576"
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
                        {v.pfT}
                      </p>
                      {v.pfO ? (
                        <>
                          {v.aP?.no ? (
                            <>
                              <p style={st.small}>{v.aP?.t}</p>
                              {v.aP?.sb ? (
                                <div style={st.row}>
                                  {v.aP?.m ? (
                                    <button type="button" onClick={v.aP?.sw} style={st.buttonPrimary}>
                                      {v.aP?.b}
                                    </button>
                                  ) : null}
                                  {v.aP?.l ? (
                                    <button type="button" onClick={v.aP?.sw} style={st.button}>
                                      {v.aP?.b}
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}
                            </>
                          ) : null}
                          {v.aP?.yes ? (
                            <>
                              <div role="group" aria-label="What the proof shows" style={st.wrap8}>
                                {(v.pfs ?? []).map((o: Values, i0: number) => (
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
                              {v.err?.pf ? (
                                <p role="alert" id="e-pf1576" style={st.fieldError}>
                                  {v.err?.pf}
                                </p>
                              ) : null}
                              <p style={st.smallMuted}>{v.pfW}</p>
                              <div style={st.row}>
                                {v.aP?.m ? (
                                  <button type="button" onClick={v.pfGo} style={st.buttonPrimary}>
                                    Record this proof (simulated)
                                  </button>
                                ) : null}
                                {v.aP?.l ? (
                                  <button type="button" onClick={v.pfGo} style={st.button}>
                                    Record this proof (simulated)
                                  </button>
                                ) : null}
                              </div>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {v.mP ? (
                        <p id="mp1576" tabIndex={-1} role="status" style={st.callout}>
                          {v.mP}
                        </p>
                      ) : null}
                    </div>
                    <div style={st.boxStrong}>
                      <h4 style={st.h14}>{v.dpH}</h4>
                      <p
                        id="dp1576"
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
                        {v.dpT}
                      </p>
                      {v.dpO ? (
                        <>
                          {v.aD?.no ? (
                            <>
                              <p style={st.small}>{v.aD?.t}</p>
                              {v.aD?.sb ? (
                                <div style={st.row}>
                                  {v.aD?.m ? (
                                    <button type="button" onClick={v.aD?.sw} style={st.buttonPrimary}>
                                      {v.aD?.b}
                                    </button>
                                  ) : null}
                                  {v.aD?.l ? (
                                    <button type="button" onClick={v.aD?.sw} style={st.button}>
                                      {v.aD?.b}
                                    </button>
                                  ) : null}
                                </div>
                              ) : null}
                            </>
                          ) : null}
                          {v.aD?.yes ? (
                            <>
                              <div role="group" aria-label="Your decision" style={st.wrap8}>
                                {(v.dvs ?? []).map((o: Values, i0: number) => (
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
                              {v.err?.dv ? (
                                <p role="alert" id="e-dv1576" style={st.fieldError}>
                                  {v.err?.dv}
                                </p>
                              ) : null}
                              {v.dvU ? (
                                <>
                                  <label style={st.fieldLabel}>
                                    Credit, USD
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      id="dc1576"
                                      value={v.dc}
                                      onChange={v.setDc}
                                      aria-invalid={v.inv?.err?.dc}
                                      aria-describedby="e-dc1576"
                                      style={st.input}
                                    />
                                  </label>
                                  {v.err?.dc ? (
                                    <p role="alert" id="e-dc1576" style={st.fieldError}>
                                      {v.err?.dc}
                                    </p>
                                  ) : null}
                                </>
                              ) : null}
                              <label style={st.fieldStack}>
                                Reason
                                <textarea
                                  id="dr1576"
                                  rows={2}
                                  maxLength={2000}
                                  value={v.dr}
                                  onChange={v.setDr}
                                  aria-invalid={v.inv?.err?.dr}
                                  aria-describedby="e-dr1576"
                                  style={st.textarea}
                                />
                              </label>
                              {v.err?.dr ? (
                                <p role="alert" id="e-dr1576" style={st.fieldError}>
                                  {v.err?.dr}
                                </p>
                              ) : null}
                              <p style={st.smallMuted}>{v.dvW}</p>
                              <div style={st.row}>
                                {v.aD?.m ? (
                                  <button type="button" onClick={v.dvGo} style={st.buttonPrimary}>
                                    Record the decision (simulated)
                                  </button>
                                ) : null}
                                {v.aD?.l ? (
                                  <button type="button" onClick={v.dvGo} style={st.button}>
                                    Record the decision (simulated)
                                  </button>
                                ) : null}
                              </div>
                            </>
                          ) : null}
                        </>
                      ) : null}
                      {v.mD ? (
                        <p id="md1576" tabIndex={-1} role="status" style={st.callout}>
                          {v.mD}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </section>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>How much is left in each project, and what do the reserved amounts wait for?</h3>
                  <span style={st.pill}>Demo data</span>
                </div>
                <p id="pj1576" tabIndex={-1} role="status" style={st.answer}>
                  {v.pjT}
                </p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.ptC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("35%")}>
                          Where
                        </th>
                        <th scope="col" style={st.columnHead("13%", "right")}>
                          Cap
                        </th>
                        <th scope="col" style={st.columnHead("13%", "right")}>
                          Used
                        </th>
                        <th scope="col" style={st.columnHead("13%", "right")}>
                          {v.crH}
                        </th>
                        <th scope="col" style={st.columnHead("13%", "right")}>
                          Reserved
                        </th>
                        <th scope="col" style={st.columnHead("13%", "right")}>
                          Available
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.rows ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            <span style={st.stack6}>
                              {r?.n}
                              <span
                                aria-hidden="true"
                                style={{
                                  display: "flex",
                                  height: "8px",
                                  border: "1px solid var(--control-border)",
                                  borderRadius: "4px",
                                  overflow: "hidden",
                                  background: "var(--bg)",
                                }}
                              >
                                <span style={{ width: r?.u, background: "var(--prit)", flex: "none" }} />
                                <span
                                  style={{
                                    width: r?.v,
                                    background: "repeating-linear-gradient(45deg, var(--wa) 0 4px, var(--pwa) 4px 8px)",
                                    flex: "none",
                                  }}
                                />
                              </span>
                            </span>
                          </th>
                          <td className={css.num} style={st.cellRight}>
                            {r?.a}
                          </td>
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
                    <div style={st.strong14}>{v.ptC}</div>
                    <ul style={st.plainList}>
                      {(v.rows ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>
                            <span style={st.stack6}>
                              {r?.n}
                              <span
                                aria-hidden="true"
                                style={{
                                  display: "flex",
                                  height: "8px",
                                  border: "1px solid var(--control-border)",
                                  borderRadius: "4px",
                                  overflow: "hidden",
                                  background: "var(--bg)",
                                }}
                              >
                                <span style={{ width: r?.u, background: "var(--prit)", flex: "none" }} />
                                <span
                                  style={{
                                    width: r?.v,
                                    background: "repeating-linear-gradient(45deg, var(--wa) 0 4px, var(--pwa) 4px 8px)",
                                    flex: "none",
                                  }}
                                />
                              </span>
                            </span>
                          </div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Cap</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.a}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Used</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>{v.crH}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Reserved</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Available</dt>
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
                {v.only ? <p style={st.small}>{v.hid}</p> : null}
                <h4 style={st.h14}>{v.rvH}</h4>
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
                    gap: "12px",
                  }}
                >
                  {(v.rv ?? []).map((r: Values, i0: number) => (
                    <li
                      key={i0}
                      style={{
                        border: "1px solid var(--control-border)",
                        borderRadius: "8px",
                        padding: "12px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        fontSize: "13px",
                        lineHeight: "1.5",
                        minWidth: "0",
                      }}
                    >
                      <strong className={css.num} style={{ fontSize: "14px" }}>
                        {r?.n}
                      </strong>
                      <span style={{ fontWeight: "600", color: r?.c }}>{r?.s}</span>
                      <span>{r?.w}</span>
                      <span style={st.muted}>{r?.q}</span>
                      {r?.can ? (
                        <div style={st.row}>
                          <button type="button" onClick={r?.go} style={st.button}>
                            {r?.b}
                          </button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {v.mC ? (
                  <p id="mc1576" tabIndex={-1} role="status" style={st.callout}>
                    {v.mC}
                  </p>
                ) : null}
                {v.some ? (
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.ruP} onClick={v.ruF} style={st.choice}>
                      {v.ruT}
                    </button>
                    {v.full ? (
                      <button type="button" aria-pressed={v.rzP} onClick={v.rzF} style={st.choice}>
                        {v.rzT}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {v.rzO ? (
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Dispute a charge</h4>
                    {v.rzN ? <p style={st.small}>Every charged line is already disputed or fully credited.</p> : null}
                    {v.rzY ? (
                      <>
                        <p
                          id="rzb1576"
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
                          Choose the charged line.
                        </p>
                        <div role="group" aria-label="Charged line to dispute" style={st.wrap8}>
                          {(v.rzs ?? []).map((o: Values, i0: number) => (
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
                        {v.err?.rz ? (
                          <p role="alert" id="e-rz1576" style={st.fieldError}>
                            {v.err?.rz}
                          </p>
                        ) : null}
                        <label style={st.fieldStack}>
                          Why is this charge wrong?
                          <textarea
                            id="rr1576"
                            rows={2}
                            maxLength={2000}
                            value={v.rr}
                            onChange={v.setRr}
                            aria-invalid={v.inv?.err?.rr}
                            aria-describedby="e-rr1576"
                            style={st.textarea}
                          />
                        </label>
                        {v.err?.rr ? (
                          <p role="alert" id="e-rr1576" style={st.fieldError}>
                            {v.err?.rr}
                          </p>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.rzGo} style={st.button}>
                            Raise the dispute (simulated)
                          </button>
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : null}
                {v.ruO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.ruC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("26%")}>
                              Run
                            </th>
                            <th scope="col" style={st.columnHead("26%")}>
                              State
                            </th>
                            <th scope="col" style={st.columnHead("12%", "right")}>
                              Cost
                            </th>
                            <th scope="col" style={st.columnHead("12%", "right")}>
                              Charged
                            </th>
                            <th scope="col" style={st.columnHead("12%", "right")}>
                              Reserved
                            </th>
                            <th scope="col" style={st.columnHead("12%", "right")}>
                              Released
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.runs ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.n}
                                <span style={{ display: "block", fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>{r?.s}</span>
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.a}
                              </td>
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
                        <div style={st.strong14}>{v.ruC}</div>
                        <ul style={st.plainList}>
                          {(v.runs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>
                                {r?.n}
                                <span style={{ display: "block", fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>{r?.s}</span>
                              </div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>State</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.a}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Cost</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Charged</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Reserved</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Released</dt>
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
                    <p style={st.smallMuted}>
                      Cost is what a run used, with every attempt. Charged is what counts as used. Released is the cap less the charge.
                    </p>
                  </>
                ) : null}
              </section>
              {v.some ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>{v.exH}</h3>
                    <span style={st.pill}>Demo data</span>
                  </div>
                  <ul style={st.plainList}>
                    <li style={st.disclosure}>
                      <button type="button" id={v.x1?.id} aria-expanded={v.x1?.exp} onClick={v.x1?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{v.x1?.t}</span>
                            <span style={st.tinyMutedAny}>{v.x1?.s}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: v.x1?.col }}>{v.x1?.st}</span>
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
                          style={{ flex: "none", transform: `rotate(${v.x1?.rot})` }}
                        >
                          <path d="M4 7l5 5 5-5" />
                        </svg>
                      </button>
                      {v.x1?.open ? (
                        <div style={st.disclosureBody}>
                          <dl style={st.factList}>
                            {(v.x1?.d ?? []).map((d: Values, i0: number) => (
                              <div key={i0} style={st.factRow}>
                                <dt style={st.factLabel}>{d?.k}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {d?.v}
                                </dd>
                              </div>
                            ))}
                          </dl>
                          <p style={st.small}>{v.x1?.p}</p>
                        </div>
                      ) : null}
                    </li>
                    <li style={st.disclosure}>
                      <button type="button" id={v.x2?.id} aria-expanded={v.x2?.exp} onClick={v.x2?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{v.x2?.t}</span>
                            <span style={st.tinyMutedAny}>{v.x2?.s}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: v.x2?.col }}>{v.x2?.st}</span>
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
                          style={{ flex: "none", transform: `rotate(${v.x2?.rot})` }}
                        >
                          <path d="M4 7l5 5 5-5" />
                        </svg>
                      </button>
                      {v.x2?.open ? (
                        <div style={st.disclosureBody}>
                          <dl style={st.factList}>
                            {(v.x2?.d ?? []).map((d: Values, i0: number) => (
                              <div key={i0} style={st.factRow}>
                                <dt style={st.factLabel}>{d?.k}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {d?.v}
                                </dd>
                              </div>
                            ))}
                          </dl>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>{v.x2C}</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("40%")}>
                                    15 Dec 2026, UTC
                                  </th>
                                  <th scope="col" style={st.columnHead("20%", "right")}>
                                    Used
                                  </th>
                                  <th scope="col" style={st.columnHead("20%", "right")}>
                                    Reserved
                                  </th>
                                  <th scope="col" style={st.columnHead("20%", "right")}>
                                    Available
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.x2r ?? []).map((r: Values, i0: number) => (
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
                              <div style={st.strong14}>{v.x2C}</div>
                              <ul style={st.plainList}>
                                {(v.x2r ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Used</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Reserved</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.c}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Available</dt>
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
                      ) : null}
                    </li>
                    {v.full ? (
                      <li style={st.disclosure}>
                        <button type="button" id={v.x3?.id} aria-expanded={v.x3?.exp} onClick={v.x3?.tog} style={st.disclosureButton}>
                          <span style={st.disclosureText}>
                            <span style={st.stackMin}>
                              <span style={st.strong14}>{v.x3?.t}</span>
                              <span style={st.tinyMutedAny}>{v.x3?.s}</span>
                            </span>
                            <span style={{ fontSize: "13px", fontWeight: "600", color: v.x3?.col }}>{v.x3?.st}</span>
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
                            style={{ flex: "none", transform: `rotate(${v.x3?.rot})` }}
                          >
                            <path d="M4 7l5 5 5-5" />
                          </svg>
                        </button>
                        {v.x3?.open ? (
                          <div style={st.disclosureBody}>
                            {(v.dps ?? []).map((q: Values, i0: number) => (
                              <div key={i0} style={st.stack8}>
                                <h4 style={st.h14}>{q?.h}</h4>
                                <dl style={st.factList}>
                                  {(q?.d ?? []).map((d: Values, i2: number) => (
                                    <div key={i2} style={st.factRow}>
                                      <dt style={st.factLabel}>{d?.k}</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {d?.v}
                                      </dd>
                                    </div>
                                  ))}
                                </dl>
                              </div>
                            ))}
                            <p style={st.smallMuted}>
                              An open dispute changes no figure. Only an upheld dispute gives a credit. A cancelled run and a run without
                              proof are different cases: they were never charged.
                            </p>
                          </div>
                        ) : null}
                      </li>
                    ) : null}
                  </ul>
                </section>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Can the December statement be closed?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="sq1576" tabIndex={-1} role="status" style={st.answer}>
                  {v.sqT}
                </p>
                <p style={st.text}>{v.sqP}</p>
                {v.bad ? (
                  <div
                    id="bd1576"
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
                    <strong>The statement could not be made.</strong>
                    <span>No part of it was kept. The figures did not change.</span>
                    <div style={st.row}>
                      <button type="button" onClick={v.mkGo} style={st.buttonPrimary}>
                        Make the statement again
                      </button>
                    </div>
                  </div>
                ) : null}
                {v.nbad ? (
                  <div style={st.row}>
                    {v.mk?.m ? (
                      <button type="button" onClick={v.mkGo} style={st.buttonPrimary}>
                        {v.mkB}
                      </button>
                    ) : null}
                    {v.mk?.l ? (
                      <button type="button" onClick={v.mkGo} style={st.button}>
                        {v.mkB}
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {v.mS ? (
                  <p id="ms1576" tabIndex={-1} role="status" style={st.callout}>
                    {v.mS}
                  </p>
                ) : null}
                {v.doc ? (
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>{v.dcH}</h4>
                    <p
                      id="ds1576"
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
                      {v.dcS}
                    </p>
                    <dl style={st.factList}>
                      {(v.dcD ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <h4 style={st.h14}>Would a changed copy be noticed?</h4>
                    <div role="group" aria-label="Checks of the statement" style={st.wrap8}>
                      {(v.cks ?? []).map((o: Values, i0: number) => (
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
                      id="ck1576"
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
                      {v.ckT}
                    </p>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.slP} onClick={v.slF} style={st.choice}>
                        {v.slT}
                      </button>
                    </div>
                    {v.slO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>{v.slC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("26%")}>
                                  Entry
                                </th>
                                <th scope="col" style={st.columnHead("26%")}>
                                  State
                                </th>
                                <th scope="col" style={st.columnHead("12%", "right")}>
                                  Cost
                                </th>
                                <th scope="col" style={st.columnHead("12%", "right")}>
                                  Charged
                                </th>
                                <th scope="col" style={st.columnHead("12%", "right")}>
                                  Reserved
                                </th>
                                <th scope="col" style={st.columnHead("12%", "right")}>
                                  {v.crH}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.slr ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.n}
                                    <span style={{ display: "block", fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>
                                      {r?.s}
                                    </span>
                                  </th>
                                  <td className={css.num} style={st.cell}>
                                    {r?.a}
                                  </td>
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
                            <div style={st.strong14}>{v.slC}</div>
                            <ul style={st.plainList}>
                              {(v.slr ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>
                                    {r?.n}
                                    <span style={{ display: "block", fontSize: "12px", fontWeight: "400", color: "var(--mu)" }}>
                                      {r?.s}
                                    </span>
                                  </div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>State</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.a}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Cost</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Charged</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Reserved</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>{v.crH}</dt>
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
                        {v.slD ? (
                          <>
                            <h4 style={st.h14}>Disputes in this statement</h4>
                            {(v.sld ?? []).map((q: Values, i0: number) => (
                              <div key={i0} style={st.stack8}>
                                <strong style={{ fontSize: "13px" }}>{q?.h}</strong>
                                <dl style={st.factList}>
                                  {(q?.d ?? []).map((d: Values, i2: number) => (
                                    <div key={i2} style={st.factRow}>
                                      <dt style={st.factLabel}>{d?.k}</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {d?.v}
                                      </dd>
                                    </div>
                                  ))}
                                </dl>
                              </div>
                            ))}
                          </>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                ) : null}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>What is in the statement, and who reads it</h4>
                    <p style={st.small}>
                      Only the person who makes the statement reads it, inside GeFi, to check the budget. It holds runs, projects, attempts,
                      states and amounts{v.stD}, but no financial result, input or file name. Where it is stored, for how long, and how it
                      is withdrawn are not decided.
                    </p>
                  </div>
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>⊘ Buying and paying: unavailable</h4>
                    <p style={st.small}>
                      There is no checkout, price, invoice, bank detail, payment, refund or payout here. No real offer has been approved.
                      This is a usage statement, not a bill, and nothing is sent.
                    </p>
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What does the package permit, and is it checked?</h3>
                  <span style={st.pill}>Checks proposed, not in the product</span>
                </div>
                <p id="pk1576" tabIndex={-1} role="status" style={st.answer}>
                  {v.pkT}
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack8min}>
                    <h4 style={st.h14}>{v.pkH}</h4>
                    <dl style={st.factList}>
                      {(v.pkD ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", minWidth: "0" }}>
                    <h4 style={st.h14}>Try a reservation</h4>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 140px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      {v.full ? (
                        <label style={st.fieldLabel}>
                          Project
                          <select value={v.tp} onChange={v.setTp} id="tp1576" style={st.input}>
                            <option value="PRJ-014">PRJ-014</option>
                            <option value="PRJ-019">PRJ-019</option>
                            <option value="PRJ-023">PRJ-023</option>
                          </select>
                        </label>
                      ) : null}
                      <label style={st.fieldLabel}>
                        Amount, USD
                        <input
                          type="text"
                          inputMode="decimal"
                          id="ta1576"
                          value={v.ta}
                          onChange={v.setTa}
                          aria-invalid={v.inv?.taE}
                          aria-describedby="e-ta1576"
                          style={st.input}
                        />
                      </label>
                    </div>
                    {v.taE ? (
                      <p role="alert" id="e-ta1576" style={st.fieldError}>
                        {v.taE}
                      </p>
                    ) : null}
                    {v.full ? (
                      <label style={st.fieldLabel}>
                        Situation
                        <select value={v.sit} onChange={v.setSit} id="si1576" style={st.input}>
                          <option value="now">As it is now</option>
                          <option value="full">What if every seat is taken?</option>
                          <option value="calls">What if today’s calls are used up?</option>
                          <option value="jan">What if it were 1 Jan 2027?</option>
                        </select>
                      </label>
                    ) : null}
                    <p id="tr1576" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.trT}
                    </p>
                    <p style={st.smallMuted}>{v.trN}</p>
                  </div>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.ckC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("18%")}>
                          When
                        </th>
                        <th scope="col" style={st.columnHead("34%")}>
                          What is checked
                        </th>
                        <th scope="col" style={st.columnHead("30%")}>
                          {v.ckH}
                        </th>
                        <th scope="col" style={st.columnHead("18%")}>
                          In the product today
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.chk ?? []).map((r: Values, i0: number) => (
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
                            Not checked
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
                      {(v.chk ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What is checked</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>{v.ckH}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>In the product today</dt>
                              <dd className={css.num} style={st.factValue}>
                                Not checked
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div style={st.row}>
                  <button type="button" aria-pressed={v.smP} onClick={v.smF} style={st.choice}>
                    {v.smT}
                  </button>
                  <button type="button" aria-pressed={v.flP} onClick={v.flF} style={st.choice}>
                    {v.flT}
                  </button>
                </div>
                {v.smO ? (
                  <div
                    style={{
                      border: "1px dashed var(--control-border)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      minWidth: "0",
                    }}
                  >
                    <h4 style={st.h14}>{v.smH}</h4>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.smC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("40%")}>
                              Limit
                            </th>
                            <th scope="col" style={st.columnHead("30%")}>
                              Now
                            </th>
                            <th scope="col" style={st.columnHead("30%")}>
                              Draft
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.smR ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>{v.smC}</div>
                        <ul style={st.plainList}>
                          {(v.smR ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Now</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Draft</dt>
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
                    <div role="group" aria-label="December records under the smaller package" style={st.wrap8}>
                      {(v.kps ?? []).map((o: Values, i0: number) => (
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
                      id="kp1576"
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
                      {v.kpT}
                    </p>
                  </div>
                ) : null}
                {v.flO ? (
                  <div
                    style={{
                      border: "1px dashed var(--control-border)",
                      borderRadius: "8px",
                      padding: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                      minWidth: "0",
                    }}
                  >
                    <h4 style={st.h14}>What if failed runs were charged?</h4>
                    <p
                      id="fl1576"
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
                      {v.flX}
                    </p>
                    <p style={st.smallMuted}>
                      The two proposals disagree on this. The package rule here says not charged. The owner of GeFi has to decide.
                    </p>
                  </div>
                ) : null}
              </section>
              {v.big ? (
                <>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Is any run charged twice when messages repeat or arrive late?</h3>
                      <span style={st.pill}>Proposed rule, simulated here</span>
                    </div>
                    <p id="ts1576" tabIndex={-1} role="status" style={st.answer}>
                      {v.tsT}
                    </p>
                    <div role="group" aria-label="How the messages arrive" style={st.wrap8}>
                      {(v.tss ?? []).map((o: Values, i0: number) => (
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
                    <p style={st.small}>{v.tsP}</p>
                    {v.tsY ? (
                      <div style={st.row}>
                        <button type="button" aria-pressed={v.tqP} onClick={v.tqF} style={st.choice}>
                          {v.tqT}
                        </button>
                      </div>
                    ) : null}
                    {v.tsO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>{v.tsC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Run
                                </th>
                                <th scope="col" style={st.columnHead("34%")}>
                                  What happened
                                </th>
                                <th scope="col" style={st.columnHead("16%", "right")}>
                                  Expected
                                </th>
                                <th scope="col" style={st.columnHead("16%", "right")}>
                                  Charged
                                </th>
                                <th scope="col" style={st.columnHead("16%")}>
                                  Match
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.tsR ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>{v.tsC}</div>
                            <ul style={st.plainList}>
                              {(v.tsR ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>What happened</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Expected</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Charged</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Match</dt>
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
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What does one reviewed workflow cost?</h3>
                      <span style={st.pill}>Contains estimates</span>
                    </div>
                    <p id="wf1576" tabIndex={-1} role="status" style={st.answer}>
                      {v.wfT}
                    </p>
                    {v.wcY ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                        <div role="group" aria-label="Records to use" style={st.wrap8}>
                          {(v.wfs ?? []).map((o: Values, i0: number) => (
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
                        <button type="button" aria-pressed={v.wqP} onClick={v.wqF} style={st.choice}>
                          {v.wqT}
                        </button>
                      </div>
                    ) : null}
                    {v.wfO2 ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Demo costs, December 2026 so far</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("25%")}>
                                  Kind of cost
                                </th>
                                <th scope="col" style={st.columnHead("25%")}>
                                  So far
                                </th>
                                <th scope="col" style={st.columnHead("25%")}>
                                  Low use, assumed
                                </th>
                                <th scope="col" style={st.columnHead("25%")}>
                                  High support, assumed
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.wfR ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Demo costs, December 2026 so far</div>
                            <ul style={st.plainList}>
                              {(v.wfR ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>So far</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Low use, assumed</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>High support, assumed</dt>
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
                    <p style={st.smallMuted}>{v.wfP}</p>
                  </section>
                </>
              ) : null}
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1576" style={st.input}>
                  <option value="okafor">A. Okafor, treasurer and budget owner</option>
                  <option value="haddad">M. Haddad, reviewer</option>
                  <option value="lindqvist">R. Lindqvist, analyst</option>
                  <option value="weber">T. Weber, independent validator</option>
                  <option value="osei">K. Osei, independent reviewer</option>
                  <option value="park">J. Park, read-only</option>
                </select>
              </label>
              {v.ok ? (
                <div style={st.row}>
                  <button type="button" onClick={v.noOn} style={st.button}>
                    Show the page without an approved package
                  </button>
                </div>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.nden ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? <p style={st.smallMuted}>{v.lgN}</p> : null}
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
                          <strong>Used, reserved, available, charge of each run</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            Worked out on this page from the invented runs you can see here. The event and charging rules follow open pull
                            request #2047, revision 421e80bd3, checked on 24 Dec 2026. A copy of the rules agreed with it in 6,000 random
                            cases. That code is proposed, tested on its own, and not part of the running product.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Money held for a run, settlement and release</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            The idea comes from #1933, which sits inside open pull request #1864, revision 018c8e758. Proposed code, not on
                            main.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Where this page differs from the proposed code</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            #2047 has one fixed price for each job and counts the allowance in jobs. Here a run is charged at its settled
                            cost and the allowance is money. #1933 lets every settled cost use the budget, also of a failed run. Who may
                            decide a dispute is new here.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>RUN-2361, SET-0158, RUN-2360</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            The same demo runs as on the pages for cost quotes (#1523) and background jobs (#1522).
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Budget page</strong>
                          <br />
                          /admin/budget, proposed
                          <br />
                          <span style={st.muted}>
                            The product has a read-only administration page and no budget page, package, project cap or dispute. The draft
                            pilot terms say a fixed fee and no usage billing, so nothing here is planned for the first pilot.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Fingerprint</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            16 characters worked out on this page. It changes when the content changes. It is not a security seal.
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
            <h3 style={st.h18}>{v.nxt?.h}</h3>
          </div>
          <p style={st.lead}>{v.nxt?.p}</p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              {v.nxt?.b}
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
            <h3 style={st.h18}>{v.empT?.h}</h3>
          </div>
          <p style={st.lead}>{v.empT?.p}</p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimary}>
              {v.empT?.b}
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
            <h3 style={st.h18}>{v.ldT?.h}</h3>
          </div>
          <p style={st.lead}>{v.ldT?.p}</p>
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
            <h3 style={st.h18}>There is nothing here for you to see</h3>
          </div>
          <p style={st.lead}>The budget page is not open to this role. A. Okafor, the administrator, decides who may see it.{v.dnX}</p>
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
            <h3 style={st.h18}>{v.staT?.h}</h3>
          </div>
          <p style={st.lead}>{v.staT?.p}</p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              {v.staT?.b}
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
            <h3 style={st.h18}>{v.recT?.h}</h3>
          </div>
          <p style={st.lead}>{v.recT?.p}</p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              {v.recT?.b}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1576() {
  return <IssueScreen issue={1576} screen={Screen} context={Context} view={View} />;
}
