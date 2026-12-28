"use client";
// #1549 Model-to-evaluation backtest setup, comparison and reopen
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1549.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>
        {v.orgN}
        {v.hdO ? <> · PRJ-014</> : null}
      </span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/evaluation</div>
        <h2 style={st.title}>Backtests for this model</h2>
        <p style={st.intro}>
          {v.hdO ? <>{v.vH}</> : null}
          {v.hdN ? <>Details appear once a study has loaded and you have access to it.</> : null}
        </p>
      </div>
      {v.is?.primary && v.vOk ? (
        <div style={st.kpiGrid}>
          <Kpi label="STY-0112: months counted" value={v.kM} note={v.kMs} />
          <Kpi label="STY-0112: three-month groups complete" value={v.kF} note={v.kFs} />
          <Kpi label="STY-0112: test months" value="Already seen" note="by R. Lindqvist, 2 Dec 2026, so results are exploratory" />
          <Kpi label="New study: estimate" value={v.kE} note={v.kEs} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.acOk ? (
            <>
              {v.vOk ? (
                <>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Which build forecasts cash better, and can the study go to review?</h3>
                      <span style={st.pill}>Recorded demo data</span>
                    </div>
                    <p id="ans1549" tabIndex={-1} role="status" style={st.answerLarge}>
                      {v.ans}
                    </p>
                    <p style={st.text}>{v.ansR}</p>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Average month-end cash error in STY-0112, USD (95% interval). Lower is better.</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("19%")}>
                              Data feed
                            </th>
                            <th scope="col" style={st.columnHead("21%")}>
                              b13, your build
                            </th>
                            <th scope="col" style={st.columnHead("21%")}>
                              CR-ALT 2.1, the challenger
                            </th>
                            <th scope="col" style={st.columnHead("24%")}>
                              b13 minus CR-ALT
                            </th>
                            <th scope="col" style={st.columnHead("15%")}>
                              Lower error
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.m22 ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.f}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.a}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.b}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.d}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.w}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Average month-end cash error in STY-0112, USD (95% interval). Lower is better.</div>
                        <ul style={st.plainList}>
                          {(v.m22 ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.f}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>b13, your build</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.a}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>CR-ALT 2.1, the challenger</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>b13 minus CR-ALT</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Lower error</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.w}
                                  </dd>
                                </div>
                              </dl>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <p style={st.smallMuted}>
                      The challenger is the build tested against yours. Software setup, months and target are the same in all four pairs.{" "}
                      {v.chance}
                    </p>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.box}>
                        <h4 style={st.h14}>Why there is no overall rank</h4>
                        <p style={st.text}>{v.pool}</p>
                        <p style={st.text}>
                          Why the result changes with the feed is not established. The study shows that it does, not the cause.
                        </p>
                        <div style={st.row}>
                          <button type="button" aria-pressed={v.baP} onClick={v.baF} style={st.choice}>
                            Compare with the baseline: {v.baT}
                          </button>
                        </div>
                      </div>
                      <div style={st.box}>
                        <h4 style={st.h14}>Can it go to review?</h4>
                        <p style={st.text}>Yes, as exploratory evidence, with these limits:</p>
                        <ul style={st.bulletList}>
                          <li>{v.li1}</li>
                          <li>{v.li2}</li>
                          <li>
                            The months were already seen, so it cannot confirm a result. The interval method is a demo choice, not an
                            approved one.
                          </li>
                        </ul>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end" }}>
                          <div style={{ flex: "1 1 200px", minWidth: "0" }}>
                            <label style={st.fieldLabel}>
                              Acting as
                              <select value={v.who} onChange={v.setWho} id="who1549" style={st.input}>
                                <option value="RL">R. Lindqvist, analyst</option>
                                <option value="MH">M. Haddad, reviewer</option>
                                <option value="AO">A. Okafor, treasurer and owner</option>
                                <option value="JP">J. Park, can only read</option>
                              </select>
                            </label>
                          </div>
                          {v.revN ? (
                            <button type="button" onClick={v.save} style={st.buttonPrimary}>
                              Save for review
                            </button>
                          ) : null}
                        </div>
                        {v.revT ? (
                          <p id="rv1549" tabIndex={-1} role="status" style={st.callout}>
                            {v.revT}
                          </p>
                        ) : null}
                        {v.jM ? (
                          <p id="jm1549" tabIndex={-1} role="status" style={st.callout}>
                            {v.jM}
                          </p>
                        ) : null}
                        <p style={st.tinyMutedText}>Saving for review is proposed. Nothing is sent to anyone.</p>
                      </div>
                    </div>
                    {v.baO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Against the baseline: last month&apos;s cash carried forward</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("27%")}>
                                  Feed and build
                                </th>
                                <th scope="col" style={st.columnHead("33%")}>
                                  Difference from the baseline
                                </th>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Better in
                                </th>
                                <th scope="col" style={st.columnHead("22%")}>
                                  Reading
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.bas ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.n}
                                  </th>
                                  <td className={css.num} style={st.cell}>
                                    {r?.d}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.w}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.t}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Against the baseline: last month&apos;s cash carried forward</div>
                            <ul style={st.plainList}>
                              {(v.bas ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.n}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Difference from the baseline</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Better in</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.w}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Reading</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.t}
                                      </dd>
                                    </div>
                                  </dl>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        <p style={st.smallMuted}>{v.baN}</p>
                      </>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Which months drive the difference?</h3>
                      <span style={st.pill}>Recorded demo data</span>
                    </div>
                    <p style={st.smallMuted}>
                      A fold is a group of three test months. A month counts only if all four runs finished. Choose a fold to see its months
                      and receipt.
                    </p>
                    <div role="group" aria-label="Data feed" style={st.wrap8}>
                      {(v.feeds ?? []).map((o: Values, i0: number) => (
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
                    <p id="alt1549" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.alt}
                    </p>
                    {v.wide ? (
                      <>
                        <div style={st.tinyNote}>Above the line: CR-ALT better. Below: b13 better. Scale: {v.sc} from top to bottom.</div>
                        <div role="group" aria-label={v.alt} style={{ display: "flex", gap: "4px" }}>
                          {(v.bars ?? []).map((b: Values, i0: number) => (
                            <button
                              key={i0}
                              type="button"
                              id={b?.id}
                              aria-expanded={b?.on}
                              aria-label={b?.lb}
                              onClick={b?.go}
                              style={{
                                flex: "1 1 0",
                                minWidth: "0",
                                padding: "4px",
                                display: "flex",
                                flexDirection: "column",
                                gap: "4px",
                                borderRadius: "6px",
                                border: b?.bd,
                                background: b?.bg,
                                color: "var(--tx)",
                                font: "inherit",
                                fontSize: "12px",
                                fontWeight: "600",
                                cursor: "pointer",
                              }}
                            >
                              <span style={{ position: "relative", display: "block", width: "100%", height: "140px" }}>
                                <span
                                  style={{
                                    position: "absolute",
                                    top: "50%",
                                    left: "0",
                                    right: "0",
                                    height: "1px",
                                    background: "var(--mu)",
                                  }}
                                />
                                {b?.ok ? (
                                  <>
                                    <span
                                      style={{
                                        position: "absolute",
                                        left: "32%",
                                        right: "32%",
                                        top: b?.t,
                                        height: b?.w,
                                        minHeight: "4px",
                                        borderRadius: "3px",
                                        background: b?.c,
                                      }}
                                    />
                                    <span
                                      style={{
                                        position: "absolute",
                                        left: "22%",
                                        right: "22%",
                                        top: b?.mt,
                                        height: "3px",
                                        background: "var(--tx)",
                                      }}
                                    />
                                  </>
                                ) : null}
                                {b?.no ? (
                                  <span
                                    style={{
                                      position: "absolute",
                                      left: "2px",
                                      right: "2px",
                                      top: "38%",
                                      textAlign: "center",
                                      fontSize: "12px",
                                      lineHeight: "1.4",
                                      background: "var(--bg)",
                                      color: "var(--tx)",
                                    }}
                                  >
                                    No result
                                  </span>
                                ) : null}
                              </span>
                              <span>{b?.k}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    ) : null}
                    {v.narrow ? (
                      <>
                        <div style={st.tinyNote}>Left: b13 better. Right: CR-ALT better. Scale: {v.sch} from left to right.</div>
                        <div role="group" aria-label={v.alt} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                          {(v.bars ?? []).map((b: Values, i0: number) => (
                            <button
                              key={i0}
                              type="button"
                              id={b?.id}
                              aria-expanded={b?.on}
                              aria-label={b?.lb}
                              onClick={b?.go}
                              style={{
                                minHeight: "44px",
                                padding: "0 6px",
                                display: "flex",
                                gap: "8px",
                                alignItems: "center",
                                borderRadius: "6px",
                                border: b?.bd,
                                background: b?.bg,
                                color: "var(--tx)",
                                font: "inherit",
                                fontSize: "12px",
                                fontWeight: "600",
                                cursor: "pointer",
                              }}
                            >
                              <span style={{ flex: "0 0 26px", textAlign: "left" }}>{b?.k}</span>
                              <span style={{ position: "relative", display: "block", flex: "1 1 auto", minWidth: "0", height: "42px" }}>
                                <span
                                  style={{
                                    position: "absolute",
                                    left: "50%",
                                    top: "0",
                                    bottom: "0",
                                    width: "1px",
                                    background: "var(--mu)",
                                  }}
                                />
                                {b?.ok ? (
                                  <>
                                    <span
                                      style={{
                                        position: "absolute",
                                        top: "14px",
                                        bottom: "14px",
                                        left: b?.l,
                                        width: b?.w,
                                        minWidth: "4px",
                                        borderRadius: "3px",
                                        background: b?.c,
                                      }}
                                    />
                                    <span
                                      style={{
                                        position: "absolute",
                                        top: "9px",
                                        bottom: "9px",
                                        left: b?.m,
                                        width: "3px",
                                        background: "var(--tx)",
                                      }}
                                    />
                                  </>
                                ) : null}
                                {b?.no ? (
                                  <span
                                    style={{
                                      position: "absolute",
                                      left: "8px",
                                      top: "12px",
                                      fontSize: "12px",
                                      lineHeight: "1.4",
                                      background: "var(--bg)",
                                      color: "var(--tx)",
                                    }}
                                  >
                                    No result
                                  </span>
                                ) : null}
                              </span>
                              <span className={css.num} style={{ flex: "0 0 54px", textAlign: "right" }}>
                                {b?.v}
                              </span>
                            </button>
                          ))}
                        </div>
                      </>
                    ) : null}
                    <p style={st.tinyMutedText}>
                      Bar: lowest to highest month in the fold. This is not a confidence interval, because three months are too few. White
                      line: the average.
                    </p>
                    {v.dwO ? (
                      <div
                        onKeyDown={v.dwK}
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
                        <h4 id="dw1549" tabIndex={-1} style={st.h15}>
                          {v.dw?.t}
                        </h4>
                        <p style={st.text}>{v.dw?.s}</p>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Months in this fold, error in USD</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("9%")}>
                                  Month
                                </th>
                                <th scope="col" style={st.columnHead("15%")}>
                                  Cutoff
                                </th>
                                <th scope="col" style={st.columnHead("13%")}>
                                  NL-A, b13
                                </th>
                                <th scope="col" style={st.columnHead("14%")}>
                                  NL-A, CR-ALT
                                </th>
                                <th scope="col" style={st.columnHead("13%")}>
                                  DL-B, b13
                                </th>
                                <th scope="col" style={st.columnHead("14%")}>
                                  DL-B, CR-ALT
                                </th>
                                <th scope="col" style={st.columnHead("12%")}>
                                  Baseline
                                </th>
                                <th scope="col" style={st.columnHead("10%")}>
                                  Counted
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.dwm ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.i}
                                  </th>
                                  <td className={css.num} style={st.cell}>
                                    {r?.c}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.a1}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.a2}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.a3}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.a4}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.a5}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.y}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Months in this fold, error in USD</div>
                            <ul style={st.plainList}>
                              {(v.dwm ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.i}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Cutoff</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>NL-A, b13</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.a1}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>NL-A, CR-ALT</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.a2}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>DL-B, b13</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.a3}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>DL-B, CR-ALT</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.a4}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Baseline</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.a5}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Counted</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.y}
                                      </dd>
                                    </div>
                                  </dl>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        <p style={st.smallMuted}>
                          Receipt {v.dw?.r}. Demo receipt; not checked. {v.dw?.l}
                        </p>
                        <div style={st.row}>
                          <button type="button" onClick={v.dwR} style={st.button}>
                            Go to the table row
                          </button>
                          <button type="button" onClick={v.dwC} style={st.button}>
                            Close
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {v.narrow ? (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 130px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Sort by
                          <select value={v.sk} onChange={v.setSk} id="sk1549" style={st.input}>
                            <option value="k">Fold</option>
                            <option value="a">b13 error</option>
                            <option value="b">CR-ALT error</option>
                            <option value="d">Difference</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Order
                          <select value={v.sd} onChange={v.setSd} id="sd1549" style={st.input}>
                            <option value="1">Lowest first</option>
                            <option value="-1">Highest first</option>
                          </select>
                        </label>
                      </div>
                    ) : null}
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>Average error by fold, USD</caption>
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              aria-sort={v.as?.k}
                              style={{
                                width: "10%",
                                textAlign: "left",
                                padding: "0 12px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              <button
                                type="button"
                                onClick={v.so?.k}
                                style={{
                                  minHeight: "44px",
                                  width: "100%",
                                  border: "0",
                                  padding: "0",
                                  background: "transparent",
                                  color: "var(--tx)",
                                  font: "inherit",
                                  fontWeight: "700",
                                  textAlign: "inherit",
                                  textDecoration: "underline",
                                  cursor: "pointer",
                                }}
                              >
                                Fold{v.ar?.k}
                              </button>
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "20%",
                                textAlign: "left",
                                padding: "0 12px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Months
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "11%",
                                textAlign: "left",
                                padding: "0 12px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Counted
                            </th>
                            <th
                              scope="col"
                              aria-sort={v.as?.a}
                              style={{
                                width: "13%",
                                textAlign: "left",
                                padding: "0 12px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              <button
                                type="button"
                                onClick={v.so?.a}
                                style={{
                                  minHeight: "44px",
                                  width: "100%",
                                  border: "0",
                                  padding: "0",
                                  background: "transparent",
                                  color: "var(--tx)",
                                  font: "inherit",
                                  fontWeight: "700",
                                  textAlign: "inherit",
                                  textDecoration: "underline",
                                  cursor: "pointer",
                                }}
                              >
                                b13{v.ar?.a}
                              </button>
                            </th>
                            <th
                              scope="col"
                              aria-sort={v.as?.b}
                              style={{
                                width: "13%",
                                textAlign: "left",
                                padding: "0 12px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              <button
                                type="button"
                                onClick={v.so?.b}
                                style={{
                                  minHeight: "44px",
                                  width: "100%",
                                  border: "0",
                                  padding: "0",
                                  background: "transparent",
                                  color: "var(--tx)",
                                  font: "inherit",
                                  fontWeight: "700",
                                  textAlign: "inherit",
                                  textDecoration: "underline",
                                  cursor: "pointer",
                                }}
                              >
                                CR-ALT{v.ar?.b}
                              </button>
                            </th>
                            <th
                              scope="col"
                              aria-sort={v.as?.d}
                              style={{
                                width: "15%",
                                textAlign: "left",
                                padding: "0 12px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              <button
                                type="button"
                                onClick={v.so?.d}
                                style={{
                                  minHeight: "44px",
                                  width: "100%",
                                  border: "0",
                                  padding: "0",
                                  background: "transparent",
                                  color: "var(--tx)",
                                  font: "inherit",
                                  fontWeight: "700",
                                  textAlign: "inherit",
                                  textDecoration: "underline",
                                  cursor: "pointer",
                                }}
                              >
                                b13 minus CR-ALT{v.ar?.d}
                              </button>
                            </th>
                            <th
                              scope="col"
                              style={{
                                width: "18%",
                                textAlign: "left",
                                padding: "0 12px",
                                fontSize: "12px",
                                fontWeight: "600",
                                color: "var(--mu)",
                                background: "var(--s2)",
                                borderBottom: "1px solid var(--ln)",
                              }}
                            >
                              Lowest to highest month
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.fr ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th
                                scope="row"
                                style={{
                                  textAlign: "left",
                                  verticalAlign: "middle",
                                  padding: "3px 12px",
                                  fontWeight: "600",
                                  borderBottom: "1px solid var(--ln)",
                                }}
                              >
                                <button
                                  type="button"
                                  id={r?.rid}
                                  aria-expanded={r?.on}
                                  aria-label={r?.lb}
                                  onClick={r?.go}
                                  style={{
                                    minHeight: "44px",
                                    minWidth: "52px",
                                    borderRadius: "8px",
                                    border: r?.bd,
                                    background: r?.bg,
                                    color: "var(--tx)",
                                    font: "inherit",
                                    fontWeight: "600",
                                    cursor: "pointer",
                                  }}
                                >
                                  {r?.k}
                                </button>
                              </th>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "middle",
                                  padding: "3px 12px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.mo}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "middle",
                                  padding: "3px 12px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.ct}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "middle",
                                  padding: "3px 12px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.a}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "middle",
                                  padding: "3px 12px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.b}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "middle",
                                  padding: "3px 12px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.d}
                              </td>
                              <td
                                className={css.num}
                                style={{
                                  verticalAlign: "middle",
                                  padding: "3px 12px",
                                  borderBottom: "1px solid var(--ln)",
                                  textAlign: "left",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {r?.rg}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={st.stack8}>
                        <div style={st.strong14}>Average error by fold, USD</div>
                        <ul style={st.plainList}>
                          {(v.fr ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>
                                <button
                                  type="button"
                                  id={r?.rid}
                                  aria-expanded={r?.on}
                                  aria-label={r?.lb}
                                  onClick={r?.go}
                                  style={{
                                    minHeight: "44px",
                                    minWidth: "52px",
                                    borderRadius: "8px",
                                    border: r?.bd,
                                    background: r?.bg,
                                    color: "var(--tx)",
                                    font: "inherit",
                                    fontWeight: "600",
                                    cursor: "pointer",
                                  }}
                                >
                                  {r?.k}
                                </button>
                              </div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Months</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.mo}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Counted</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.ct}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>b13</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.a}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>CR-ALT</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>b13 minus CR-ALT</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Lowest to highest month</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.rg}
                                  </dd>
                                </div>
                              </dl>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.alP} onClick={v.alF} style={st.choice}>
                        Show all 11 folds: {v.alT}
                      </button>
                      <p
                        id="so1549"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "12px",
                          lineHeight: "1.5",
                          color: "var(--mu)",
                          fontWeight: "400",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.soT}
                      </p>
                    </div>
                  </section>
                </>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What can this model be checked for?</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p style={st.smallMuted}>The whole page follows the version you choose.</p>
                <div role="group" aria-label="Model version" style={st.wrap8}>
                  {(v.vers ?? []).map((o: Values, i0: number) => (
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
                <p id="cp1549" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.cpT}
                </p>
                <p style={st.text}>{v.cpE}</p>
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                    gap: "8px",
                    alignItems: "start",
                  }}
                >
                  {(v.caps ?? []).map((x: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button type="button" id={x?.id} aria-expanded={x?.exp} onClick={x?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{x?.t}</span>
                            <span style={st.tinyMutedAny}>{x?.s}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: x?.col }}>{x?.r}</span>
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
                          style={{ flex: "none", transform: `rotate(${x?.rot})` }}
                        >
                          <path d="M4 7l5 5 5-5" />
                        </svg>
                      </button>
                      {x?.open ? (
                        <div style={st.disclosureBody}>
                          <p style={st.text}>{x?.b}</p>
                          {x?.rec ? (
                            <>
                              <div
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                                  gap: "12px",
                                  alignItems: "end",
                                }}
                              >
                                <label style={st.fieldLabel}>
                                  Tolerance
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    id="tol1549"
                                    value={v.tol}
                                    onChange={v.setTol}
                                    aria-invalid={v.inv?.err?.tol}
                                    aria-describedby="e-tol1549"
                                    style={st.input}
                                  />
                                </label>
                                <label style={st.checkRow}>
                                  <input type="checkbox" checked={!!v.l3} onChange={v.setL3} style={st.checkbox} />
                                  Line 3 was delivered
                                </label>
                              </div>
                              {v.err?.tol ? (
                                <p role="alert" id="e-tol1549" style={st.fieldError}>
                                  {v.err?.tol}
                                </p>
                              ) : null}
                              {v.wide ? (
                                <table className={css.table} style={st.table}>
                                  <caption style={st.caption}>Reconciliation example, made-up amounts</caption>
                                  <thead>
                                    <tr>
                                      <th scope="col" style={st.columnHead("12%")}>
                                        Line
                                      </th>
                                      <th scope="col" style={st.columnHead("18%")}>
                                        Model
                                      </th>
                                      <th scope="col" style={st.columnHead("28%")}>
                                        Independent calculation
                                      </th>
                                      <th scope="col" style={st.columnHead("18%")}>
                                        Difference
                                      </th>
                                      <th scope="col" style={st.columnHead("24%")}>
                                        Result
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(v.rcl ?? []).map((r: Values, i2: number) => (
                                      <tr key={i2}>
                                        <th scope="row" style={st.cellHead}>
                                          {r?.i}
                                        </th>
                                        <td className={css.num} style={st.cell}>
                                          {r?.a}
                                        </td>
                                        <td className={css.num} style={st.cell}>
                                          {r?.b}
                                        </td>
                                        <td className={css.num} style={st.cell}>
                                          {r?.d}
                                        </td>
                                        <td className={css.num} style={st.cell}>
                                          {r?.t}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              ) : null}
                              {v.narrow ? (
                                <div style={st.stack8}>
                                  <div style={st.strong14}>Reconciliation example, made-up amounts</div>
                                  <ul style={st.plainList}>
                                    {(v.rcl ?? []).map((r: Values, i2: number) => (
                                      <li key={i2} style={st.item}>
                                        <div style={st.strong}>{r?.i}</div>
                                        <dl style={st.factList}>
                                          <div style={st.factRow}>
                                            <dt style={st.factLabel}>Model</dt>
                                            <dd className={css.num} style={st.factValue}>
                                              {r?.a}
                                            </dd>
                                          </div>
                                          <div style={st.factRow}>
                                            <dt style={st.factLabel}>Independent calculation</dt>
                                            <dd className={css.num} style={st.factValue}>
                                              {r?.b}
                                            </dd>
                                          </div>
                                          <div style={st.factRow}>
                                            <dt style={st.factLabel}>Difference</dt>
                                            <dd className={css.num} style={st.factValue}>
                                              {r?.d}
                                            </dd>
                                          </div>
                                          <div style={st.factRow}>
                                            <dt style={st.factLabel}>Result</dt>
                                            <dd className={css.num} style={st.factValue}>
                                              {r?.t}
                                            </dd>
                                          </div>
                                        </dl>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ) : null}
                              <p id="rc1549" tabIndex={-1} role="status" style={st.textStrong}>
                                {v.rcT}
                              </p>
                              <p style={st.tinyMutedText}>This example saves nothing, so anyone who can open the project may try it.</p>
                            </>
                          ) : null}
                          {x?.sv ? (
                            <>
                              {v.wide ? (
                                <table className={css.table} style={st.table}>
                                  <caption style={st.caption}>Saved reconciliation of v1.2, made-up amounts, tolerance 0.01</caption>
                                  <thead>
                                    <tr>
                                      <th scope="col" style={st.columnHead("12%")}>
                                        Line
                                      </th>
                                      <th scope="col" style={st.columnHead("18%")}>
                                        Model
                                      </th>
                                      <th scope="col" style={st.columnHead("28%")}>
                                        Independent calculation
                                      </th>
                                      <th scope="col" style={st.columnHead("18%")}>
                                        Difference
                                      </th>
                                      <th scope="col" style={st.columnHead("24%")}>
                                        Result
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(v.rcs ?? []).map((r: Values, i2: number) => (
                                      <tr key={i2}>
                                        <th scope="row" style={st.cellHead}>
                                          {r?.i}
                                        </th>
                                        <td className={css.num} style={st.cell}>
                                          {r?.a}
                                        </td>
                                        <td className={css.num} style={st.cell}>
                                          {r?.b}
                                        </td>
                                        <td className={css.num} style={st.cell}>
                                          {r?.d}
                                        </td>
                                        <td className={css.num} style={st.cell}>
                                          {r?.t}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              ) : null}
                              {v.narrow ? (
                                <div style={st.stack8}>
                                  <div style={st.strong14}>Saved reconciliation of v1.2, made-up amounts, tolerance 0.01</div>
                                  <ul style={st.plainList}>
                                    {(v.rcs ?? []).map((r: Values, i2: number) => (
                                      <li key={i2} style={st.item}>
                                        <div style={st.strong}>{r?.i}</div>
                                        <dl style={st.factList}>
                                          <div style={st.factRow}>
                                            <dt style={st.factLabel}>Model</dt>
                                            <dd className={css.num} style={st.factValue}>
                                              {r?.a}
                                            </dd>
                                          </div>
                                          <div style={st.factRow}>
                                            <dt style={st.factLabel}>Independent calculation</dt>
                                            <dd className={css.num} style={st.factValue}>
                                              {r?.b}
                                            </dd>
                                          </div>
                                          <div style={st.factRow}>
                                            <dt style={st.factLabel}>Difference</dt>
                                            <dd className={css.num} style={st.factValue}>
                                              {r?.d}
                                            </dd>
                                          </div>
                                          <div style={st.factRow}>
                                            <dt style={st.factLabel}>Result</dt>
                                            <dd className={css.num} style={st.factValue}>
                                              {r?.t}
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
                    </li>
                  ))}
                </ul>
              </section>
              {v.vOk ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Set up a new study</h3>
                    <span style={st.pill}>Proposed. Approval is simulated here</span>
                  </div>
                  <p style={st.smallMuted}>
                    Forecast evaluation for MDL-0007 v1.3, build b13, pinned from the model page. Software setup: Demo runtime 1, the only
                    one offered.
                  </p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.stack12min}>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Data feed
                          <select
                            value={v.u?.f}
                            onChange={v.su?.f}
                            id="f1549"
                            aria-invalid={v.inv?.err?.f}
                            aria-describedby="e-f1549"
                            style={st.input}
                          >
                            <option value="both">NL-A v5 and DL-B v2</option>
                            <option value="NL">NL-A v5</option>
                            <option value="DL">DL-B v2</option>
                            <option value="D3">DL-B v3, new</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Builds
                          <select value={v.u?.b} onChange={v.su?.b} id="b1549" style={st.input}>
                            <option value="both">b13 and CR-ALT 2.1</option>
                            <option value="b13">b13 only</option>
                          </select>
                        </label>
                      </div>
                      {v.err?.f ? (
                        <p role="alert" id="e-f1549" style={st.fieldError}>
                          {v.err?.f}
                        </p>
                      ) : null}
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Input values
                          <select
                            value={v.u?.v}
                            onChange={v.su?.v}
                            id="v1549"
                            aria-invalid={v.inv?.err?.v}
                            aria-describedby="e-v1549"
                            style={st.input}
                          >
                            <option value="first">As first published</option>
                            <option value="rest">Restated, published later</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Baseline
                          <select
                            value={v.u?.ba}
                            onChange={v.su?.ba}
                            id="ba1549"
                            aria-invalid={v.inv?.err?.ba}
                            aria-describedby="e-ba1549"
                            style={st.input}
                          >
                            <option value="last">Last month&apos;s cash</option>
                            <option value="none">No baseline</option>
                          </select>
                        </label>
                      </div>
                      {v.err?.v ? (
                        <p role="alert" id="e-v1549" style={st.fieldError}>
                          {v.err?.v}
                        </p>
                      ) : null}
                      {v.err?.ba ? (
                        <p role="alert" id="e-ba1549" style={st.fieldError}>
                          {v.err?.ba}
                        </p>
                      ) : null}
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Horizon: how far ahead
                          <select value={v.u?.h} onChange={v.su?.h} id="h1549" style={st.input}>
                            <option value="1">1 month</option>
                            <option value="3">3 months</option>
                            <option value="6">6 months</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Least history before a test
                          <select value={v.u?.m} onChange={v.su?.m} id="m1549" style={st.input}>
                            <option value="0">None</option>
                            <option value="3">3 months</option>
                            <option value="6">6 months</option>
                          </select>
                        </label>
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Months to test
                          <select
                            value={v.u?.p}
                            onChange={v.su?.p}
                            id="p1549"
                            aria-invalid={v.inv?.err?.p}
                            aria-describedby="e-p1549"
                            style={st.input}
                          >
                            <option value="read">33 months, already seen</option>
                            <option value="new">Oct and Nov 2026, not seen</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Error measure
                          <select value={v.u?.l} onChange={v.su?.l} id="l1549" style={st.input}>
                            <option value="abs">Absolute error</option>
                            <option value="sq">Squared error</option>
                          </select>
                        </label>
                      </div>
                      {v.err?.p ? (
                        <p role="alert" id="e-p1549" style={st.fieldError}>
                          {v.err?.p}
                        </p>
                      ) : null}
                      <label style={st.fieldLabel}>
                        Spending limit, USD
                        <input
                          type="text"
                          inputMode="decimal"
                          id="c1549"
                          value={v.u?.c}
                          onChange={v.su?.c}
                          aria-invalid={v.inv?.err?.c}
                          aria-describedby="e-c1549"
                          style={st.input}
                        />
                      </label>
                      {v.err?.c ? (
                        <p role="alert" id="e-c1549" style={st.fieldError}>
                          {v.err?.c}
                        </p>
                      ) : null}
                      {v.sM ? (
                        <p id="sm1549" tabIndex={-1} role="status" style={st.callout}>
                          {v.sM}
                        </p>
                      ) : null}
                    </div>
                    <div style={st.stack12min}>
                      <div style={st.box}>
                        <h4 style={st.h14}>Before you ask for approval</h4>
                        <dl style={st.factList}>
                          {(v.pv ?? []).map((d: Values, i0: number) => (
                            <div key={i0} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                        <p style={st.text}>{v.pvN}</p>
                        <p style={st.tinyMutedText}>
                          Demo prices. Months left out by a rule are not the same as months missing because a run failed.
                        </p>
                      </div>
                      <div style={st.box}>
                        <h4 style={st.h14}>Approval to spend</h4>
                        <p id="ap1549" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.apT}
                        </p>
                        <div style={st.row}>
                          {v.apA ? (
                            <button type="button" onClick={v.ask} style={st.buttonPrimary}>
                              Ask for approval
                            </button>
                          ) : null}
                          <button type="button" aria-disabled="true" aria-describedby="pd1549" style={st.buttonHeld}>
                            ⊘ Run the paid study
                          </button>
                        </div>
                        <p id="pd1549" style={st.tinyMuted}>
                          Unavailable: paid compute is not switched on. An approval here does not change that.
                        </p>
                        {v.apD ? (
                          <>
                            <label style={st.fieldLabel}>
                              Acting as
                              <select value={v.who} onChange={v.setWho} id="whob1549" style={st.input}>
                                <option value="RL">R. Lindqvist, analyst</option>
                                <option value="MH">M. Haddad, reviewer</option>
                                <option value="AO">A. Okafor, treasurer and owner</option>
                                <option value="JP">J. Park, can only read</option>
                              </select>
                            </label>
                            <label style={st.fieldLabel}>
                              Reason for the decision
                              <input
                                type="text"
                                id="dr1549"
                                value={v.dr}
                                onChange={v.setDr}
                                aria-invalid={v.inv?.err?.dr}
                                aria-describedby="e-dr1549"
                                style={st.input}
                              />
                            </label>
                            {v.err?.dr ? (
                              <p role="alert" id="e-dr1549" style={st.fieldError}>
                                {v.err?.dr}
                              </p>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.appr} style={st.buttonPrimary}>
                                Approve
                              </button>
                              <button type="button" onClick={v.decl} style={st.button}>
                                Decline
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.aM ? (
                          <p id="am1549" tabIndex={-1} role="status" style={st.callout}>
                            {v.aM}
                          </p>
                        ) : null}
                        {v.hasH ? (
                          <>
                            <h4 style={st.h14}>Approval history</h4>
                            <ul style={st.plainListTight}>
                              {(v.hs ?? []).map((r: Values, i0: number) => (
                                <li key={i0} className={css.num} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                                  {r?.t}
                                </li>
                              ))}
                            </ul>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </section>
              ) : null}
              {v.vNo ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Set up a new study</h3>
                    <span style={st.pill}>Proposed, not in the product</span>
                  </div>
                  <p style={st.text}>{v.vWhy}</p>
                  <p style={st.text}>Next step: choose MDL-0007 v1.3 above. Its results and set-up then come back.</p>
                  <div style={{ maxWidth: "360px" }}>
                    <label style={st.fieldLabel}>
                      Acting as
                      <select value={v.who} onChange={v.setWho} id="who1549" style={st.input}>
                        <option value="RL">R. Lindqvist, analyst</option>
                        <option value="MH">M. Haddad, reviewer</option>
                        <option value="AO">A. Okafor, treasurer and owner</option>
                        <option value="JP">J. Park, can only read</option>
                      </select>
                    </label>
                  </div>
                </section>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Run the free example</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p style={st.smallMuted}>
                  Made-up data that is really calculated here. It uses no paid compute and has no limit, approval or paid route. It looks
                  one period ahead and needs no model.
                </p>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack12min}>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        Example data
                        <select value={v.e?.d} onChange={v.se?.d} id="ed1549" style={st.input}>
                          <option value="all">Six periods</option>
                          <option value="f3">Six periods, fold 3 missing</option>
                          <option value="small">Small set, four periods</option>
                        </select>
                      </label>
                      <label style={st.fieldLabel}>
                        Error measure
                        <select value={v.e?.l} onChange={v.se?.l} id="el1549" style={st.input}>
                          <option value="absolute">Absolute error</option>
                          <option value="squared">Squared error</option>
                        </select>
                      </label>
                    </div>
                    {v.eA ? (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
                          gap: "12px",
                          alignItems: "end",
                        }}
                      >
                        <label style={st.fieldLabel}>
                          Outcomes
                          <select value={v.e?.v} onChange={v.se?.v} id="ev1549" style={st.input}>
                            <option value="first">As first published</option>
                            <option value="restated">Restated later</option>
                          </select>
                        </label>
                        <label style={st.fieldLabel}>
                          Baseline
                          <select value={v.e?.b} onChange={v.se?.b} id="eb1549" style={st.input}>
                            <option value="fixed">Fixed at 100</option>
                            <option value="last">Last period&apos;s outcome</option>
                          </select>
                        </label>
                      </div>
                    ) : null}
                    {v.eS ? <p style={st.smallMuted}>The small set has one set of outcomes and its own baseline.</p> : null}
                    <p style={st.smallMuted}>{v.eN}</p>
                    <div style={st.row}>
                      <button type="button" onClick={v.run} style={st.buttonPrimary}>
                        Run the free example
                      </button>
                    </div>
                    {v.rM ? (
                      <p id="rm1549" tabIndex={-1} role="status" style={st.callout}>
                        {v.rM}
                      </p>
                    ) : null}
                    {v.lsn ? <p style={st.text}>{v.lsn}</p> : null}
                  </div>
                  <div style={st.stack12min}>
                    {v.noR ? (
                      <div style={st.box}>
                        <h4 style={st.h14}>No run yet</h4>
                        <p style={st.text}>Choose the settings and run the example. The result and every attempt appear here.</p>
                      </div>
                    ) : null}
                    {v.hasR ? (
                      <div style={st.box}>
                        <h4 style={st.h14}>{v.cr?.h}</h4>
                        <p id="rs1549" tabIndex={-1} role="status" style={st.answer}>
                          {v.cr?.t}
                        </p>
                        <p style={st.text}>{v.cr?.n}</p>
                        {v.cr?.can ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.cancel} style={st.button}>
                              Cancel the run
                            </button>
                          </div>
                        ) : null}
                        {v.cr?.ag ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.again} style={st.buttonPrimary}>
                              Run again
                            </button>
                          </div>
                        ) : null}
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Attempts</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("24%")}>
                                  Attempt
                                </th>
                                <th scope="col" style={st.columnHead("30%")}>
                                  State
                                </th>
                                <th scope="col" style={st.columnHead("46%")}>
                                  Reason
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.ats ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.n}
                                  </th>
                                  <td className={css.num} style={st.cell}>
                                    {r?.t}
                                  </td>
                                  <td className={css.num} style={st.cell}>
                                    {r?.w}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>Attempts</div>
                            <ul style={st.plainList}>
                              {(v.ats ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.n}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>State</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.t}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Reason</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.w}
                                      </dd>
                                    </div>
                                  </dl>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        {v.cr?.res ? (
                          <>
                            <dl style={st.factList}>
                              {(v.cr?.d ?? []).map((d: Values, i0: number) => (
                                <div key={i0} style={st.factRow}>
                                  <dt style={st.factLabel}>{d?.k}</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {d?.v}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                            <p style={st.smallMuted}>{v.cr?.z}</p>
                            <div style={st.row}>
                              <button type="button" aria-pressed={v.peP} onClick={v.peF} style={st.choice}>
                                Show the periods: {v.peT}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.cr?.wk ? (
                          <div
                            style={{
                              borderTop: "1px dashed var(--control-border)",
                              paddingTop: "10px",
                              display: "flex",
                              flexDirection: "column",
                              gap: "8px",
                            }}
                          >
                            <p style={st.tinyMutedText}>
                              Demo: the worker&apos;s steps. The system does these, not {v.whoN}, so anyone may press them here.
                            </p>
                            <div style={st.row}>
                              {v.cr?.nx ? (
                                <button type="button" onClick={v.step} id="st1549" style={st.button}>
                                  {v.cr?.nT}
                                </button>
                              ) : null}
                              {v.cr?.sp ? (
                                <button type="button" onClick={v.stop} style={st.button}>
                                  Worker stops responding
                                </button>
                              ) : null}
                              {v.cr?.cf ? (
                                <button type="button" onClick={v.conf} style={st.button}>
                                  Worker confirms the cancel
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
                {v.perO ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>
                          Periods scored in {v.cr?.id}, {v.cr?.u}
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("10%")}>
                              Period
                            </th>
                            <th scope="col" style={st.columnHead("8%")}>
                              Fold
                            </th>
                            <th scope="col" style={st.columnHead("13%")}>
                              Forecast
                            </th>
                            <th scope="col" style={st.columnHead("13%")}>
                              Baseline
                            </th>
                            <th scope="col" style={st.columnHead("12%")}>
                              Outcome
                            </th>
                            <th scope="col" style={st.columnHead("15%")}>
                              Forecast error
                            </th>
                            <th scope="col" style={st.columnHead("15%")}>
                              Baseline error
                            </th>
                            <th scope="col" style={st.columnHead("14%")}>
                              Difference
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.per ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.p}
                              </th>
                              <td className={css.num} style={st.cell}>
                                {r?.f}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.a}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.b}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.y}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.m}
                              </td>
                              <td className={css.num} style={st.cell}>
                                {r?.n}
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
                          Periods scored in {v.cr?.id}, {v.cr?.u}
                        </div>
                        <ul style={st.plainList}>
                          {(v.per ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.p}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Fold</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.f}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Forecast</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.a}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Baseline</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Outcome</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.y}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Forecast error</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.m}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Baseline error</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.n}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Difference</dt>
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
              <div style={st.columns}>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Reopen a saved study</h3>
                    <span style={st.pill}>Simulated here</span>
                  </div>
                  {v.svO ? <p style={st.text}>{v.svN}</p> : null}
                  <ul style={st.plainList}>
                    {(v.sts ?? []).map((x: Values, i0: number) => (
                      <li key={i0} style={st.disclosure}>
                        <button type="button" id={x?.id} aria-expanded={x?.exp} onClick={x?.tog} style={st.disclosureButton}>
                          <span style={st.disclosureText}>
                            <span style={st.stackMin}>
                              <span style={st.strong14}>{x?.t}</span>
                              <span style={st.tinyMutedAny}>{x?.s}</span>
                            </span>
                            <span style={{ fontSize: "13px", fontWeight: "600", color: x?.col }}>{x?.r}</span>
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
                            style={{ flex: "none", transform: `rotate(${x?.rot})` }}
                          >
                            <path d="M4 7l5 5 5-5" />
                          </svg>
                        </button>
                        {x?.open ? (
                          <div style={st.disclosureBody}>
                            <dl style={st.factList}>
                              {(x?.d ?? []).map((d: Values, i2: number) => (
                                <div key={i2} style={st.factRow}>
                                  <dt style={st.factLabel}>{d?.k}</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {d?.v}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                            {x?.dn ? (
                              <div style={st.row}>
                                <button type="button" onClick={x?.dl} style={st.button}>
                                  Download what you may see
                                </button>
                                {x?.ex ? (
                                  <button type="button" onClick={x?.op} style={st.button}>
                                    Open this run
                                  </button>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <div style={st.row}>
                    <button type="button" onClick={v.reload} style={st.button}>
                      Reload the page (demo)
                    </button>
                  </div>
                  {v.lM ? (
                    <p id="lm1549" tabIndex={-1} role="status" style={st.callout}>
                      {v.lM}
                    </p>
                  ) : null}
                  <p style={st.tinyMutedText}>
                    Downloads are demo files made in your browser. They hold only what you can see here. No stored studies or shared files
                    exist in the product yet.
                  </p>
                  <div style={st.row}>
                    <button type="button" aria-disabled="true" aria-describedby="ix1549" style={st.buttonHeld}>
                      ⊘ All recorded studies by kind of model
                    </button>
                  </div>
                  <p id="ix1549" style={st.tinyMuted}>
                    This index is an existing page of the product. It is not connected in this demo.
                  </p>
                </section>
                {v.vOk ? (
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Can two studies be compared?</h3>
                      <span style={st.pill}>Simulated here</span>
                    </div>
                    <p style={st.smallMuted}>STY-0112 against another study. Switch on what differs:</p>
                    <div role="group" aria-label="Differences" style={st.wrap8}>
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
                    <p id="cm1549" tabIndex={-1} role="status" style={st.answer}>
                      {v.cmT}
                    </p>
                    <p style={st.text}>{v.cmP}</p>
                    {v.cmO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>What differs</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("21%")}>
                                  Field
                                </th>
                                <th scope="col" style={st.columnHead("21%")}>
                                  STY-0112
                                </th>
                                <th scope="col" style={st.columnHead("21%")}>
                                  Other study
                                </th>
                                <th scope="col" style={st.columnHead("37%")}>
                                  Next step
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.cmr ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>What differs</div>
                            <ul style={st.plainList}>
                              {(v.cmr ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>STY-0112</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Other study</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Next step</dt>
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
                    <p style={st.tinyMutedText}>
                      The check also covers what is forecast and the kind of model. No single check in the product covers all of this yet.
                    </p>
                  </section>
                ) : null}
              </div>
              {v.vOk ? (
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
                          <strong>Study and months counted</strong>
                          <br />
                          study_id, months_planned, months_counted
                          <br />
                          <span style={st.muted}>Demo study STY-0112, the same values as board #1540. Counts are calculated here.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Average error and 95% interval</strong>
                          <br />
                          mean_error, interval_low, interval_high
                          <br />
                          <span style={st.muted}>
                            Calculated here over the counted months with a Student t interval. A demo choice, not an approved method.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Fold state and lowest to highest month</strong>
                          <br />
                          fold_id, months_in_fold, fold_state
                          <br />
                          <span style={st.muted}>Calculated here. A fold covers three month-end cutoffs.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Failed runs and reasons</strong>
                          <br />
                          run_state, failure_layer
                          <br />
                          <span style={st.muted}>Recorded demo data. The four causes match board #1540.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Months left out</strong>
                          <br />
                          left_out_history, left_out_not_known
                          <br />
                          <span style={st.muted}>Rules simulated here. Known outcomes are those published by 15 Dec 2026.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Estimate and limit</strong>
                          <br />
                          estimate_minor, limit_minor
                          <br />
                          <span style={st.muted}>
                            Demo prices per run from board #1540. The quote rules are on main as tested code (#1933). Nothing in
                            the running product calls them.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Free example</strong>
                          <br />
                          example_id, scored, excluded, missing
                          <br />
                          <span style={st.muted}>
                            Data from the repository&apos;s backtest test. Scored here by listing every possible redraw; checked against the
                            repository&apos;s function.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Attempts</strong>
                          <br />
                          attempt_no, attempt_state, reason
                          <br />
                          <span style={st.muted}>Simulated here. The product&apos;s job coordinator is internal and runs no backtest.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Final test months seen</strong>
                          <br />
                          viewed_by, viewed_at
                          <br />
                          <span style={st.muted}>
                            Demo record. No screen or route records a viewing. A database register is proposed in open change #1872.
                          </span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
          {v.acNo ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>This study is not available to you</h3>
                <span style={st.pill}>Simulated here</span>
              </div>
              <p id="na1549" tabIndex={-1} role="status" style={st.answer}>
                {v.naT}
              </p>
              <p style={st.text}>{v.naN}</p>
              {v.home ? (
                <label style={st.fieldLabel}>
                  Acting as
                  <select value={v.who} onChange={v.setWho} id="who1549" style={st.input}>
                    <option value="RL">R. Lindqvist, analyst</option>
                    <option value="MH">M. Haddad, reviewer</option>
                    <option value="AO">A. Okafor, treasurer and owner</option>
                    <option value="JP">J. Park, can only read</option>
                  </select>
                </label>
              ) : null}
            </section>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div style={st.row}>
              <button type="button" aria-pressed={v.acP} onClick={v.acF} style={st.choice}>
                Project access for {v.whoN}: {v.acT}
              </button>
              <button type="button" aria-pressed={v.orP} onClick={v.orF} style={st.choice}>
                Organisation: {v.orgN}
              </button>
              <button type="button" aria-pressed={v.daP} onClick={v.daF} style={st.choice}>
                Example data access: {v.daT}
              </button>
              <button type="button" onClick={v.old} style={st.button}>
                Open an old link
              </button>
            </div>
            {v.dM ? (
              <p id="dm1549" tabIndex={-1} role="status" style={st.callout}>
                {v.dM}
              </p>
            ) : null}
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
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>Check the missing fold, then save the study for review</h3>
          </div>
          <p style={st.lead}>
            STY-0112 answers the question feed by feed, but F11 has no result. Look at why its three months do not count. Then save the
            study for M. Haddad. Saving is proposed, and nothing is sent.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              Show the missing fold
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
            <h3 style={st.h18}>No saved studies for MDL-0009 v0.2</h3>
          </div>
          <p style={st.lead}>
            Its valuation calculator is not connected, so no study can start. The page then shows no results and no set-up for this version.
            Choose MDL-0007 v1.3 to see its study, or run the free example, which needs no model.
          </p>
          <div>
            <button type="button" onClick={v.back?.emp} style={st.buttonPrimaryBase}>
              Show what this version can do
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
            <h3 style={st.h18}>Reading the saved study</h3>
          </div>
          <p style={st.lead}>Results appear together once every fold has been read. No partial figures and no early winner are shown.</p>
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
            <h3 style={st.h18}>This study is not available to you</h3>
          </div>
          <p style={st.lead}>
            Your access to this project has ended. Figures, evidence and old links are cleared, and nothing is named. Ask the project owner
            for access.
          </p>
          <div>
            <button type="button" onClick={v.back?.den} style={st.buttonPrimaryBase}>
              Show the blocked page (demo)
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
            <h3 style={st.h18}>A newer version of DL-B is out</h3>
          </div>
          <p style={st.lead}>
            STY-0112 keeps DL-B v2 and stays readable. DL-B v3 needs its own study. No price is known for it yet, so approval cannot be
            asked for.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              Set up a study on DL-B v3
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
            <h3 style={st.h18}>The run was interrupted</h3>
          </div>
          <p style={st.lead}>
            The worker stopped responding during attempt 1 of the free example. That attempt stays on the list. Running again adds attempt
            2, which starts from fold 1.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Open the interrupted run
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1549() {
  return <IssueScreen issue={1549} screen={Screen} context={Context} view={View} />;
}
