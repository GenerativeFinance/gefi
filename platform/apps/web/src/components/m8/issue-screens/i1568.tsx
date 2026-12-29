"use client";
// #1568 Dated project funding gap
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1568.mjs";
import { Kpi, IssueScreen, type Values } from "./issue-screen";
import css from "./issue-screen.module.css";
import * as st from "./styles";

function Context({ v }: { v: Values }) {
  return (
    <>
      <span style={st.tinyNote}>Northwind Analytics (demo){v.hdP ? <> · PRJ-023</> : null}</span>
    </>
  );
}

function View({ v }: { v: Values }) {
  return (
    <div style={st.screen}>
      <div style={st.stack6}>
        <div style={st.tinyNote}>/funding/gap (proposed)</div>
        <h2 style={st.title}>{v.h1T}</h2>
        <p style={st.intro}>How much cash the project is short, and by which date.{v.inT}</p>
      </div>
      {v.is?.primary && v.ok ? (
        <div style={st.kpiGrid}>
          <Kpi label="Amount needed" value={v.k1} note={v.k1s} />
          <Kpi label="First day below the reserve" value={v.k2} note={v.k2s} />
          <Kpi label="Lowest balance" value={v.k3} note={v.k3s} />
          <Kpi label="Closing balance" value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.den ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Nothing to show</h3>
                <span style={st.pill}>Proposed, not in the product</span>
              </div>
              <p id="den1568" tabIndex={-1} role="status" style={st.answer}>
                J. Park, read-only, cannot open this page.
              </p>
              <p style={st.text}>
                No amount, date or run is shown, not even whether there is one. Ask A. Okafor, who owns the project. This access rule is
                proposed.
              </p>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>{v.q1}</h3>
                  <span style={st.pill}>Simulated here</span>
                </div>
                <p id="hd1568" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.oldY ? (
                  <p
                    id="old1568"
                    tabIndex={-1}
                    role="status"
                    style={{
                      margin: "0",
                      fontSize: "14px",
                      lineHeight: "1.5",
                      color: "var(--wa)",
                      fontWeight: "400",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {v.oldT}
                  </p>
                ) : null}
                {v.manyY ? (
                  <div role="group" aria-label="Calculation shown" style={st.wrap8}>
                    {(v.shown ?? []).map((o: Values, i0: number) => (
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
                {v.cY ? (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "flex-start" }}>
                      <div style={{ flex: "3 1 480px", minWidth: "0", maxWidth: "100%" }}>
                        <div style={st.stack12min}>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>Dated cash, USD</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("19%")}>
                                    Date
                                  </th>
                                  <th scope="col" style={st.columnHead("19%")}>
                                    Movement
                                  </th>
                                  <th scope="col" style={st.columnHead("20%", "right")}>
                                    In or out
                                  </th>
                                  <th scope="col" style={st.columnHead("19%", "right")}>
                                    Balance
                                  </th>
                                  <th scope="col" style={st.columnHead("23%")}>
                                    Against the reserve
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.cash ?? []).map((r: Values, i0: number) => (
                                  <tr key={i0}>
                                    <th scope="row" style={st.cellHead}>
                                      {r?.a}
                                    </th>
                                    <td className={css.num} style={st.cell}>
                                      {r?.b}
                                    </td>
                                    <td className={css.num} style={st.cellRight}>
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.c}</span>
                                    </td>
                                    <td className={css.num} style={st.cellRight}>
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.d}</span>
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
                              <div style={st.strong14}>Dated cash, USD</div>
                              <ul style={st.plainList}>
                                {(v.cash ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Movement</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>In or out</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          <span style={{ whiteSpace: "nowrap" }}>{r?.c}</span>
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Balance</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          <span style={{ whiteSpace: "nowrap" }}>{r?.d}</span>
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Against the reserve</dt>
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
                          <p style={st.tinyMutedText}>{v.estT}</p>
                        </div>
                      </div>
                      <div style={{ flex: "2 1 320px", minWidth: "0", maxWidth: "100%" }}>
                        <div style={st.stack12min}>
                          <h4 style={st.h14}>Balance around payroll</h4>
                          <div role="img" aria-label={v.g1?.alt} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                            <div
                              style={{
                                position: "relative",
                                height: "180px",
                                border: "1px solid var(--ln)",
                                borderRadius: "8px",
                                background: "var(--bg)",
                                overflow: "hidden",
                              }}
                            >
                              <svg
                                aria-hidden="true"
                                width="100%"
                                height="100%"
                                viewBox="0 0 100 100"
                                preserveAspectRatio="none"
                                fill="none"
                                style={{ display: "block" }}
                              >
                                <line
                                  x1="0"
                                  x2="100"
                                  y1={v.g1?.zero}
                                  y2={v.g1?.zero}
                                  stroke="var(--ln)"
                                  strokeWidth="1"
                                  strokeDasharray=""
                                  vectorEffect="non-scaling-stroke"
                                />
                                <line
                                  x1="0"
                                  x2="100"
                                  y1={v.g1?.res}
                                  y2={v.g1?.res}
                                  stroke="var(--wa)"
                                  strokeWidth="1.5"
                                  strokeDasharray="5 4"
                                  vectorEffect="non-scaling-stroke"
                                />
                                <polyline
                                  points={v.g1?.a}
                                  stroke="var(--mu)"
                                  strokeWidth="2"
                                  strokeDasharray=""
                                  vectorEffect="non-scaling-stroke"
                                />
                                <polyline
                                  points={v.g1?.b}
                                  stroke="var(--prit)"
                                  strokeWidth="2.5"
                                  strokeDasharray=""
                                  vectorEffect="non-scaling-stroke"
                                />
                              </svg>
                              {(v.g1?.labs ?? []).map((q: Values, i0: number) => (
                                <span
                                  key={i0}
                                  className={css.num}
                                  style={{
                                    position: "absolute",
                                    left: q?.l,
                                    top: q?.y,
                                    transform: `translateX(${q?.x})`,
                                    fontSize: "12px",
                                    lineHeight: "16px",
                                    whiteSpace: "nowrap",
                                    color: q?.c,
                                  }}
                                >
                                  {q?.t}
                                </span>
                              ))}
                              {v.g1?.dotY ? (
                                <span
                                  style={{
                                    position: "absolute",
                                    left: v.g1?.dx,
                                    top: v.g1?.dy,
                                    width: "10px",
                                    height: "10px",
                                    margin: "-5px 0 0 -5px",
                                    borderRadius: "99px",
                                    background: "var(--tx)",
                                    border: "2px solid var(--bg)",
                                    boxSizing: "border-box",
                                  }}
                                />
                              ) : null}
                            </div>
                            <div style={{ position: "relative", height: "16px" }}>
                              {(v.g1?.ticks ?? []).map((q: Values, i0: number) => (
                                <span
                                  key={i0}
                                  className={css.num}
                                  style={{
                                    position: "absolute",
                                    left: q?.l,
                                    top: "0",
                                    transform: `translateX(${q?.x})`,
                                    fontSize: "12px",
                                    lineHeight: "16px",
                                    whiteSpace: "nowrap",
                                    color: q?.c,
                                  }}
                                >
                                  {q?.t}
                                </span>
                              ))}
                            </div>
                          </div>
                          <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                            <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                              <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                                <line x1="0" x2="34" y1="3" y2="3" stroke="var(--mu)" strokeWidth="3" strokeDasharray="" />
                              </svg>
                              <span className={css.num}>Dated balance</span>
                            </li>
                            <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                              <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                                <line x1="0" x2="34" y1="3" y2="3" stroke="var(--wa)" strokeWidth="3" strokeDasharray="5 4" />
                              </svg>
                              <span className={css.num}>Reserve</span>
                            </li>
                            <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                              <span
                                aria-hidden="true"
                                style={{ width: "8px", height: "8px", borderRadius: "99px", background: "var(--tx)", flex: "none" }}
                              />
                              <span>{v.dotT}</span>
                            </li>
                          </ul>
                          <p style={st.small}>{v.planT}</p>
                          <p style={st.tinyMutedText}>{v.handT}</p>
                        </div>
                      </div>
                    </div>
                    <p style={st.text}>{v.nextT}</p>
                  </>
                ) : null}
              </section>
              {v.noC ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Which runs is this based on?</h3>
                    <span style={st.pill}>Demo data, read only</span>
                  </div>
                  {v.cY ? (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <div style={st.stack12min}>
                        <h4 style={st.h14}>Fixed for this calculation</h4>
                        <dl style={st.factList}>
                          {(v.pins ?? []).map((d: Values, i0: number) => (
                            <div key={i0} style={st.factRow}>
                              <dt style={st.factLabel}>{d?.k}</dt>
                              <dd className={css.num} style={st.factValue}>
                                {d?.v}
                              </dd>
                            </div>
                          ))}
                        </dl>
                        <h4 style={st.h14}>Models that cannot be used here yet</h4>
                        <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                          {(v.mods ?? []).map((x: Values, i0: number) => (
                            <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                              <strong>{x?.t}</strong> {x?.w}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div style={st.stack12min}>
                        <h4 style={st.h14}>The two linked runs, read only</h4>
                        <ul style={st.plainList}>
                          {(v.runs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.disclosure}>
                              <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                                <span style={st.disclosureText}>
                                  <span style={st.stackMin}>
                                    <span style={st.strong14}>{r?.t}</span>
                                    <span style={st.tinyMutedAny}>{r?.sub}</span>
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
                                  <p style={st.tinyMutedText}>{r?.n}</p>
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                        <p id="pk1568" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.pkH}
                        </p>
                        {v.pdY ? (
                          <>
                            <p style={st.tinyMutedText}>13-week schedule</p>
                            <div role="group" aria-label="13-week schedule" style={st.wrap8}>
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
                            <p style={st.tinyMutedText}>24-month plan</p>
                          </>
                        ) : null}
                        <div role="group" aria-label="24-month plan" style={st.wrap8}>
                          {(v.pps ?? []).map((o: Values, i0: number) => (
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
                          id="pr1568"
                          tabIndex={-1}
                          role="status"
                          style={{
                            margin: "0",
                            fontSize: "14px",
                            lineHeight: "1.5",
                            color: v.prCol,
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.prT}
                        </p>
                        {v.prD ? <p style={st.small}>{v.prD}</p> : null}
                        {v.prB ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.prGo} id="prep1568" style={st.buttonPrimary}>
                              {v.prBT}
                            </button>
                          </div>
                        ) : null}
                        {v.mg?.run ? (
                          <>
                            <p
                              id="mrun1568"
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
                              {v.mgT}
                            </p>
                            {v.mgS ? (
                              <div style={st.row}>
                                <button type="button" onClick={v.mgGo} style={st.button}>
                                  {v.mgB}
                                </button>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                  {v.noC ? (
                    <div style={st.stack12min}>
                      <p id="pk1568" tabIndex={-1} role="status" style={st.textStrong}>
                        {v.pkH}
                      </p>
                      {v.pdY ? (
                        <>
                          <p style={st.tinyMutedText}>13-week schedule</p>
                          <div role="group" aria-label="13-week schedule" style={st.wrap8}>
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
                          <p style={st.tinyMutedText}>24-month plan</p>
                        </>
                      ) : null}
                      <div role="group" aria-label="24-month plan" style={st.wrap8}>
                        {(v.pps ?? []).map((o: Values, i0: number) => (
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
                        id="pr1568"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "14px",
                          lineHeight: "1.5",
                          color: v.prCol,
                          fontWeight: "400",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.prT}
                      </p>
                      {v.prD ? <p style={st.small}>{v.prD}</p> : null}
                      {v.prB ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.prGo} id="prep1568" style={st.buttonPrimary}>
                            {v.prBT}
                          </button>
                        </div>
                      ) : null}
                      {v.mg?.run ? (
                        <>
                          <p
                            id="mrun1568"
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
                            {v.mgT}
                          </p>
                          {v.mgS ? (
                            <div style={st.row}>
                              <button type="button" onClick={v.mgGo} style={st.button}>
                                {v.mgB}
                              </button>
                            </div>
                          ) : null}
                        </>
                      ) : null}
                      <h4 style={st.h14}>Models that cannot be used here yet</h4>
                      <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                        {(v.mods ?? []).map((x: Values, i0: number) => (
                          <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                            <strong>{x?.t}</strong> {x?.w}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </section>
              ) : null}
              {v.cY ? (
                <>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>What if the money arrives before or after payroll?</h3>
                      <span style={st.pill}>Hypothetical, tested here</span>
                    </div>
                    {v.oldY ? (
                      <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                        {v.oldB}
                      </p>
                    ) : null}
                    <p style={st.smallMuted}>
                      This moves one test receipt. It never changes the calculation above, and it creates no money.
                    </p>
                    <div style={st.columns}>
                      <div style={st.stack12min}>
                        <div role="group" aria-label="Move the receipt" style={st.wrap8}>
                          {(v.mv1 ?? []).map((o: Values, i0: number) => (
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
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Test amount, USD
                            <input
                              type="text"
                              inputMode="decimal"
                              id="ra1568"
                              value={v.ra}
                              onChange={v.setRa}
                              aria-invalid={v.inv?.err?.ra}
                              aria-describedby="e-ra1568"
                              style={st.input}
                            />
                          </label>
                          <label style={st.fieldLabel}>
                            Arrives<span style={st.lightMuted}>{v.dw?.rd}</span>
                            <input
                              type="date"
                              id="rd1568"
                              value={v.rd}
                              onChange={v.setRd}
                              aria-invalid={v.inv?.err?.rd}
                              aria-describedby="e-rd1568"
                              style={st.input}
                            />
                          </label>
                        </div>
                        {v.err?.ra ? (
                          <p role="alert" id="e-ra1568" style={st.fieldError}>
                            {v.err?.ra}
                          </p>
                        ) : null}
                        {v.err?.rd ? (
                          <p role="alert" id="e-rd1568" style={st.fieldError}>
                            {v.err?.rd}
                          </p>
                        ) : null}
                        {v.rpY ? (
                          <label style={st.fieldLabel}>
                            {v.rpL}
                            <select value={v.rp} onChange={v.setRp} id="rp1568" style={st.input}>
                              <option value="unknown">Not known</option>
                              <option value="before">Before it</option>
                              <option value="after">After it</option>
                            </select>
                          </label>
                        ) : null}
                        <div style={st.row}>
                          <button type="button" onClick={v.stepB} style={st.button}>
                            Earlier banking day
                          </button>
                          <button type="button" onClick={v.stepF} style={st.button}>
                            Later banking day
                          </button>
                        </div>
                        <div role="group" aria-label="Amount" style={st.wrap8}>
                          {(v.amts ?? []).map((o: Values, i0: number) => (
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
                        {v.stT ? <p style={st.smallMuted}>{v.stT}</p> : null}
                        <div style={st.row}>
                          <button type="button" aria-expanded={v.dayP} onClick={v.dayF} style={st.choice}>
                            {v.dayT}
                          </button>
                        </div>
                        <p style={st.small}>{v.sameT}</p>
                      </div>
                      <div style={st.stack12min}>
                        <p
                          id="rr1568"
                          tabIndex={-1}
                          role="status"
                          style={{
                            margin: "0",
                            fontSize: "18px",
                            lineHeight: "1.5",
                            color: v.rCol,
                            fontWeight: "600",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.rT}
                        </p>
                        <p style={st.text}>{v.rP}</p>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>{v.mvC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("31%")}>
                                  Case
                                </th>
                                <th scope="col" style={st.columnHead("23%", "right")}>
                                  Still needed
                                </th>
                                <th scope="col" style={st.columnHead("23%", "right")}>
                                  Lowest balance
                                </th>
                                <th scope="col" style={st.columnHead("23%", "right")}>
                                  Closing balance
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.moves ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.a}
                                  </th>
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    {r?.c}
                                  </td>
                                  <td className={css.num} style={st.cellRight}>
                                    <span style={{ whiteSpace: "nowrap" }}>{r?.e}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : null}
                        {v.narrow ? (
                          <div style={st.stack8}>
                            <div style={st.strong14}>{v.mvC}</div>
                            <ul style={st.plainList}>
                              {(v.moves ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Still needed</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ fontWeight: "600", color: r?.col }}>{r?.b}</span>
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Lowest balance</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Closing balance</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        <span style={{ whiteSpace: "nowrap" }}>{r?.e}</span>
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
                    {v.dayO ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", alignItems: "flex-start" }}>
                        <div style={{ flex: "2 1 320px", minWidth: "0", maxWidth: "100%" }}>
                          <div style={st.stack12min}>
                            <h4 style={st.h14}>Balance with the test money</h4>
                            <div role="img" aria-label={v.g2?.alt} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                              <div
                                style={{
                                  position: "relative",
                                  height: "180px",
                                  border: "1px solid var(--ln)",
                                  borderRadius: "8px",
                                  background: "var(--bg)",
                                  overflow: "hidden",
                                }}
                              >
                                <svg
                                  aria-hidden="true"
                                  width="100%"
                                  height="100%"
                                  viewBox="0 0 100 100"
                                  preserveAspectRatio="none"
                                  fill="none"
                                  style={{ display: "block" }}
                                >
                                  <line
                                    x1="0"
                                    x2="100"
                                    y1={v.g2?.zero}
                                    y2={v.g2?.zero}
                                    stroke="var(--ln)"
                                    strokeWidth="1"
                                    strokeDasharray=""
                                    vectorEffect="non-scaling-stroke"
                                  />
                                  <line
                                    x1="0"
                                    x2="100"
                                    y1={v.g2?.res}
                                    y2={v.g2?.res}
                                    stroke="var(--wa)"
                                    strokeWidth="1.5"
                                    strokeDasharray="5 4"
                                    vectorEffect="non-scaling-stroke"
                                  />
                                  <polyline
                                    points={v.g2?.a}
                                    stroke="var(--mu)"
                                    strokeWidth="2"
                                    strokeDasharray=""
                                    vectorEffect="non-scaling-stroke"
                                  />
                                  <polyline
                                    points={v.g2?.b}
                                    stroke="var(--prit)"
                                    strokeWidth="2.5"
                                    strokeDasharray=""
                                    vectorEffect="non-scaling-stroke"
                                  />
                                </svg>
                                {(v.g2?.labs ?? []).map((q: Values, i0: number) => (
                                  <span
                                    key={i0}
                                    className={css.num}
                                    style={{
                                      position: "absolute",
                                      left: q?.l,
                                      top: q?.y,
                                      transform: `translateX(${q?.x})`,
                                      fontSize: "12px",
                                      lineHeight: "16px",
                                      whiteSpace: "nowrap",
                                      color: q?.c,
                                    }}
                                  >
                                    {q?.t}
                                  </span>
                                ))}
                                {v.g2?.dotY ? (
                                  <span
                                    style={{
                                      position: "absolute",
                                      left: v.g2?.dx,
                                      top: v.g2?.dy,
                                      width: "10px",
                                      height: "10px",
                                      margin: "-5px 0 0 -5px",
                                      borderRadius: "99px",
                                      background: "var(--tx)",
                                      border: "2px solid var(--bg)",
                                      boxSizing: "border-box",
                                    }}
                                  />
                                ) : null}
                              </div>
                              <div style={{ position: "relative", height: "16px" }}>
                                {(v.g2?.ticks ?? []).map((q: Values, i0: number) => (
                                  <span
                                    key={i0}
                                    className={css.num}
                                    style={{
                                      position: "absolute",
                                      left: q?.l,
                                      top: "0",
                                      transform: `translateX(${q?.x})`,
                                      fontSize: "12px",
                                      lineHeight: "16px",
                                      whiteSpace: "nowrap",
                                      color: q?.c,
                                    }}
                                  >
                                    {q?.t}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <ul
                              style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}
                            >
                              <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                                <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                                  <line x1="0" x2="34" y1="3" y2="3" stroke="var(--mu)" strokeWidth="3" strokeDasharray="" />
                                </svg>
                                <span className={css.num}>Without the test money</span>
                              </li>
                              <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                                <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                                  <line x1="0" x2="34" y1="3" y2="3" stroke="var(--prit)" strokeWidth="3" strokeDasharray="" />
                                </svg>
                                <span className={css.num}>With the test money</span>
                              </li>
                              <li style={{ display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
                                <svg aria-hidden="true" width="34" height="6" style={st.noShrink}>
                                  <line x1="0" x2="34" y1="3" y2="3" stroke="var(--wa)" strokeWidth="3" strokeDasharray="5 4" />
                                </svg>
                                <span className={css.num}>Reserve</span>
                              </li>
                            </ul>
                          </div>
                        </div>
                        <div style={{ flex: "3 1 480px", minWidth: "0", maxWidth: "100%" }}>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>With the test receipt, USD</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("20%")}>
                                    Date
                                  </th>
                                  <th scope="col" style={st.columnHead("20%")}>
                                    Movement
                                  </th>
                                  <th scope="col" style={st.columnHead("20%", "right")}>
                                    In or out
                                  </th>
                                  <th scope="col" style={st.columnHead("19%", "right")}>
                                    Balance
                                  </th>
                                  <th scope="col" style={st.columnHead("21%")}>
                                    Against the reserve
                                  </th>
                                </tr>
                              </thead>
                              <tbody>
                                {(v.days ?? []).map((r: Values, i0: number) => (
                                  <tr key={i0}>
                                    <th scope="row" style={st.cellHead}>
                                      {r?.a}
                                    </th>
                                    <td className={css.num} style={st.cell}>
                                      {r?.b}
                                    </td>
                                    <td className={css.num} style={st.cellRight}>
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.c}</span>
                                    </td>
                                    <td className={css.num} style={st.cellRight}>
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.d}</span>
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
                              <div style={st.strong14}>With the test receipt, USD</div>
                              <ul style={st.plainList}>
                                {(v.days ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Movement</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          {r?.b}
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>In or out</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          <span style={{ whiteSpace: "nowrap" }}>{r?.c}</span>
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Balance</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          <span style={{ whiteSpace: "nowrap" }}>{r?.d}</span>
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Against the reserve</dt>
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
                      </div>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Could a grant, credit or equity cover it?</h3>
                      <span style={st.pill}>Hypothetical, tested here</span>
                    </div>
                    {v.oldY ? (
                      <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                        {v.oldB}
                      </p>
                    ) : null}
                    <p id="cs1568" tabIndex={-1} role="status" style={st.answer}>
                      {v.csT}
                    </p>
                    <p style={st.smallMuted}>
                      Three hypothetical cases, each tested alone. None is offered or applied for in GeFi, and none is in the calculation
                      above. Amounts in USD.
                    </p>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>The three cases side by side, USD</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("16%")} />
                            <th scope="col" style={st.columnHead("28%")}>
                              Delayed grant, a request not awarded
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              Credit draw, made-up terms, no lender
                            </th>
                            <th scope="col" style={st.columnHead("28%")}>
                              Equity, made-up terms, no investor
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.ct ?? []).map((r: Values, i0: number) => (
                            <tr key={i0}>
                              <th scope="row" style={st.cellHead}>
                                {r?.a}
                              </th>
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: r?.w, color: r?.bk }}>{r?.b}</span>
                              </td>
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: r?.w, color: r?.ck }}>{r?.c}</span>
                              </td>
                              <td className={css.num} style={st.cell}>
                                <span style={{ fontWeight: r?.w, color: r?.dk }}>{r?.d}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : null}
                    {v.narrow ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                        {(v.cases ?? []).map((x: Values, i0: number) => (
                          <section
                            key={i0}
                            style={{
                              border: "1px solid var(--ln)",
                              borderTop: `4px solid ${x?.col}`,
                              borderRadius: "8px",
                              padding: "12px",
                              display: "flex",
                              flexDirection: "column",
                              gap: "10px",
                              minWidth: "0",
                            }}
                          >
                            <h4 style={st.h14}>{x?.title}</h4>
                            <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.45", fontWeight: "600", color: x?.col }}>{x?.res}</p>
                            <dl style={st.factList}>
                              {(x?.rows ?? []).map((d: Values, i2: number) => (
                                <div key={i2} style={st.factRow}>
                                  <dt style={st.factLabel}>{d?.k}</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {d?.v}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          </section>
                        ))}
                      </div>
                    ) : null}
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                      <div role="group" aria-label="Change the terms of a case" style={st.wrap8}>
                        {(v.eds ?? []).map((o: Values, i0: number) => (
                          <button
                            key={i0}
                            type="button"
                            aria-expanded={o?.on}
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
                      <button type="button" aria-expanded={v.ntP} onClick={v.ntF} style={st.choice}>
                        {v.ntT}
                      </button>
                    </div>
                    {v.ntO ? (
                      <>
                        <ul style={st.plainListTight}>
                          {(v.notes ?? []).map((x: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                fontSize: "13px",
                                lineHeight: "1.5",
                                borderLeft: "2px solid var(--control-border)",
                                paddingLeft: "10px",
                                overflowWrap: "anywhere",
                              }}
                            >
                              <strong>{x?.t}</strong> {x?.w}
                            </li>
                          ))}
                        </ul>
                        <h4 style={st.h14}>Not calculated, because something is not settled</h4>
                        <ul style={st.plainListTight}>
                          {(v.unres ?? []).map((x: Values, i0: number) => (
                            <li
                              key={i0}
                              style={{
                                fontSize: "13px",
                                lineHeight: "1.5",
                                borderLeft: "2px solid var(--control-border)",
                                paddingLeft: "10px",
                                overflowWrap: "anywhere",
                              }}
                            >
                              <strong>{x?.t}</strong> {x?.w}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                    {v.ed?.grant ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Terms of the delayed grant</h4>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Arrives<span style={st.lightMuted}>{v.dw?.gd}</span>
                            <input
                              type="date"
                              id="gd1568"
                              value={v.gd}
                              onChange={v.setGd}
                              aria-invalid={v.inv?.err?.gd}
                              aria-describedby="e-gd1568"
                              style={st.input}
                            />
                          </label>
                        </div>
                        {v.err?.gd ? (
                          <p role="alert" id="e-gd1568" style={st.fieldError}>
                            {v.err?.gd}
                          </p>
                        ) : null}
                        {v.gpY ? (
                          <label style={st.fieldLabel}>
                            {v.gpL}
                            <select value={v.gp} onChange={v.setGp} id="gp1568" style={st.input}>
                              <option value="unknown">Not known</option>
                              <option value="before">Before it</option>
                              <option value="after">After it</option>
                            </select>
                          </label>
                        ) : null}
                        <label style={st.checkRow}>
                          <input type="checkbox" checked={!!v.gr} onChange={v.setGr} style={st.checkbox} />
                          The money is restricted to certain costs
                        </label>
                        <p style={st.tinyMutedText}>The amount is the one requested in APP-0021.</p>
                      </div>
                    ) : null}
                    {v.ed?.credit ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Terms of the credit draw, made up for this test</h4>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Debt limit, USD
                            <input
                              type="text"
                              inputMode="decimal"
                              id="cl1568"
                              value={v.cl}
                              onChange={v.setCl}
                              aria-invalid={v.inv?.err?.cl}
                              aria-describedby="e-cl1568"
                              style={st.input}
                            />
                          </label>
                          <label style={st.fieldLabel}>
                            Fee, % of the draw
                            <input
                              type="text"
                              inputMode="decimal"
                              id="cf1568"
                              value={v.cf}
                              onChange={v.setCf}
                              aria-invalid={v.inv?.err?.cf}
                              aria-describedby="e-cf1568"
                              style={st.input}
                            />
                          </label>
                          <label style={st.fieldLabel}>
                            Interest, % a year
                            <input
                              type="text"
                              inputMode="decimal"
                              id="ci1568"
                              value={v.ci}
                              onChange={v.setCi}
                              aria-invalid={v.inv?.err?.ci}
                              aria-describedby="e-ci1568"
                              style={st.input}
                            />
                          </label>
                        </div>
                        {v.err?.cl ? (
                          <p role="alert" id="e-cl1568" style={st.fieldError}>
                            {v.err?.cl}
                          </p>
                        ) : null}
                        {v.err?.cf ? (
                          <p role="alert" id="e-cf1568" style={st.fieldError}>
                            {v.err?.cf}
                          </p>
                        ) : null}
                        {v.err?.ci ? (
                          <p role="alert" id="e-ci1568" style={st.fieldError}>
                            {v.err?.ci}
                          </p>
                        ) : null}
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Arrives<span style={st.lightMuted}>{v.dw?.ca}</span>
                            <input
                              type="date"
                              id="ca1568"
                              value={v.ca}
                              onChange={v.setCa}
                              aria-invalid={v.inv?.err?.ca}
                              aria-describedby="e-ca1568"
                              style={st.input}
                            />
                          </label>
                          <label style={st.fieldLabel}>
                            Paid back<span style={st.lightMuted}>{v.dw?.cr}</span>
                            <input
                              type="date"
                              id="cr1568"
                              value={v.cr}
                              onChange={v.setCr}
                              aria-invalid={v.inv?.err?.cr}
                              aria-describedby="e-cr1568"
                              style={st.input}
                            />
                          </label>
                        </div>
                        {v.err?.ca ? (
                          <p role="alert" id="e-ca1568" style={st.fieldError}>
                            {v.err?.ca}
                          </p>
                        ) : null}
                        {v.err?.cr ? (
                          <p role="alert" id="e-cr1568" style={st.fieldError}>
                            {v.err?.cr}
                          </p>
                        ) : null}
                        {v.capY ? (
                          <label style={st.fieldLabel}>
                            {v.capL}
                            <select value={v.cap} onChange={v.setCap} id="cap1568" style={st.input}>
                              <option value="unknown">Not known</option>
                              <option value="before">Before it</option>
                              <option value="after">After it</option>
                            </select>
                          </label>
                        ) : null}
                        {v.crpY ? (
                          <label style={st.fieldLabel}>
                            {v.crpL}
                            <select value={v.crp} onChange={v.setCrp} id="crp1568" style={st.input}>
                              <option value="unknown">Not known</option>
                              <option value="before">Before it</option>
                              <option value="after">After it</option>
                            </select>
                          </label>
                        ) : null}
                        {v.limY ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.limGo} style={st.button}>
                              Test a limit of {v.limT}
                            </button>
                          </div>
                        ) : null}
                        <p style={st.tinyMutedText}>
                          Interest counts actual days over a 360-day year. Fee and interest are rounded up to a cent. A percentage fee is a
                          rule of this demo.
                        </p>
                      </div>
                    ) : null}
                    {v.ed?.equity ? (
                      <div style={st.boxStrong}>
                        <h4 style={st.h14}>Terms of the equity case, made up for this test</h4>
                        <p style={st.smallMuted}>Value of the company before the investment. {v.shT} shares exist.</p>
                        <div role="group" aria-label="Value before the investment" style={st.wrap8}>
                          {(v.vals ?? []).map((o: Values, i0: number) => (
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
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Arrives<span style={st.lightMuted}>{v.dw?.ea}</span>
                            <input
                              type="date"
                              id="ea1568"
                              value={v.ea}
                              onChange={v.setEa}
                              aria-invalid={v.inv?.err?.ea}
                              aria-describedby="e-ea1568"
                              style={st.input}
                            />
                          </label>
                        </div>
                        {v.err?.ea ? (
                          <p role="alert" id="e-ea1568" style={st.fieldError}>
                            {v.err?.ea}
                          </p>
                        ) : null}
                        {v.eapY ? (
                          <label style={st.fieldLabel}>
                            {v.eapL}
                            <select value={v.eap} onChange={v.setEap} id="eap1568" style={st.input}>
                              <option value="unknown">Not known</option>
                              <option value="before">Before it</option>
                              <option value="after">After it</option>
                            </select>
                          </label>
                        ) : null}
                      </div>
                    ) : null}
                    {v.chg ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.backT} style={st.button}>
                          Back to the starting terms
                        </button>
                      </div>
                    ) : null}
                    {v.unY ? <p style={st.small}>{v.unT}</p> : null}
                    <div style={st.row}>
                      <button type="button" onClick={v.keep} id="keep1568" style={st.buttonPrimary}>
                        Keep this comparison on this page
                      </button>
                      <p style={st.tinyMutedText}>
                        Only A. Okafor, treasurer, can keep one. It stays here until a reset and is not stored in GeFi.
                      </p>
                    </div>
                    {v.mg?.keep ? (
                      <>
                        <p
                          id="mkeep1568"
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
                          {v.mgT}
                        </p>
                        {v.mgS ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.mgGo} style={st.button}>
                              {v.mgB}
                            </button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    {v.keptY ? (
                      <>
                        <h4 style={st.h14}>Kept comparisons, newest first</h4>
                        <ul style={st.plainList}>
                          {(v.kept ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.disclosure}>
                              <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                                <span style={st.disclosureText}>
                                  <span style={st.stackMin}>
                                    <span style={st.strong14}>{r?.t}</span>
                                    <span style={st.tinyMutedAny}>{r?.sub}</span>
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
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </section>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <section style={st.panel}>
                      <div style={st.rowBetween}>
                        <h3 style={st.h15}>What is not counted as cash, and why</h3>
                        <span style={st.pill}>Simulated here</span>
                      </div>
                      {v.oldY ? (
                        <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                          {v.oldB}
                        </p>
                      ) : null}
                      <p style={st.text}>{v.ncT}</p>
                      {v.wide ? (
                        <table className={css.table} style={st.table}>
                          <caption style={st.caption}>Known, but not counted, USD</caption>
                          <thead>
                            <tr>
                              <th scope="col" style={st.columnHead("58%")}>
                                Money
                              </th>
                              <th scope="col" style={st.columnHead("21%", "right")}>
                                Amount
                              </th>
                              <th scope="col" style={st.columnHead("21%", "right")}>
                                Counted
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {(v.money ?? []).map((r: Values, i0: number) => (
                              <tr key={i0}>
                                <th scope="row" style={st.cellHead}>
                                  {r?.a}
                                  <br />
                                  <span style={st.lightMuted}>{r?.e}</span>
                                </th>
                                <td className={css.num} style={st.cellRight}>
                                  <span style={{ whiteSpace: "nowrap" }}>{r?.c}</span>
                                </td>
                                <td className={css.num} style={st.cellRight}>
                                  <span style={{ whiteSpace: "nowrap", fontWeight: "600" }}>{r?.d}</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : null}
                      {v.narrow ? (
                        <div style={st.stack8}>
                          <div style={st.strong14}>Known, but not counted, USD</div>
                          <ul style={st.plainList}>
                            {(v.money ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.item}>
                                <div style={st.strong}>
                                  {r?.a}
                                  <br />
                                  <span style={st.lightMuted}>{r?.e}</span>
                                </div>
                                <dl style={st.factList}>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Amount</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.c}</span>
                                    </dd>
                                  </div>
                                  <div style={st.factRow}>
                                    <dt style={st.factLabel}>Counted</dt>
                                    <dd className={css.num} style={st.factValue}>
                                      <span style={{ whiteSpace: "nowrap", fontWeight: "600" }}>{r?.d}</span>
                                    </dd>
                                  </div>
                                </dl>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      <p style={st.small}>{v.ncH}</p>
                      <p style={st.small}>{v.ncM}</p>
                      <p style={st.tinyMutedText}>{v.ncA}</p>
                    </section>
                    <section style={st.panel}>
                      <div style={st.rowBetween}>
                        <h3 style={st.h15}>Do both schedules agree?</h3>
                        <span style={st.pill}>Simulated here</span>
                      </div>
                      {v.oldY ? (
                        <p style={{ margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--wa)", overflowWrap: "anywhere" }}>
                          {v.oldB}
                        </p>
                      ) : null}
                      <p
                        id="mt1568"
                        tabIndex={-1}
                        role="status"
                        style={{
                          margin: "0",
                          fontSize: "16px",
                          lineHeight: "1.5",
                          color: v.mtCol,
                          fontWeight: "600",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {v.mtT}
                      </p>
                      <p style={st.small}>{v.mtP}</p>
                      {v.mtY ? (
                        <>
                          {v.wide ? (
                            <table className={css.table} style={st.table}>
                              <caption style={st.caption}>Compared month by month, USD</caption>
                              <thead>
                                <tr>
                                  <th scope="col" style={st.columnHead("22%")}>
                                    Part
                                  </th>
                                  <th scope="col" style={st.columnHead("27%")}>
                                    13 weeks
                                  </th>
                                  <th scope="col" style={st.columnHead("27%")}>
                                    Plan
                                  </th>
                                  <th scope="col" style={st.columnHead("24%")}>
                                    Difference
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
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.b}</span>
                                      <br />
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.b2}</span>
                                    </td>
                                    <td className={css.num} style={st.cell}>
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.c}</span>
                                      <br />
                                      <span style={{ whiteSpace: "nowrap" }}>{r?.c2}</span>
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
                              <div style={st.strong14}>Compared month by month, USD</div>
                              <ul style={st.plainList}>
                                {(v.parts ?? []).map((r: Values, i0: number) => (
                                  <li key={i0} style={st.item}>
                                    <div style={st.strong}>{r?.a}</div>
                                    <dl style={st.factList}>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>13 weeks</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          <span style={{ whiteSpace: "nowrap" }}>{r?.b}</span>
                                          <br />
                                          <span style={{ whiteSpace: "nowrap" }}>{r?.b2}</span>
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Plan</dt>
                                        <dd className={css.num} style={st.factValue}>
                                          <span style={{ whiteSpace: "nowrap" }}>{r?.c}</span>
                                          <br />
                                          <span style={{ whiteSpace: "nowrap" }}>{r?.c2}</span>
                                        </dd>
                                      </div>
                                      <div style={st.factRow}>
                                        <dt style={st.factLabel}>Difference</dt>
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
                      {v.mtR ? <p style={st.smallMuted}>{v.mtR}</p> : null}
                      <h4 style={st.h14}>Try a plan that does not match</h4>
                      <div role="group" aria-label="Plan used in this check" style={st.wrap8}>
                        {(v.mks ?? []).map((o: Values, i0: number) => (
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
                      <p style={st.tinyMutedText}>In and out must each match to the cent. This check changes nothing above.</p>
                    </section>
                  </div>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Which runs is this based on?</h3>
                      <span style={st.pill}>Demo data, read only</span>
                    </div>
                    {v.cY ? (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
                          gap: "16px",
                          alignItems: "start",
                        }}
                      >
                        <div style={st.stack12min}>
                          <h4 style={st.h14}>Fixed for this calculation</h4>
                          <dl style={st.factList}>
                            {(v.pins ?? []).map((d: Values, i0: number) => (
                              <div key={i0} style={st.factRow}>
                                <dt style={st.factLabel}>{d?.k}</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {d?.v}
                                </dd>
                              </div>
                            ))}
                          </dl>
                          <h4 style={st.h14}>Models that cannot be used here yet</h4>
                          <ul
                            style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}
                          >
                            {(v.mods ?? []).map((x: Values, i0: number) => (
                              <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                                <strong>{x?.t}</strong> {x?.w}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div style={st.stack12min}>
                          <h4 style={st.h14}>The two linked runs, read only</h4>
                          <ul style={st.plainList}>
                            {(v.runs ?? []).map((r: Values, i0: number) => (
                              <li key={i0} style={st.disclosure}>
                                <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                                  <span style={st.disclosureText}>
                                    <span style={st.stackMin}>
                                      <span style={st.strong14}>{r?.t}</span>
                                      <span style={st.tinyMutedAny}>{r?.sub}</span>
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
                                    <p style={st.tinyMutedText}>{r?.n}</p>
                                  </div>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                          <p id="pk1568" tabIndex={-1} role="status" style={st.textStrong}>
                            {v.pkH}
                          </p>
                          {v.pdY ? (
                            <>
                              <p style={st.tinyMutedText}>13-week schedule</p>
                              <div role="group" aria-label="13-week schedule" style={st.wrap8}>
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
                              <p style={st.tinyMutedText}>24-month plan</p>
                            </>
                          ) : null}
                          <div role="group" aria-label="24-month plan" style={st.wrap8}>
                            {(v.pps ?? []).map((o: Values, i0: number) => (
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
                            id="pr1568"
                            tabIndex={-1}
                            role="status"
                            style={{
                              margin: "0",
                              fontSize: "14px",
                              lineHeight: "1.5",
                              color: v.prCol,
                              fontWeight: "400",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {v.prT}
                          </p>
                          {v.prD ? <p style={st.small}>{v.prD}</p> : null}
                          {v.prB ? (
                            <div style={st.row}>
                              <button type="button" onClick={v.prGo} id="prep1568" style={st.buttonPrimary}>
                                {v.prBT}
                              </button>
                            </div>
                          ) : null}
                          {v.mg?.run ? (
                            <>
                              <p
                                id="mrun1568"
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
                                {v.mgT}
                              </p>
                              {v.mgS ? (
                                <div style={st.row}>
                                  <button type="button" onClick={v.mgGo} style={st.button}>
                                    {v.mgB}
                                  </button>
                                </div>
                              ) : null}
                            </>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                    {v.noC ? (
                      <div style={st.stack12min}>
                        <p id="pk1568" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.pkH}
                        </p>
                        {v.pdY ? (
                          <>
                            <p style={st.tinyMutedText}>13-week schedule</p>
                            <div role="group" aria-label="13-week schedule" style={st.wrap8}>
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
                            <p style={st.tinyMutedText}>24-month plan</p>
                          </>
                        ) : null}
                        <div role="group" aria-label="24-month plan" style={st.wrap8}>
                          {(v.pps ?? []).map((o: Values, i0: number) => (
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
                          id="pr1568"
                          tabIndex={-1}
                          role="status"
                          style={{
                            margin: "0",
                            fontSize: "14px",
                            lineHeight: "1.5",
                            color: v.prCol,
                            fontWeight: "400",
                            overflowWrap: "anywhere",
                          }}
                        >
                          {v.prT}
                        </p>
                        {v.prD ? <p style={st.small}>{v.prD}</p> : null}
                        {v.prB ? (
                          <div style={st.row}>
                            <button type="button" onClick={v.prGo} id="prep1568" style={st.buttonPrimary}>
                              {v.prBT}
                            </button>
                          </div>
                        ) : null}
                        {v.mg?.run ? (
                          <>
                            <p
                              id="mrun1568"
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
                              {v.mgT}
                            </p>
                            {v.mgS ? (
                              <div style={st.row}>
                                <button type="button" onClick={v.mgGo} style={st.button}>
                                  {v.mgB}
                                </button>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                        <h4 style={st.h14}>Models that cannot be used here yet</h4>
                        <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "4px" }}>
                          {(v.mods ?? []).map((x: Values, i0: number) => (
                            <li key={i0} style={{ fontSize: "13px", lineHeight: "1.5", overflowWrap: "anywhere" }}>
                              <strong>{x?.t}</strong> {x?.w}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </section>
                </>
              ) : null}
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Not available in GeFi</h3>
                  <span style={st.pill}>Unavailable</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 205px), 1fr))",
                    gap: "14px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="ha1568" style={st.buttonHeld}>
                        ⊘ Draw credit or issue equity
                      </button>
                    </div>
                    <p id="ha1568" style={st.tinyMuted}>
                      Loans and equity are not offered. GeFi does not arrange financing.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="hb1568" style={st.buttonHeld}>
                        ⊘ Contact a funder or lender
                      </button>
                    </div>
                    <p id="hb1568" style={st.tinyMuted}>
                      Nobody is contacted from this page, investors included.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="hc1568" style={st.buttonHeld}>
                        ⊘ Move or pay money
                      </button>
                    </div>
                    <p id="hc1568" style={st.tinyMuted}>
                      This page only calculates.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="hd2568" style={st.buttonHeld}>
                        ⊘ Send or share this
                      </button>
                    </div>
                    <p id="hd2568" style={st.tinyMuted}>
                      Sharing and stored calculations are proposed. Nothing leaves this page.
                    </p>
                  </div>
                </div>
              </section>
            </>
          ) : null}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))",
              gap: "16px",
              alignItems: "start",
            }}
          >
            {v.ok ? (
              <div style={st.stack16min}>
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
                          <strong>Amount needed, first day below the reserve, lowest and closing balance</strong>
                          <br />
                          base.minimumTimelyContributionMinor, base.firstReserveBreach, base.minimum, base.closingMinor
                          <br />
                          <span style={st.muted}>
                            Calculated on this page with the same rules as project_funding_gap.py on main (eb048075c, checked on 24 Dec
                            2026). That code has no screen, no storage and no link to real runs.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Amounts of payroll, receipts, opening and reserve</strong>
                          <br />
                          sources, events
                          <br />
                          <span style={st.muted}>Demo data. Amounts from the test example on main. Dates chosen for this demo.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Month by month comparison and fingerprint</strong>
                          <br />
                          monthlyOverlap, calculationSha256
                          <br />
                          <span style={st.muted}>
                            Same comparison rule as main. The fingerprint here is a short demo label, not the digest of that code.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>One test receipt, before or after payroll</strong>
                          <br />
                          counterfactuals
                          <br />
                          <span style={st.muted}>
                            Main calculates each hypothetical receipt alone. Banking days, the date controls and the range for an unknown
                            order in this calculation are proposed.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Smallest credit draw, interest, repayment</strong>
                          <br />
                          None on main
                          <br />
                          <span style={st.muted}>
                            Proposed. The size and interest rule follows #1980 at bbeca1406, checked on 24 Dec 2026. That was
                            merged into the branch of open pull request #1865, not into main. The percentage fee and the
                            comparison exist only here.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>New shares and share given up</strong>
                          <br />
                          None yet for a funding gap
                          <br />
                          <span style={st.muted}>
                            Whole shares only, as in cap_table.py on main. The link to a funding gap is proposed.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Kept comparison, out-of-date rule, list of models, access</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed. Nothing is stored. The address /funding/gap does not exist.</span>
                        </li>
                      </ul>
                    </>
                  ) : null}
                </div>
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? (
                    <p style={st.smallMuted}>
                      Nothing yet. Comparisons kept, calculations prepared and new runs are listed here. Tests are not.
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
              </div>
            ) : null}
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1568" style={st.input}>
                  <option value="AO">A. Okafor, treasurer and owner</option>
                  <option value="RL">R. Lindqvist, analyst</option>
                  <option value="MH">M. Haddad, reviewer</option>
                  <option value="JP">J. Park, read-only</option>
                </select>
              </label>
              {v.ok ? (
                <>
                  <p style={st.tinyMutedText}>{v.whoT}</p>
                  {v.nwY ? (
                    <div style={st.row}>
                      <button type="button" onClick={v.nwGo} style={st.button}>
                        {v.nwT}
                      </button>
                    </div>
                  ) : null}
                  {v.mg?.demo ? (
                    <>
                      <p
                        id="mdemo1568"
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
                        {v.mgT}
                      </p>
                      {v.mgS ? (
                        <div style={st.row}>
                          <button type="button" onClick={v.mgGo} style={st.button}>
                            {v.mgB}
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </>
              ) : null}
            </section>
          </div>
        </div>
      ) : null}
      {v.gone ? (
        <section style={st.panel}>
          <div style={st.rowBetween}>
            <h3 style={st.h15}>Nothing to show</h3>
          </div>
          <p style={st.text}>
            J. Park, read-only, cannot open this page. No amount, date or run is shown, not even whether there is one. Ask A. Okafor, who
            owns the project. This access rule is proposed.
          </p>
        </section>
      ) : null}
      {v.tbA?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>{v.tb?.next?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.next?.p}</p>
          <div>
            <button type="button" onClick={v.tb?.next?.go} style={st.buttonPrimaryBase}>
              {v.tb?.next?.b}
            </button>
          </div>
        </div>
      ) : null}
      {v.tbA?.empty ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ○
            </span>
            <h3 style={st.h18}>{v.tb?.emp?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.emp?.p}</p>
          <div>
            <button type="button" onClick={v.tb?.emp?.go} style={st.buttonPrimaryBase}>
              {v.tb?.emp?.b}
            </button>
          </div>
        </div>
      ) : null}
      {v.tbA?.loading ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              …
            </span>
            <h3 style={st.h18}>Comparing the two schedules</h3>
          </div>
          <p style={st.lead}>The 13 weeks are being matched with the monthly plan. No figure is shown until every part agrees.</p>
          <div aria-hidden="true" style={st.skeleton92} />
          <div aria-hidden="true" style={st.skeleton76} />
          <div aria-hidden="true" style={st.skeleton84} />
          <div aria-hidden="true" style={st.skeleton60} />
        </div>
      ) : null}
      {v.tbA?.denied ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>{v.tb?.den?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.den?.p}</p>
          <div>
            <button type="button" onClick={v.tb?.den?.go} style={st.buttonPrimaryBase}>
              {v.tb?.den?.b}
            </button>
          </div>
        </div>
      ) : null}
      {v.tbA?.stale ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              △
            </span>
            <h3 style={st.h18}>{v.tb?.stale?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.stale?.p}</p>
          <div>
            <button type="button" onClick={v.tb?.stale?.go} style={st.buttonPrimaryBase}>
              {v.tb?.stale?.b}
            </button>
          </div>
        </div>
      ) : null}
      {v.tbA?.recovery ? (
        <div role="alert" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ↺
            </span>
            <h3 style={st.h18}>{v.tb?.rec?.h}</h3>
          </div>
          <p style={st.lead}>{v.tb?.rec?.p}</p>
          <div>
            <button type="button" onClick={v.tb?.rec?.go} style={st.buttonPrimaryBase}>
              {v.tb?.rec?.b}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1568() {
  return <IssueScreen issue={1568} screen={Screen} context={Context} view={View} />;
}
