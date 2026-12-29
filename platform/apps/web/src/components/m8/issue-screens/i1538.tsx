"use client";
// #1538 Point-in-time input picker and dated study
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1538.mjs";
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
          {v.ok ? (
            <div style={st.kpiGrid}>
              <Kpi label="Decision cutoff of STY-0440" value={v.k1} note={v.k1s} />
              <Kpi label="Input rows STY-0440 used" value={v.k2} note={v.k2s} />
              <Kpi label="First in the original study" value={v.k3} note={v.k3s} />
              <Kpi label="First with the restated outcome" value={v.k4} note={v.k4s} />
            </div>
          ) : null}
          {v.jp ? (
            <div style={st.kpiGrid}>
              <Kpi label="Decision cutoff" value={v.k1} note={v.j1s} />
              <Kpi label="First in STY-0440" value={v.k3} note={v.k3s} />
              <Kpi label="Forecasts scored" value={v.j3} note={v.j3s} />
            </div>
          ) : null}
        </>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.jp ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which method came first in STY-0440?</h3>
                  <span style={st.pill}>Demo record, read-only</span>
                </div>
                <p id="dn1538" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.jT}
                </p>
                <p style={st.text}>{v.jP}</p>
                <dl style={st.factList}>
                  {(v.jD ?? []).map((d: Values, i0: number) => (
                    <div key={i0} style={st.factRow}>
                      <dt style={st.factLabel}>{d?.k}</dt>
                      <dd className={css.num} style={st.factValue}>
                        {d?.v}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p style={st.smallMuted}>{v.few}</p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Source rows</h3>
                  <span style={st.pill}>Access rule: proposed</span>
                </div>
                <p style={st.text}>
                  You can read the saved study, but not open source rows or start a study. Ask A. Okafor for access. To continue in this
                  demo, choose another person under Demo conditions.
                </p>
              </section>
            </>
          ) : null}
          {v.emp ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Can this source be used in a dated study?</h3>
                <span style={st.pill}>Empty example</span>
              </div>
              <p id="em1538" tabIndex={-1} role="status" style={st.answerLarge}>
                No. It does not say when each value was published or received.
              </p>
              <p style={st.text}>
                Without both times nobody can tell what was known at a cutoff, so no value is used and no score is shown. The source has to
                deliver both times, with a time zone. A date made up later does not help.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.emGo} style={st.buttonPrimary}>
                  Open the study that uses DS-085
                </button>
              </div>
            </section>
          ) : null}
          {v.ok ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Which data could we have known at the cutoff, and does a later correction change the winner?</h3>
                  <span style={st.pill}>Demo record</span>
                </div>
                <p id="hd1538" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.hT}
                </p>
                <p style={st.text}>{v.hP}</p>
                {v.ltT ? (
                  <p
                    id="lt1538"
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
                ) : null}
                {v.wide ? (
                  <>
                    <div
                      role="img"
                      aria-label={v.gA}
                      style={{
                        position: "relative",
                        height: "296px",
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
                            left: "-12px",
                            top: "92px",
                            height: "172px",
                            width: `calc(${v.gW} + 12px)`,
                            background: "var(--s3)",
                          }}
                        />
                        {(v.gL ?? []).map((x: Values, i0: number) => (
                          <div
                            key={i0}
                            style={{ position: "absolute", left: x?.l, top: x?.y, bottom: "32px", width: "0", borderLeft: x?.b }}
                          />
                        ))}
                        <span
                          style={{ position: "absolute", left: "0", top: "98px", fontSize: "12px", fontWeight: "600", lineHeight: "16px" }}
                        >
                          Inputs, by the time we received them
                        </span>
                        <span
                          style={{ position: "absolute", left: "0", top: "190px", fontSize: "12px", fontWeight: "600", lineHeight: "16px" }}
                        >
                          Outcomes, week of 18 Nov
                        </span>
                        {(v.gD ?? []).map((x: Values, i0: number) => (
                          <span
                            key={i0}
                            style={{
                              boxSizing: "border-box",
                              position: "absolute",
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
                              textAlign: x?.al,
                              color: x?.c,
                              background: x?.bg,
                            }}
                          >
                            <strong style={{ display: "block" }}>{x?.a}</strong>
                            {x?.b}
                          </span>
                        ))}
                        {(v.gX ?? []).map((x: Values, i0: number) => (
                          <span
                            key={i0}
                            className={css.num}
                            style={{
                              position: "absolute",
                              left: x?.l,
                              top: "272px",
                              transform: "translateX(-50%)",
                              fontSize: "12px",
                              lineHeight: "16px",
                              color: "var(--mu)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {x?.t}
                          </span>
                        ))}
                      </div>
                      <span
                        aria-hidden="true"
                        style={{ position: "absolute", left: "0", right: "0", top: "184px", height: "1px", background: "var(--ln)" }}
                      />
                      <span
                        aria-hidden="true"
                        style={{
                          position: "absolute",
                          left: "0",
                          right: "0",
                          top: "264px",
                          height: "1px",
                          background: "var(--control-border)",
                        }}
                      />
                    </div>
                    <div
                      style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "8px 16px" }}
                    >
                      <ul style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexWrap: "wrap", gap: "6px 24px" }}>
                        <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
                          <span
                            aria-hidden="true"
                            style={{
                              boxSizing: "border-box",
                              flex: "none",
                              width: "11px",
                              height: "11px",
                              borderRadius: "99px",
                              background: "var(--prit)",
                              border: "2px solid var(--prit)",
                            }}
                          />
                          Input used
                        </li>
                        <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
                          <span
                            aria-hidden="true"
                            style={{
                              boxSizing: "border-box",
                              flex: "none",
                              width: "11px",
                              height: "11px",
                              borderRadius: "99px",
                              background: "transparent",
                              border: "2px solid var(--mu)",
                            }}
                          />
                          Input left out
                        </li>
                        <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
                          <span
                            aria-hidden="true"
                            style={{
                              boxSizing: "border-box",
                              flex: "none",
                              width: "11px",
                              height: "11px",
                              borderRadius: "2px",
                              background: "var(--wa)",
                              border: "2px solid var(--wa)",
                            }}
                          />
                          Outcome scored
                        </li>
                        <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
                          <span
                            aria-hidden="true"
                            style={{
                              boxSizing: "border-box",
                              flex: "none",
                              width: "11px",
                              height: "11px",
                              borderRadius: "2px",
                              background: "transparent",
                              border: "2px solid var(--wa)",
                            }}
                          />
                          Outcome not scored
                        </li>
                        <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
                          <span
                            aria-hidden="true"
                            style={{
                              flex: "none",
                              width: "18px",
                              height: "11px",
                              background: "var(--s3)",
                              border: "1px solid var(--control-border)",
                              boxSizing: "border-box",
                            }}
                          />
                          Known at the cutoff
                        </li>
                        {v.pvD ? (
                          <li style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
                            <span
                              aria-hidden="true"
                              style={{ flex: "none", width: "0", height: "14px", borderLeft: "3px dotted var(--tx)" }}
                            />
                            Dotted line: a time you are trying
                          </li>
                        ) : null}
                      </ul>
                      <button type="button" aria-pressed={v.evP} onClick={v.evF} style={st.choice}>
                        {v.evT}
                      </button>
                    </div>
                    {v.evO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>The same dates in words</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("24%")}>
                                  When, UTC
                                </th>
                                <th scope="col" style={st.columnHead("38%")}>
                                  What happened
                                </th>
                                <th scope="col" style={st.columnHead("38%")}>
                                  What it means
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.evs ?? []).map((r: Values, i0: number) => (
                                <tr key={i0}>
                                  <th scope="row" style={st.cellHead}>
                                    {r?.a}
                                  </th>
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
                            <div style={st.strong14}>The same dates in words</div>
                            <ul style={st.plainList}>
                              {(v.evs ?? []).map((r: Values, i0: number) => (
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
                                      <dt style={st.factLabel}>What it means</dt>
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
                  </>
                ) : null}
                {v.narrow ? (
                  <>
                    <h4 style={st.h14}>The dates in order, UTC</h4>
                    <ol style={{ listStyle: "none", margin: "0", padding: "0", display: "flex", flexDirection: "column", gap: "10px" }}>
                      {(v.evs ?? []).map((x: Values, i0: number) => (
                        <li
                          key={i0}
                          style={{
                            borderLeft: `3px solid ${x?.c}`,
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
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Try another decision cutoff: what could be used</h4>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <div>
                        <label style={st.fieldLabel}>
                          Date <span style={st.lightMuted}>{v.cdW}</span>
                          <input
                            type="date"
                            id="cd1538"
                            value={v.cd}
                            onChange={v.setCd}
                            aria-invalid={v.inv?.cdE}
                            aria-describedby="e-cd1538"
                            style={st.input}
                          />
                        </label>
                      </div>
                      <label style={st.fieldLabel}>
                        Time, UTC <span style={st.lightMuted}>24 hours, such as 17:00</span>
                        <input
                          type="text"
                          id="ct1538"
                          value={v.ct}
                          onChange={v.setCt}
                          aria-invalid={v.inv?.ctE}
                          aria-describedby="e-ct1538"
                          style={st.input}
                        />
                      </label>
                    </div>
                    {v.cdE ? (
                      <p role="alert" id="e-cd1538" style={st.fieldError}>
                        {v.cdE}
                      </p>
                    ) : null}
                    {v.ctE ? (
                      <p role="alert" id="e-ct1538" style={st.fieldError}>
                        {v.ctE}
                      </p>
                    ) : null}
                    <div role="group" aria-label="Examples of a decision cutoff" style={st.wrap8}>
                      {(v.cqs ?? []).map((o: Values, i0: number) => (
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
                  <div style={st.boxStrong}>
                    <h4 style={st.h14}>Try another outcome release: what it is scored on</h4>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <div>
                        <label style={st.fieldLabel}>
                          Date <span style={st.lightMuted}>{v.odW}</span>
                          <input
                            type="date"
                            id="od1538"
                            value={v.od}
                            onChange={v.setOd}
                            aria-invalid={v.inv?.odE}
                            aria-describedby="e-od1538"
                            style={st.input}
                          />
                        </label>
                      </div>
                      <label style={st.fieldLabel}>
                        Time, UTC <span style={st.lightMuted}>24 hours, such as 17:00</span>
                        <input
                          type="text"
                          id="ot1538"
                          value={v.ot}
                          onChange={v.setOt}
                          aria-invalid={v.inv?.otE}
                          aria-describedby="e-ot1538"
                          style={st.input}
                        />
                      </label>
                    </div>
                    {v.odE ? (
                      <p role="alert" id="e-od1538" style={st.fieldError}>
                        {v.odE}
                      </p>
                    ) : null}
                    {v.otE ? (
                      <p role="alert" id="e-ot1538" style={st.fieldError}>
                        {v.otE}
                      </p>
                    ) : null}
                    <div role="group" aria-label="Examples of an outcome release" style={st.wrap8}>
                      {(v.oqs ?? []).map((o: Values, i0: number) => (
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
                <p id="pv1538" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.pvT}
                </p>
                {v.pvO ? (
                  <div style={st.row}>
                    <button type="button" onClick={v.pvX} style={st.button}>
                      {v.pvB}
                    </button>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Why was each delivery used or left out?</h3>
                  <span style={st.pill}>Demo record, rule simulated here</span>
                </div>
                <p id="dv1538" tabIndex={-1} role="status" style={st.answer}>
                  {v.dvT}
                </p>
                <p style={st.smallMuted}>{v.dvP}</p>
                <div role="group" aria-label="Deliveries to list" style={st.wrap8}>
                  {(v.fls ?? []).map((o: Values, i0: number) => (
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
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 270px), 1fr))",
                    gap: "6px 10px",
                    alignItems: "start",
                  }}
                >
                  {(v.dls ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{r?.t}</span>
                            <span style={st.tinyMutedAny}>{r?.s}</span>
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
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What did we know about each company?</h3>
                  <span style={st.pill}>Calculated here, demo data</span>
                </div>
                <p id="gr1538" tabIndex={-1} role="status" style={st.answer}>
                  {v.grT}
                </p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.grC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("13%")}>
                          Company
                        </th>
                        <th scope="col" style={st.columnHead("15%")}>
                          21 Oct
                        </th>
                        <th scope="col" style={st.columnHead("15%")}>
                          28 Oct
                        </th>
                        <th scope="col" style={st.columnHead("15%")}>
                          4 Nov
                        </th>
                        <th scope="col" style={st.columnHead("15%")}>
                          11 Nov
                        </th>
                        <th scope="col" style={st.columnHead("27%")}>
                          On the list?
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.grid ?? []).map((r: Values, i0: number) => (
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
                            {r?.f}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>{v.grC}</div>
                    <ul style={st.plainList}>
                      {(v.grid ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>21 Oct</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>28 Oct</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>4 Nov</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>11 Nov</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>On the list?</dt>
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
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 16px" }}>
                  <div style={{ flex: "1 1 280px", minWidth: "0" }}>
                    <p style={st.smallMuted}>{v.lsS}</p>
                  </div>
                  <button type="button" aria-pressed={v.mbP} onClick={v.mbF} style={st.choice}>
                    {v.mbT}
                  </button>
                </div>
                {v.mbO ? (
                  <div style={st.columns}>
                    <p style={st.small}>{v.lsF}</p>
                    <p style={st.small}>{v.lsD}</p>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What does each study say?</h3>
                  <span style={st.pill}>Revised study: proposed, simulated here</span>
                </div>
                <p id="st1538" tabIndex={-1} role="status" style={st.answer}>
                  {v.stT}
                </p>
                <div style={st.columns}>
                  <div style={st.boxStrong}>
                    <div style={st.row}>
                      <h4 style={st.h14}>STY-0440, original</h4>
                      <span style={st.pill}>Demo record</span>
                    </div>
                    <dl style={st.factList}>
                      {(v.s0 ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {v.cbO ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.chGo} style={st.button}>
                          Check STY-0440 again today
                        </button>
                      </div>
                    ) : null}
                    {v.mC ? (
                      <p id="mc1538" tabIndex={-1} role="status" style={st.callout}>
                        {v.mC}
                      </p>
                    ) : null}
                  </div>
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
                    <div style={st.row}>
                      <h4 style={st.h14}>STY-0441, revised study</h4>
                      <span style={st.pill}>{v.s1G}</span>
                    </div>
                    <p id="rs1538" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.s1T}
                    </p>
                    <dl style={st.factList}>
                      {(v.s1 ?? []).map((d: Values, i0: number) => (
                        <div key={i0} style={st.factRow}>
                          <dt style={st.factLabel}>{d?.k}</dt>
                          <dd className={css.num} style={st.factValue}>
                            {d?.v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {v.snA ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.edF} style={st.buttonPrimary}>
                          {v.edT}
                        </button>
                      </div>
                    ) : null}
                    {v.snC ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.edF} style={st.button}>
                          {v.edT}
                        </button>
                      </div>
                    ) : null}
                    {v.snX ? (
                      <div style={st.row}>
                        <button type="button" onClick={v.edX} style={st.button}>
                          Close the form
                        </button>
                      </div>
                    ) : null}
                    {v.snO ? (
                      <>
                        {v.aL?.no ? (
                          <>
                            <p style={st.small}>{v.aL?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.aL?.sw} style={st.button}>
                                {v.aL?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.aL?.yes ? (
                          <>
                            <p style={st.smallMuted}>
                              The decision cutoff stays 13 Nov 2026, 17:00 UTC. Only the outcome release may change.
                            </p>
                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
                                gap: "12px",
                                alignItems: "end",
                              }}
                            >
                              <div>
                                <label style={st.fieldLabel}>
                                  Outcome release, date <span style={st.lightMuted}>{v.rdW}</span>
                                  <input
                                    type="date"
                                    id="rd1538"
                                    value={v.rd}
                                    onChange={v.setRd}
                                    aria-invalid={v.inv?.err?.rd}
                                    aria-describedby="e-rd1538"
                                    style={st.input}
                                  />
                                </label>
                              </div>
                              <label style={st.fieldLabel}>
                                Time, UTC <span style={st.lightMuted}>24 hours, such as 17:00</span>
                                <input
                                  type="text"
                                  id="rt1538"
                                  value={v.rt}
                                  onChange={v.setRt}
                                  aria-invalid={v.inv?.err?.rt}
                                  aria-describedby="e-rt1538"
                                  style={st.input}
                                />
                              </label>
                            </div>
                            {v.err?.rd ? (
                              <p role="alert" id="e-rd1538" style={st.fieldError}>
                                {v.err?.rd}
                              </p>
                            ) : null}
                            {v.err?.rt ? (
                              <p role="alert" id="e-rt1538" style={st.fieldError}>
                                {v.err?.rt}
                              </p>
                            ) : null}
                            <label style={st.fieldStack}>
                              Why a revised study is needed
                              <textarea
                                id="rr1538"
                                rows={2}
                                maxLength={2000}
                                value={v.rr}
                                onChange={v.setRr}
                                aria-invalid={v.inv?.err?.rr}
                                aria-describedby="e-rr1538"
                                style={st.textarea}
                              />
                            </label>
                            {v.err?.rr ? (
                              <p role="alert" id="e-rr1538" style={st.fieldError}>
                                {v.err?.rr}
                              </p>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.snGo} style={st.buttonPrimary}>
                                {v.snB}
                              </button>
                            </div>
                          </>
                        ) : null}
                      </>
                    ) : null}
                    {v.dcO ? (
                      <>
                        {v.aH?.no ? (
                          <>
                            <p style={st.small}>{v.aH?.t}</p>
                            <div style={st.row}>
                              <button type="button" onClick={v.aH?.sw} style={st.button}>
                                {v.aH?.b}
                              </button>
                            </div>
                          </>
                        ) : null}
                        {v.aH?.yes ? (
                          <>
                            <label style={st.fieldStack}>
                              Reason for the decision
                              <textarea
                                id="dr1538"
                                rows={2}
                                maxLength={2000}
                                value={v.dr}
                                onChange={v.setDr}
                                aria-invalid={v.inv?.err?.dr}
                                aria-describedby="e-dr1538"
                                style={st.textarea}
                              />
                            </label>
                            {v.err?.dr ? (
                              <p role="alert" id="e-dr1538" style={st.fieldError}>
                                {v.err?.dr}
                              </p>
                            ) : null}
                            <div style={st.row}>
                              <button type="button" onClick={v.dcY} style={st.buttonPrimary}>
                                Accept version {v.vN} (simulated)
                              </button>
                              <button type="button" onClick={v.dcN} style={st.button}>
                                Ask for changes (simulated)
                              </button>
                            </div>
                          </>
                        ) : null}
                      </>
                    ) : null}
                    {v.mS ? (
                      <p id="ms1538" tabIndex={-1} role="status" style={st.callout}>
                        {v.mS}
                      </p>
                    ) : null}
                    {v.vsO ? (
                      <>
                        <h4 style={st.h14}>Every version, kept</h4>
                        <ul style={st.plainListTight}>
                          {(v.vs ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.disclosure}>
                              <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                                <span style={st.disclosureText}>
                                  <span style={st.stackMin}>
                                    <span style={st.strong14}>{r?.t}</span>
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
                  </div>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.cmC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("13%")}>
                          Company
                        </th>
                        <th scope="col" style={st.columnHead("12%")}>
                          Forecast A
                        </th>
                        <th scope="col" style={st.columnHead("12%")}>
                          Forecast B
                        </th>
                        <th scope="col" style={st.columnHead("14%")}>
                          First outcome
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Error A, B, first
                        </th>
                        <th scope="col" style={st.columnHead("17%")}>
                          Restated outcome
                        </th>
                        <th scope="col" style={st.columnHead("16%")}>
                          Error A, B, restated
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
                          <td className={css.num} style={st.cell}>
                            {r?.d}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.e}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.f}
                          </td>
                          <td className={css.num} style={st.cell}>
                            {r?.g}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {v.narrow ? (
                  <div style={st.stack8}>
                    <div style={st.strong14}>{v.cmC}</div>
                    <ul style={st.plainList}>
                      {(v.cmp ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Forecast A</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Forecast B</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>First outcome</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.d}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Error A, B, first</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.e}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Restated outcome</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.f}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Error A, B, restated</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.g}
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <p id="av1538" tabIndex={-1} role="status" style={st.textStrong}>
                  {v.avT}
                </p>
                <p style={st.smallMuted}>
                  Method A takes the latest week known. Method B takes the average of the weeks known. The error is the distance from the
                  outcome, and the score is the average error: lower is better. Dahlia has a forecast but no outcome, and Fern has no
                  forecast.
                </p>
                <p
                  id="tw1538"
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
                  {v.twT}
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Five difficult cases in STY-0440</h3>
                  <span style={st.pill}>Rule exists offline, simulated here</span>
                </div>
                {v.bad ? (
                  <div
                    id="bd1538"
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
                    <strong>The two readers disagree on one row. No study was saved.</strong>
                    <span>{v.bdT}</span>
                    <div style={st.row}>
                      <button type="button" onClick={v.bdGo} style={st.buttonPrimary}>
                        Read again with the time zone offset
                      </button>
                    </div>
                  </div>
                ) : null}
                {v.mB ? (
                  <p id="mb1538" tabIndex={-1} role="status" style={st.callout}>
                    {v.mB}
                  </p>
                ) : null}
                <ul
                  style={{
                    listStyle: "none",
                    margin: "0",
                    padding: "0",
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))",
                    gap: "6px 12px",
                    alignItems: "start",
                  }}
                >
                  {(v.cas ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.disclosure}>
                      <button type="button" id={r?.id} aria-expanded={r?.exp} onClick={r?.tog} style={st.disclosureButton}>
                        <span style={st.disclosureText}>
                          <span style={st.stackMin}>
                            <span style={st.strong14}>{r?.a}</span>
                            <span style={st.tinyMutedAny}>{r?.s}</span>
                          </span>
                          <span style={{ fontSize: "13px", fontWeight: "600", color: r?.col }} />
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
                          <p style={st.small}>{r?.b}</p>
                          <p style={st.small}>{r?.c}</p>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div style={st.columns}>
                  <div style={st.stack8min}>
                    <label style={st.fieldLabel}>
                      Test one faulty delivery
                      <select value={v.fk} onChange={v.setFk} id="fk1538" style={st.input}>
                        <option value="no">No test</option>
                        <option value="offset">Time zone offset wrong for the day</option>
                        <option value="nozone">Time without an offset</option>
                        <option value="conflict">One correction, two different values</option>
                        <option value="order">Correction dated before its original</option>
                        <option value="early">Received before it was published</option>
                        <option value="notarget">Withdrawal that names no value</option>
                        <option value="tie">Two values with the same time</option>
                      </select>
                    </label>
                    <p
                      id="fk11538"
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
                      {v.fkT}
                    </p>
                  </div>
                  <div style={st.stack8min}>
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.lmP} onClick={v.lmF} style={st.choice}>
                        {v.lmT}
                      </button>
                    </div>
                    {v.lmO ? (
                      <ul style={st.bulletList}>
                        <li>
                          Running an old cutoff again gives the same rows and scores, but the list of deliveries left out grows. So
                          “unchanged” is shown with the rows used, not with that list.
                        </li>
                        <li>
                          The dated rule does not check permission for the source (#1537). This page checks it before a study starts:
                          without recorded permitted uses, the start is blocked. The rule also does not check rows with different units, or
                          an event dated after the cutoff.
                        </li>
                        <li>
                          The calendar is trusted as given. The rule marks a closed day as closed even when it lies after the cutoff. This
                          page then says “Not yet”.
                        </li>
                        <li>A correction is accepted even if the value it corrects never arrived.</li>
                      </ul>
                    ) : null}
                  </div>
                </div>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>What this result may not be used for</h3>
                  <span style={st.pill}>Unavailable</span>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                    gap: "16px",
                    alignItems: "start",
                  }}
                >
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h11538" style={st.buttonHeld}>
                        ⊘ Allocate or trade on the ranking
                      </button>
                    </div>
                    <p id="h11538" style={st.tinyMuted}>
                      Unavailable. GeFi does not allocate or trade on a ranking.{" "}
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h21538" style={st.buttonHeld}>
                        ⊘ Connect a real market or grant feed
                      </button>
                    </div>
                    <p id="h21538" style={st.tinyMuted}>
                      Unavailable. Only invented deliveries are used here. No dated feed has been chosen yet.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h31538" style={st.buttonHeld}>
                        ⊘ Replace STY-0440
                      </button>
                    </div>
                    <p id="h31538" style={st.tinyMuted}>
                      Unavailable for everyone. The original keeps its id, rows, scores and order.
                    </p>
                  </div>
                </div>
                <p style={st.tinyMutedText}>
                  The selection rule exists as offline code in TypeScript and Python. No page, API or run uses it. Everything else here is
                  proposed.
                </p>
              </section>
            </>
          ) : null}
          <div style={st.columns}>
            <section aria-label="Demo conditions" style={st.dashedPanel}>
              <h4 style={st.h14}>Demo conditions</h4>
              <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
              <label style={st.fieldLabel}>
                Viewing as
                <select value={v.who} onChange={v.setWho} id="who1538" style={st.input}>
                  <option value="L">R. Lindqvist, analyst, prepares</option>
                  <option value="H">M. Haddad, reviewer</option>
                  <option value="O">A. Okafor, treasurer and owner</option>
                  <option value="P">J. Park, read-only</option>
                </select>
              </label>
              {v.ok ? (
                <label style={st.fieldLabel}>
                  Permitted uses of DS-085
                  <select value={v.uo} onChange={v.setUo} id="uo1538" style={st.input}>
                    <option value="yes">Recorded: testing methods (demo assumption)</option>
                    <option value="no">Not recorded: no study may start</option>
                  </select>
                </label>
              ) : null}
              {v.ltB ? (
                <>
                  <div style={st.row}>
                    <button type="button" onClick={v.ltGo} style={st.button}>
                      Let delivery DEL-25 arrive
                    </button>
                  </div>
                  <p style={st.tinyMutedText}>A correction of Aster’s outcome, received today at 10:50 UTC.</p>
                </>
              ) : null}
            </section>
            <div style={st.stack16min}>
              {v.noS ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>What you did in this demo</h3>
                    <button type="button" onClick={v.reset} style={st.button}>
                      Reset demo
                    </button>
                  </div>
                  {v.logNone ? (
                    <p style={st.smallMuted}>Nothing yet. Checks, new deliveries, revised studies and decisions are listed here.</p>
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
                          <strong>Rows used, rows left out, reasons, missing and old values</strong>
                          <br />
                          selected, excluded, missing, stale
                          <br />
                          <span style={st.muted}>
                            The rule is on main as offline code in TypeScript and Python (#1829, checked on 24 Dec 2026), tested on 22
                            selections and 17 refusals. This page runs a copy of it that agreed with the original on 2,551 requests. On 24
                            Dec 2026 both languages chose the same rows in the same order for this data: SHA-256 53797acc81b2 for the inputs
                            as saved.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Delivery with all its dates</strong>
                          <br />
                          eventAt, publishedAt, retrievedAt, correctionOf, period, timeZone, transformationVersion
                          <br />
                          <span style={st.muted}>
                            Invented for this demo. DS-085 “Weekly orders bulletin (demo)”, clean-up version clean-1. Storage of these
                            fields is proposed.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Outcome release</strong>
                          <br />
                          purpose: target
                          <br />
                          <span style={st.muted}>
                            The same rule, run on its own for the outcomes. An evaluation request that must name its outcome
                            release is on main as an offline reference (#1956, evaluation_study.py), revision bce9d2ce1, checked
                            on 24 Dec 2026. No project route runs it.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Method A, Method B, average error, picker limits, revised study and its decision</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>Proposed on this page only.</span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Fingerprint</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            A short label worked out on this page. It changes when the content changes. It is not a security seal.
                          </span>
                        </li>
                        <li style={st.logEntry}>
                          <strong>Who may use the source</strong>
                          <br />
                          None yet
                          <br />
                          <span style={st.muted}>
                            The terms of DS-085 are not written on any board. This demo assumes that a permitted use is recorded, because a
                            study may not start without one. One permission decision for all sources is proposed in open pull request #1850,
                            revision e09a95e84, checked on 24 Dec 2026.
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
            <h3 style={st.h18}>This source has no publication and receipt times</h3>
          </div>
          <p style={st.lead}>
            Without both times nobody can tell what was known at a cutoff. So no value is used, and no score is shown. This is an example
            from the start of the demo. The button loads it and clears what you did here.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page for such a source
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
            <h3 style={st.h18}>Reading {v.nRow} deliveries</h3>
          </div>
          <p style={st.lead}>
            This is an example of the short wait. Publication and receipt times are compared with the cutoff, each in its own time zone. No
            score is shown until every delivery is read. One faulty delivery stops the whole selection.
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
            <h3 style={st.h18}>Source rows are not open to you</h3>
          </div>
          <p style={st.lead}>You can read the saved study, but not open source rows or start a study. Ask A. Okafor for access.{v.dnX}</p>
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
            <h3 style={st.h18}>A new delivery arrived after STY-0440 was saved</h3>
          </div>
          <p style={st.lead}>
            DEL-25 arrived on 15 Dec 2026, 10:50 UTC. It corrects one outcome again. It does not change STY-0440. A revised study uses it
            only with an outcome release from 10:50 that day. The button opens a preview with such a release. This is an example from the
            start of the demo. The button loads it and clears what you did here.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the preview with DEL-25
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
            <h3 style={st.h18}>Two readers disagree on one row</h3>
          </div>
          <p style={st.lead}>
            Two deliveries are both marked 02:30 on 25 Oct 2026, the night the Paris clocks went back. One reader ignored the time zone
            offset and chose the wrong one. No study was saved. STY-0440 is not affected. This is an example from the start of the demo. The
            button loads it and clears what you did here.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              Settle the difference
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1538() {
  return <IssueScreen issue={1538} screen={Screen} context={Context} view={View} />;
}
