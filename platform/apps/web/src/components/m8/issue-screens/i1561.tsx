"use client";
// #1561 Credit validation by cohort, exit and recovery date
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1561.mjs";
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
        <div style={st.tinyNote}>/evaluation</div>
        <h2 style={st.title}>Credit evaluation EVAL-1561 (demo)</h2>
        <p style={st.intro}>
          A synthetic credit study, opened from PRJ-014. It shows whether loans made in four different months support the default rates a
          model predicted for them. All loans are invented.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label={<>All four cohorts, {v.hzT}</>} value={v.k1} note={v.k1s} />
          <Kpi label={<>Selected: {v.cN}</>} value={v.k2} note={v.k2s} />
          <Kpi label={<>Observed default rate, {v.cN}</>} value={v.k3} note={v.k3s} />
          <Kpi label={<>Outcomes known, {v.cN}</>} value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Does the predicted default rate stand up?</h3>
              <span style={st.pill}>Recorded demo data, proposed check</span>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
                gap: "12px",
                alignItems: "end",
              }}
            >
              <label style={st.fieldLabel}>
                Loans made in
                <select value={v.co} onChange={v.setCo} id="co1561" style={st.input}>
                  <option value="a">January 2024</option>
                  <option value="b">March 2024</option>
                  <option value="c">June 2024</option>
                  <option value="d">March 2025</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Time allowed to default
                <select value={v.hz} onChange={v.setHz} id="hz1561" style={st.input}>
                  <option value="24">24 months</option>
                  <option value="12">12 months</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                What counts as default
                <select value={v.df} onChange={v.setDf} id="df1561" style={st.input}>
                  <option value="p">90 or more days past due</option>
                  <option value="c">Charged off (proposed)</option>
                </select>
              </label>
            </div>
            <p id="hd1561" tabIndex={-1} role="status" style={st.answerLarge}>
              {v.hT}
            </p>
            <p style={st.text}>{v.hP}</p>
            <p style={st.text}>{v.hO}</p>
            {v.two ? (
              <>
                <div role="group" aria-label="Attempt" style={st.wrap8}>
                  {(v.atl ?? []).map((o: Values, i0: number) => (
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
                <p style={st.smallMuted}>{v.atP}</p>
              </>
            ) : null}
            {v.late ? (
              <div
                id="late1561"
                tabIndex={-1}
                role="status"
                style={{
                  border: "1px solid var(--wa)",
                  borderRadius: "8px",
                  padding: "12px",
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "10px 16px",
                  fontSize: "14px",
                  lineHeight: "1.5",
                }}
              >
                <span style={{ flex: "1 1 300px", minWidth: "0" }}>
                  <strong>Newer outcomes exist.</strong> {v.lateT}
                </span>
                <div style={st.row}>
                  <button type="button" onClick={v.again} style={st.buttonPrimary}>
                    Evaluate again as of 15 Dec (demo)
                  </button>
                </div>
              </div>
            ) : null}
            {v.mE ? (
              <p id="me1561" tabIndex={-1} role="status" style={st.callout}>
                {v.mE}
              </p>
            ) : null}
            {v.cmp ? (
              <>
                <div role="group" aria-label="Show as" style={st.wrap8}>
                  {(v.views ?? []).map((o: Values, i0: number) => (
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
                {v.vC ? (
                  <>
                    <ul style={st.plainList}>
                      {(v.cal ?? []).map((r: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            border: `1px solid ${r?.bd}`,
                            borderRadius: "8px",
                            padding: "10px 12px",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "8px 16px",
                            alignItems: "center",
                          }}
                        >
                          <div
                            style={{
                              flex: "1.3 1 230px",
                              minWidth: "0",
                              display: "flex",
                              flexDirection: "column",
                              gap: "2px",
                              fontSize: "13px",
                              lineHeight: "1.5",
                            }}
                          >
                            <strong style={{ fontSize: "14px" }}>
                              {r?.m}: {r?.v}
                            </strong>
                            <span className={css.num} style={st.muted}>
                              {r?.tx}
                            </span>
                          </div>
                          <div style={{ flex: "1 1 260px", minWidth: "0" }}>
                            {r?.ok ? (
                              <div
                                aria-hidden="true"
                                style={{
                                  position: "relative",
                                  height: "34px",
                                  borderRadius: "6px",
                                  background: "var(--bg)",
                                  border: "1px solid var(--ln)",
                                }}
                              >
                                <span
                                  style={{
                                    position: "absolute",
                                    top: "11px",
                                    height: "12px",
                                    left: r?.l,
                                    width: r?.w,
                                    borderRadius: "6px",
                                    background: "var(--control-border)",
                                  }}
                                />
                                <span
                                  style={{
                                    position: "absolute",
                                    top: "11px",
                                    width: "12px",
                                    height: "12px",
                                    marginLeft: "-6px",
                                    left: r?.o,
                                    borderRadius: "99px",
                                    background: "var(--prit)",
                                  }}
                                />
                                <span
                                  style={{
                                    position: "absolute",
                                    top: "3px",
                                    width: "3px",
                                    height: "28px",
                                    marginLeft: "-1px",
                                    left: r?.p,
                                    background: "var(--wa)",
                                  }}
                                />
                              </div>
                            ) : null}
                            {r?.no ? <p style={st.smallMuted}>Nothing to draw yet.</p> : null}
                          </div>
                          <button
                            type="button"
                            aria-label={`Show evidence for ${r?.m}`}
                            onClick={r?.go}
                            style={{
                              minHeight: "44px",
                              padding: "0 14px",
                              borderRadius: "8px",
                              border: "1px solid var(--control-border)",
                              background: "transparent",
                              color: "var(--tx)",
                              font: "inherit",
                              fontSize: "13px",
                              fontWeight: "600",
                              cursor: "pointer",
                            }}
                          >
                            Show evidence
                          </button>
                        </li>
                      ))}
                    </ul>
                    <ul
                      style={{
                        listStyle: "none",
                        margin: "0",
                        padding: "0",
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "6px 20px",
                        fontSize: "12px",
                        color: "var(--mu)",
                      }}
                    >
                      <li style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <span
                          aria-hidden="true"
                          style={{ width: "12px", height: "12px", borderRadius: "99px", background: "var(--prit)" }}
                        />
                        <span>Observed among known outcomes</span>
                      </li>
                      <li style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <span
                          aria-hidden="true"
                          style={{ width: "28px", height: "12px", borderRadius: "6px", background: "var(--control-border)" }}
                        />
                        <span>Likely range (95% interval)</span>
                      </li>
                      <li style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <span aria-hidden="true" style={{ width: "3px", height: "20px", background: "var(--wa)" }} />
                        <span>Predicted</span>
                      </li>
                      <li>Each bar runs from 0% to 70%.</li>
                    </ul>
                  </>
                ) : null}
                {v.vT ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>
                          Predicted and observed default, {v.hzT}, data as of {v.asT}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("13%")}>
                              Loans made in
                            </th>
                            <th scope="col" style={st.columnHead("19%")}>
                              Defaults
                            </th>
                            <th scope="col" style={st.columnHead("16%")}>
                              Likely range (95%)
                            </th>
                            <th scope="col" style={st.columnHead("11%")}>
                              Predicted
                            </th>
                            <th scope="col" style={st.columnHead("11%")}>
                              Error score
                            </th>
                            <th scope="col" style={st.columnHead("11%")}>
                              Simple guess
                            </th>
                            <th scope="col" style={st.columnHead("19%")}>
                              Result
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.cal ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.m}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.d}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.ci}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.pr}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.b}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.bb}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.v}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>
                          Predicted and observed default, {v.hzT}, data as of {v.asT}
                        </div>
                        <ul style={st.plainList}>
                          {(v.cal ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.m}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Defaults</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Likely range (95%)</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.ci}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Predicted</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.pr}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Error score</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Simple guess</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.bb}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Result</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.v}
                                  </dd>
                                </div>
                              </dl>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <p style={st.smallMuted}>
                      The error score (Brier) measures how far predictions were from outcomes; lower is better. The simple guess always
                      predicts the training default rate, {v.bas}.
                    </p>
                  </>
                ) : null}
              </>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Evidence for loans made in {v.cN}</h3>
              <span style={st.pill}>Recorded demo data, proposed check</span>
            </div>
            <p id="ev1561" tabIndex={-1} role="status" style={st.textStrong}>
              {v.evT}
            </p>
            <div style={st.columns}>
              <div style={st.stack12min}>
                <dl style={st.factList}>
                  {(v.evL ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                {v.cmp ? <p style={st.small}>{v.brT}</p> : null}
              </div>
              {v.cmp ? (
                <div style={st.stack12min}>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Rules fixed before scoring</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("46%")}>
                            Rule
                          </th>
                          <th scope="col" style={st.columnHead("35%")}>
                            Found
                          </th>
                          <th scope="col" style={st.columnHead("19%")}>
                            Met?
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.rules ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Rules fixed before scoring</div>
                      <ul style={st.plainList}>
                        {(v.rules ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Found</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Met?</dt>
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
                  <p style={st.smallMuted}>Demo values, not a policy. They cannot be changed after scoring.</p>
                </div>
              ) : null}
            </div>
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Which rows counted</h3>
              <span style={st.pill}>Recorded demo data</span>
            </div>
            {v.wide ? (
              <table className={css.table} style={st.table}>
                <caption style={st.caption}>
                  Rows received, {v.hzT}, data as of {v.asT}
                </caption>
                <thead>
                  <tr>
                    <th scope="col" style={st.columnHead("12%")}>
                      Loans made in
                    </th>
                    <th scope="col" style={st.columnHead("10%", "right")}>
                      Received
                    </th>
                    <th scope="col" style={st.columnHead("8%", "right")}>
                      Known
                    </th>
                    <th scope="col" style={st.columnHead("8%", "right")}>
                      Too early
                    </th>
                    <th scope="col" style={st.columnHead("12%", "right")}>
                      Not published
                    </th>
                    <th scope="col" style={st.columnHead("8%", "right")}>
                      Set aside
                    </th>
                    <th scope="col" style={st.columnHead("13%")}>
                      Period ends
                    </th>
                    <th scope="col" style={st.columnHead("29%")}>
                      Outcomes published by
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(v.rw ?? []).map((r: Values, i0: number) => (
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
                      <td className={css.num} style={st.cell}>
                        {r?.g}
                      </td>
                      <td className={css.num} style={st.cell}>
                        {r?.h}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {v.narrow ? (
              <div style={st.stack8}>
                <div style={st.strong14}>
                  Rows received, {v.hzT}, data as of {v.asT}
                </div>
                <ul style={st.plainList}>
                  {(v.rw ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.item}>
                      <div style={st.strong}>{r?.a}</div>
                      <dl style={st.factList}>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Received</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.b}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Known</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.c}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Too early</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.d}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Not published</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.e}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Set aside</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.f}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Period ends</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.g}
                          </dd>
                        </div>
                        <div style={st.factRow}>
                          <dt style={st.factLabel}>Outcomes published by</dt>
                          <dd className={css.num} style={st.factValue}>
                            {r?.h}
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <button
              type="button"
              id="spB1561"
              aria-expanded={v.spX}
              onClick={v.spF}
              style={{
                minHeight: "44px",
                padding: "8px 14px",
                borderRadius: "8px",
                border: "1px solid var(--control-border)",
                background: "transparent",
                color: "var(--tx)",
                font: "inherit",
                fontSize: "13px",
                lineHeight: "1.45",
                fontWeight: "600",
                cursor: "pointer",
                textAlign: "left",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <span>How rows are split and set aside</span>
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
                style={{ flex: "none", transform: `rotate(${v.spR})` }}
              >
                <path d="M4 7l5 5 5-5" />
              </svg>
            </button>
            {v.spO ? (
              <>
                <p style={st.small}>{v.rwT}</p>
                <ul style={st.bulletList}>
                  <li>Loans made before 1 Jan 2024 are for training only. Later loans are for testing only.</li>
                  <li>A borrower used in training is not used in testing.</li>
                  <li>A repeated loan loses every copy. A loan whose inputs were changed later is set aside.</li>
                  <li>A missing outcome is never counted as “no default”.</li>
                </ul>
              </>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What happened to the loans made in {v.cN}?</h3>
              <span style={st.pill}>{v.xTag}</span>
            </div>
            {v.xNo ? (
              <>
                <p id="xn1561" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.xnT}
                </p>
                <div style={st.row}>
                  <button type="button" onClick={v.to12} style={st.button}>
                    Look at 12 months instead
                  </button>
                </div>
              </>
            ) : null}
            {v.xOk ? (
              <>
                <div
                  aria-hidden="true"
                  style={{ display: "flex", height: "26px", borderRadius: "6px", overflow: "hidden", border: "1px solid var(--ln)" }}
                >
                  {(v.seg ?? []).map((b: Values, i0: number) => (
                    <span key={i0} style={{ width: b?.w, background: b?.c }} />
                  ))}
                </div>
                <p style={st.text}>{v.xT}</p>
                <div style={st.columns}>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Every loan has one outcome</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("46%")}>
                            Outcome
                          </th>
                          <th scope="col" style={st.columnHead("22%", "right")}>
                            Loans
                          </th>
                          <th scope="col" style={st.columnHead("32%", "right")}>
                            Share of all loans
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.xr ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Every loan has one outcome</div>
                      <ul style={st.plainList}>
                        {(v.xr ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Loans</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Share of all loans</dt>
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
                  <div style={st.stack12min}>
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
                      <div style={st.row}>
                        <h4 style={st.h14}>Observed default rate</h4>
                        <span
                          className={css.num}
                          style={{ fontSize: "20px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                        >
                          {v.obs}
                        </span>
                      </div>
                      <p style={st.smallMuted}>{v.obsT}</p>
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
                      <div style={st.row}>
                        <h4 style={st.h14}>{v.netH}</h4>
                        <span
                          className={css.num}
                          style={{ fontSize: "20px", lineHeight: "1.5", fontWeight: "600", color: "var(--tx)", overflowWrap: "anywhere" }}
                        >
                          {v.net}
                        </span>
                      </div>
                      <p style={st.smallMuted}>{v.netT}</p>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  id="odB1561"
                  aria-expanded={v.odX}
                  onClick={v.odF}
                  style={{
                    minHeight: "44px",
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: "1px solid var(--control-border)",
                    background: "transparent",
                    color: "var(--tx)",
                    font: "inherit",
                    fontSize: "13px",
                    lineHeight: "1.45",
                    fontWeight: "600",
                    cursor: "pointer",
                    textAlign: "left",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "12px",
                  }}
                >
                  <span>{v.odT}</span>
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
                    style={{ flex: "none", transform: `rotate(${v.odR})` }}
                  >
                    <path d="M4 7l5 5 5-5" />
                  </svg>
                </button>
                {v.odO ? (
                  <div style={st.stack12min}>
                    {v.ordO ? (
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
                    ) : null}
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>{v.xeC}</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("34%")}>
                              When
                            </th>
                            <th scope="col" style={st.columnHead("34%")}>
                              What happened
                            </th>
                            <th scope="col" style={st.columnHead("32%", "right")}>
                              Loans still open before
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.xe ?? []).map((r: Values, i0: number) => (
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
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>{v.xeC}</div>
                        <ul style={st.plainList}>
                          {(v.xe ?? []).map((r: Values, i0: number) => (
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
                                  <dt style={st.factLabel}>Loans still open before</dt>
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
                ) : null}
              </>
            ) : null}
          </section>
          <div style={st.columns}>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Check a predictions file</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <p style={st.smallMuted}>Each file must say which default period its probability covers. GeFi never guesses.</p>
              <label style={st.fieldLabel}>
                Demo file
                <select value={v.fl} onChange={v.setFl} id="fl1561" style={st.input}>
                  <option value="pd">Column is only called “pd”</option>
                  <option value="hz">States a different period</option>
                  <option value="big">Contains a probability of 1.1</option>
                  <option value="mis">One loan has no prediction</option>
                  <option value="rep">One loan is predicted twice</option>
                  <option value="xtra">Has an extra unlabelled column, “pd_raw”</option>
                  <option value="ok">Labelled correctly</option>
                </select>
              </label>
              <div style={st.row}>
                <button type="button" onClick={v.chk} style={st.button}>
                  Check this file
                </button>
              </div>
              {v.mF ? (
                <p id="mf1561" tabIndex={-1} role="status" style={st.callout}>
                  {v.mF}
                </p>
              ) : null}
              {v.fBad ? (
                <div style={st.row}>
                  <button type="button" onClick={v.fix} style={st.buttonPrimary}>
                    Load corrected predictions (demo)
                  </button>
                </div>
              ) : null}
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Next step: ask for a review</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <p id="pr1561" tabIndex={-1} role="status" style={st.textStrong}>
                {v.prT}
              </p>
              {v.canP ? (
                <div style={st.row}>
                  <button type="button" onClick={v.prop} style={st.buttonPrimary}>
                    Propose for review
                  </button>
                </div>
              ) : null}
              {v.wait ? (
                <>
                  <label style={st.fieldStack}>
                    Reviewer’s reason
                    <textarea
                      id="why1561"
                      rows={3}
                      maxLength={2000}
                      value={v.why}
                      onChange={v.setWhy}
                      aria-invalid={v.inv?.whyE}
                      aria-describedby="e-why1561"
                      style={st.textarea}
                    />
                  </label>
                  {v.whyE ? (
                    <p role="alert" id="e-why1561" style={st.fieldError}>
                      {v.whyE}
                    </p>
                  ) : null}
                  <div style={st.row}>
                    <button type="button" onClick={v.agree} style={st.buttonPrimary}>
                      Agree with the result
                    </button>
                    <button type="button" onClick={v.ret} style={st.button}>
                      Return it
                    </button>
                  </div>
                </>
              ) : null}
              {v.mP ? (
                <p id="mp1561" tabIndex={-1} role="status" style={st.callout}>
                  {v.mP}
                </p>
              ) : null}
              <h4 style={st.h14}>History, newest first</h4>
              <ul style={st.bulletList}>
                {(v.hist ?? []).map((r: Values, i0: number) => (
                  <li key={i0} className={css.num} style={st.anywhere}>
                    {r?.t}
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>After a default: what does waiting cost?</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p style={st.smallMuted}>
                Loan L-077 owed USD 100,000 at default on 1 Nov 2024. Expenses that day were USD 10,000. Compare two dates to recover USD
                66,000.
              </p>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 130px), 1fr))",
                  gap: "12px",
                  alignItems: "end",
                }}
              >
                <label style={st.fieldLabel}>
                  First date
                  <select value={v.d1} onChange={v.setD1} id="d11561" style={st.input}>
                    <option value="0">1 Nov 2024</option>
                    <option value="365">1 Nov 2025</option>
                    <option value="730">1 Nov 2026</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Second date
                  <select value={v.d2} onChange={v.setD2} id="d21561" style={st.input}>
                    <option value="0">1 Nov 2024</option>
                    <option value="365">1 Nov 2025</option>
                    <option value="730">1 Nov 2026</option>
                  </select>
                </label>
                <label style={st.fieldLabel}>
                  Yearly discount rate
                  <select value={v.rt} onChange={v.setRt} id="rt1561" style={st.input}>
                    <option value="0">0%</option>
                    <option value="8">8%</option>
                    <option value="10">10%</option>
                  </select>
                </label>
              </div>
              <p id="wd1561" tabIndex={-1} role="status" style={st.textStrong}>
                {v.wdT}
              </p>
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>Loss on L-077, USD</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("42%")}>
                        Line
                      </th>
                      <th scope="col" style={st.columnHead("29%", "right")}>
                        Paid {v.n1}
                      </th>
                      <th scope="col" style={st.columnHead("29%", "right")}>
                        Paid {v.n2}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.wr ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>Loss on L-077, USD</div>
                  <ul style={st.plainList}>
                    {(v.wr ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Paid {v.n1}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Paid {v.n2}</dt>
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
              <p style={st.smallMuted}>{v.wP}</p>
            </section>
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>When is cash short?</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <p style={st.smallMuted}>
                A separate question from loss. Same loan and dates as in the loss comparison. Cash starts at USD 25,000. USD 10,000 goes out
                on 1 Nov 2024 and USD 60,000 of funding is repaid on 30 Jun 2025. Nothing is discounted.
              </p>
              <p id="ca1561" tabIndex={-1} role="status" style={st.textStrong}>
                {v.caT}
              </p>
              {v.wide ? (
                <table className={css.table} style={st.table}>
                  <caption style={st.caption}>Cash, USD</caption>
                  <thead>
                    <tr>
                      <th scope="col" style={st.columnHead("42%")}>
                        Line
                      </th>
                      <th scope="col" style={st.columnHead("29%", "right")}>
                        Paid {v.n1}
                      </th>
                      <th scope="col" style={st.columnHead("29%", "right")}>
                        Paid {v.n2}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(v.cr ?? []).map((r: Values, i0: number) => (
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
                  <div style={st.strong14}>Cash, USD</div>
                  <ul style={st.plainList}>
                    {(v.cr ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.item}>
                        <div style={st.strong}>{r?.a}</div>
                        <dl style={st.factList}>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Paid {v.n1}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {r?.b}
                            </dd>
                          </div>
                          <div style={st.factRow}>
                            <dt style={st.factLabel}>Paid {v.n2}</dt>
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
              <p style={st.smallMuted}>Cash needed is the largest shortfall, without the cost of borrowing to cover it.</p>
            </section>
          </div>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Other loans in default</h3>
              <span style={st.pill}>Simulated here</span>
            </div>
            <div style={st.columns}>
              <p id="ot1561" tabIndex={-1} role="status" style={st.textStrong}>
                {v.otT}
              </p>
              <button
                type="button"
                id="otB1561"
                aria-expanded={v.otX}
                onClick={v.otF}
                style={{
                  minHeight: "44px",
                  padding: "8px 14px",
                  borderRadius: "8px",
                  border: "1px solid var(--control-border)",
                  background: "transparent",
                  color: "var(--tx)",
                  font: "inherit",
                  fontSize: "13px",
                  lineHeight: "1.45",
                  fontWeight: "600",
                  cursor: "pointer",
                  textAlign: "left",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                }}
              >
                <span>Show each loan</span>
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
                  style={{ flex: "none", transform: `rotate(${v.otR})` }}
                >
                  <path d="M4 7l5 5 5-5" />
                </svg>
              </button>
            </div>
            {v.otO ? (
              <div style={st.stack12min}>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>
                      State on {v.asT}, USD, {v.rt}% a year
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("9%")}>
                          Loan
                        </th>
                        <th scope="col" style={st.columnHead("35%")}>
                          State
                        </th>
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          Owed at default
                        </th>
                        <th scope="col" style={st.columnHead("16%", "right")}>
                          Net recovered so far
                        </th>
                        <th scope="col" style={st.columnHead("15%", "right")}>
                          Loss
                        </th>
                        <th scope="col" style={st.columnHead("11%", "right")}>
                          Share lost
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.ol ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>
                      State on {v.asT}, USD, {v.rt}% a year
                    </div>
                    <ul style={st.plainList}>
                      {(v.ol ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>State</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Owed at default</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Net recovered so far</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Loss</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Share lost</dt>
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
                <p style={st.smallMuted}>
                  An open case has no loss figure. It is not a full loss and not a full recovery. A loan that owed nothing at default is
                  refused, because no share lost can be worked out.
                </p>
              </div>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>How large could losses be in a bad outcome?</h3>
              <span style={st.pill}>Recorded study, repeated here</span>
            </div>
            <p style={st.smallMuted}>
              A separate portfolio of ten invented borrowers, not the loans above. Each has a 2% chance of default and loses 60% of the
              amount owed. A shared shock means all ten default, or all ten do not.
            </p>
            <div style={st.columns}>
              <div style={st.stack6min}>
                <h4 style={st.h14}>Portfolio</h4>
                <div role="group" aria-label="Portfolio" style={st.wrap8}>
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
              </div>
              <div style={st.stack6min}>
                <h4 style={st.h14}>Chance of a shared shock</h4>
                <div role="group" aria-label="Chance of a shared shock" style={st.wrap8}>
                  {(v.wss ?? []).map((o: Values, i0: number) => (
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
            </div>
            <p id="tl1561" tabIndex={-1} role="status" style={st.answer}>
              {v.tlT}
            </p>
            <p style={st.text}>{v.tlP}</p>
            <button
              type="button"
              id="alB1561"
              aria-expanded={v.alX}
              onClick={v.alF}
              style={{
                minHeight: "44px",
                padding: "8px 14px",
                borderRadius: "8px",
                border: "1px solid var(--control-border)",
                background: "transparent",
                color: "var(--tx)",
                font: "inherit",
                fontSize: "13px",
                lineHeight: "1.45",
                fontWeight: "600",
                cursor: "pointer",
                textAlign: "left",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <span>Compare all four chances of a shared shock</span>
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
                style={{ flex: "none", transform: `rotate(${v.alR})` }}
              >
                <path d="M4 7l5 5 5-5" />
              </svg>
            </button>
            {v.alO ? (
              <>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Exact results, {v.pfN}, % of the amount owed</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("28%")}>
                          Chance of a shared shock
                        </th>
                        <th scope="col" style={st.columnHead("20%", "right")}>
                          Expected loss
                        </th>
                        <th scope="col" style={st.columnHead("28%", "right")}>
                          At least 99 of 100 outcomes lose no more than (99% loss, VaR)
                        </th>
                        <th scope="col" style={st.columnHead("24%", "right")}>
                          Average of the worst 1% (expected shortfall)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.tr ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Exact results, {v.pfN}, % of the amount owed</div>
                    <ul style={st.plainList}>
                      {(v.tr ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Expected loss</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>At least 99 of 100 outcomes lose no more than (99% loss, VaR)</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Average of the worst 1% (expected shortfall)</dt>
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
            <button
              type="button"
              id="smB1561"
              aria-expanded={v.smX}
              onClick={v.smF}
              style={{
                minHeight: "44px",
                padding: "8px 14px",
                borderRadius: "8px",
                border: "1px solid var(--control-border)",
                background: "transparent",
                color: "var(--tx)",
                font: "inherit",
                fontSize: "13px",
                lineHeight: "1.45",
                fontWeight: "600",
                cursor: "pointer",
                textAlign: "left",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <span>{v.smT}</span>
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
                style={{ flex: "none", transform: `rotate(${v.smR})` }}
              >
                <path d="M4 7l5 5 5-5" />
              </svg>
            </button>
            {v.smO ? (
              <div style={st.stack12min}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                    gap: "12px",
                    alignItems: "end",
                  }}
                >
                  <label style={st.fieldLabel}>
                    Outcomes to draw
                    <select value={v.np} onChange={v.setNp} id="np1561" style={st.input}>
                      <option value="100000">100,000</option>
                      <option value="1000">1,000 (often too few)</option>
                    </select>
                  </label>
                  <button type="button" onClick={v.sim} style={st.button}>
                    Run with the fixed seed
                  </button>
                </div>
                {v.mS ? (
                  <p id="ms1561" tabIndex={-1} role="status" style={st.callout}>
                    {v.mS}
                  </p>
                ) : null}
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Compared with the exact result, {v.wN} shared shock</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("25%")}>
                          Measure
                        </th>
                        <th scope="col" style={st.columnHead("13%", "right")}>
                          Exact
                        </th>
                        <th scope="col" style={st.columnHead("15%", "right")}>
                          Recorded sample
                        </th>
                        <th scope="col" style={st.columnHead("15%", "right")}>
                          Simulated here
                        </th>
                        <th scope="col" style={st.columnHead("16%", "right")}>
                          Largest difference allowed
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          This simulation
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.sr ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Compared with the exact result, {v.wN} shared shock</div>
                    <ul style={st.plainList}>
                      {(v.sr ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Exact</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Recorded sample</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Simulated here</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Largest difference allowed</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>This simulation</dt>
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
                {v.rnO ? (
                  <>
                    <h4 style={st.h14}>Simulations you ran, newest first</h4>
                    <ul style={st.bulletList}>
                      {(v.rn ?? []).map((r: Values, i0: number) => (
                        <li key={i0} className={css.num}>
                          {r?.t}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
                <p style={st.smallMuted}>
                  All three measures must be within the limits set in advance. A run outside them stays listed. Agreement shows that the
                  simulation works. It says nothing about real borrowers.
                </p>
              </div>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>Not available from this screen</h3>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 205px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hl1561" style={st.buttonHeld}>
                    ⊘ Lending decision
                  </button>
                </div>
                <p id="hl1561" style={st.tinyMuted}>
                  Research only. It cannot decide a loan.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hr1561" style={st.buttonHeld}>
                    ⊘ File with a regulator
                  </button>
                </div>
                <p id="hr1561" style={st.tinyMuted}>
                  GeFi prepares and sends no regulatory filing.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hf1561" style={st.buttonHeld}>
                    ⊘ Arrange funding
                  </button>
                </div>
                <p id="hf1561" style={st.tinyMuted}>
                  GeFi does not arrange, request or move money.
                </p>
              </div>
              <div style={st.stack6min}>
                <div style={st.row}>
                  <button type="button" aria-disabled="true" aria-describedby="hs1561" style={st.buttonHeld}>
                    ⊘ Share
                  </button>
                </div>
                <p id="hs1561" style={st.tinyMuted}>
                  Evidence stays in this project.
                </p>
              </div>
            </div>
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
                    <strong>Row split and rows set aside</strong>
                    <br />
                    known, immature, unpublished, withheld_rows
                    <br />
                    <span style={st.muted}>
                      Rules are in the product code (credit_vintage_admission.py) with no screen or stored result. The four cohorts are
                      invented.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Observed and hypothetical default rate</strong>
                    <br />
                    observed_default_rate, net_default_hypothetical
                    <br />
                    <span style={st.muted}>
                      Rules are in the product code (credit_outcome_validation.py). The 50, 20 and 30 split comes from its test. No screen
                      exists.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Predicted rate, likely range, error score and result</strong>
                    <br />
                    mean_prediction, wilson_95, brier, baseline_brier, verdict
                    <br />
                    <span style={st.muted}>Open pull request #1867, revision 588f2e930. Not in the product and not yet reviewed.</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Charged off as a default definition</strong>
                    <br />
                    outcome_definition
                    <br />
                    <span style={st.muted}>Proposed here. No code checks whether predictions use the same definition.</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Recovery, loss and share lost</strong>
                    <br />
                    exposure_at_default, present_value, loss_given_default
                    <br />
                    <span style={st.muted}>
                      Rules are in the product code (credit_outcome_validation.py). L-077 is its test case times 1,000. Dates for 2026 and
                      the other loans are invented.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Cash needed and days short</strong>
                    <br />
                    peak_shortfall, days_short
                    <br />
                    <span style={st.muted}>Proposed rule, calculated here.</span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Exact loss, recorded sample and limits</strong>
                    <br />
                    expected_loss, loss_99, worst_1pct_average
                    <br />
                    <span style={st.muted}>
                      Recorded study, protocol credit-concentration-v1, 100,000 outcomes a case. Exact results for a 10% shared shock are
                      calculated here; no sample was recorded.
                    </span>
                  </li>
                  <li style={st.logEntry}>
                    <strong>Simulated here</strong>
                    <br />
                    simulated_sample
                    <br />
                    <span style={st.muted}>
                      Calculated in this browser with seed 15612026. Its random numbers differ from the recorded study, so the two samples
                      differ.
                    </span>
                  </li>
                </ul>
              </>
            ) : null}
          </div>
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1561" style={st.input}>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="AO">A. Okafor, treasurer and owner</option>
                  <option value="JP">J. Park, can only read</option>
                </select>
              </label>
            </section>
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
          </div>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Proposed for review</h3>
          </div>
          <p style={st.lead}>
            Attempt 1 at 24 months is proposed to M. Haddad with 3 inconclusive cohorts. R. Lindqvist created it and cannot review it. This
            is a demo: a mockup cannot prove that anything was sent.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Open the proposal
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
            <h3 style={st.h18}>No outcomes to test yet</h3>
          </div>
          <p style={st.lead}>
            No loan made in March 2025 has reached 24 months. The first possible date is 1 Mar 2027. All 40 of these loans have a known
            outcome at 12 months.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              Show March 2025 at 12 months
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
            <h3 style={st.h18}>Checking 4 cohorts</h3>
          </div>
          <p style={st.lead}>No result is shown until all four are finished.</p>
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
            <h3 style={st.h18}>You can read this evaluation but not change it</h3>
          </div>
          <p style={st.lead}>
            You can read the results and try other views. You cannot evaluate, check files, propose a review, decide one or run a
            simulation. R. Lindqvist prepares evaluations and M. Haddad reviews them.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              See it as a reader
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
            <h3 style={st.h18}>Newer outcomes exist</h3>
          </div>
          <p style={st.lead}>
            6 outcomes for loans made in March 2024 were published on 8 Dec 2026, after the data date of 30 Nov 2026. Attempt 1 is kept.
            Evaluate again to add attempt 2.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Open March 2024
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
            <h3 style={st.h18}>The predictions file was refused</h3>
          </div>
          <p style={st.lead}>
            Its column is only called “pd” and does not say which period the probability covers. No result was made from it, and the earlier
            result is unchanged. Load a corrected file to continue.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open the refused file
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1561() {
  return <IssueScreen issue={1561} screen={Screen} context={Context} view={View} />;
}
