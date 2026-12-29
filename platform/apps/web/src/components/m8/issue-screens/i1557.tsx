"use client";
// #1557 Auditor activity export and sequence verification
// Built from the finished board on the "GeFi — Claude Design issues" canvas. The records are fictional and every action
// stays in this page: nothing here sends, stores, publishes, trades, funds, grants access or releases.
import { Screen } from "@/lib/m8/issue-screens/i1557.mjs";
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
        <div style={st.tinyNote}>/admin/activity</div>
        <h2 style={st.title}>Audit export of organization activity</h2>
        <p style={st.intro}>
          An auditor reads a fixed copy of the activity they may see and checks that it is unchanged. In this demo, today is 15 Dec 2026,
          11:00 UTC. All data is fictional.
        </p>
      </div>
      {v.is?.primary ? (
        <div style={st.kpiGrid}>
          <Kpi label={v.k1l} value={v.k1} note={v.k1s} />
          <Kpi label={v.k2l} value={v.k2} note={v.k2s} />
          <Kpi label={v.k3l} value={v.k3} note={v.k3s} />
          <Kpi label={v.k4l} value={v.k4} note={v.k4s} />
        </div>
      ) : null}
      {v.is?.primary ? (
        <div ref={v.rootRef} style={st.screenBody}>
          {v.isA ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is this export complete and unchanged, and what does it leave out?</h3>
                  <span style={st.pill}>Proposed. Simulated here</span>
                </div>
                {v.many ? (
                  <div style={st.stack6min}>
                    <p style={st.smallMuted}>Choose an export</p>
                    <div role="group" aria-label="Export" style={st.wrap8}>
                      {(v.exl ?? []).map((o: Values, i0: number) => (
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
                ) : null}
                <p id="ans1557" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.aT}
                </p>
                <p style={st.text}>{v.aP}</p>
                {v.open_ ? (
                  <>
                    <h4 style={st.h14}>What it does not contain</h4>
                    <ul
                      style={{
                        margin: "0",
                        paddingLeft: "18px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                        fontSize: "14px",
                        lineHeight: "1.5",
                      }}
                    >
                      {(v.nc ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.anywhere}>
                          {r?.t}
                        </li>
                      ))}
                    </ul>
                    <p style={st.smallMuted}>{v.ncP}</p>
                  </>
                ) : null}
                {v.shut ? (
                  <>
                    <div style={st.row}>
                      <button type="button" onClick={v.askA} style={st.buttonPrimary}>
                        Ask for the page
                      </button>
                      {v.shutN ? (
                        <button type="button" onClick={v.askN} style={st.button}>
                          Ask for a new export
                        </button>
                      ) : null}
                    </div>
                    <p style={st.smallMuted}>Each request is recorded, also when it is refused.</p>
                  </>
                ) : null}
                {v.am ? (
                  <p id="am1557" tabIndex={-1} role="status" style={st.callout}>
                    {v.am}
                  </p>
                ) : null}
                <p style={st.text}>{v.nx}</p>
              </section>
              {v.open_ ? (
                <>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Read {v.xi} page by page</h3>
                      <span style={st.pill}>Proposed. Simulated here</span>
                    </div>
                    {v.hasR ? (
                      <>
                        <p style={st.text}>{v.pgP}</p>
                        <div role="group" aria-label="Page" style={st.wrap8}>
                          {(v.pgl ?? []).map((o: Values, i0: number) => (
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
                        <p id="rd1557" tabIndex={-1} role="status" style={st.textStrong}>
                          {v.rdT}
                        </p>
                        {v.pgO ? (
                          <>
                            {v.rxN ? (
                              <>
                                {v.wide ? (
                                  <table className={css.table} style={st.table}>
                                    <caption style={st.caption}>{v.rwC}</caption>
                                    <thead>
                                      <tr>
                                        <th scope="col" style={st.columnHead("10%")}>
                                          Row
                                        </th>
                                        <th scope="col" style={st.columnHead("20%")}>
                                          Time (UTC)
                                        </th>
                                        <th scope="col" style={st.columnHead("17%")}>
                                          Role
                                        </th>
                                        <th scope="col" style={st.columnHead("24%")}>
                                          Action
                                        </th>
                                        <th scope="col" style={st.columnHead("13%")}>
                                          Result
                                        </th>
                                        <th scope="col" style={st.columnHead("16%")}>
                                          Record code
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {(v.rows ?? []).map((r: Values, i0: number) => (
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
                                    <div style={st.strong14}>{v.rwC}</div>
                                    <ul style={st.plainList}>
                                      {(v.rows ?? []).map((r: Values, i0: number) => (
                                        <li key={i0} style={st.item}>
                                          <div style={st.strong}>{r?.a}</div>
                                          <dl style={st.factList}>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Time (UTC)</dt>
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
                                              <dt style={st.factLabel}>Action</dt>
                                              <dd className={css.num} style={st.factValue}>
                                                {r?.d}
                                              </dd>
                                            </div>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Result</dt>
                                              <dd className={css.num} style={st.factValue}>
                                                {r?.e}
                                              </dd>
                                            </div>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Record code</dt>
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
                            {v.rxO ? (
                              <div
                                tabIndex={0}
                                role="region"
                                aria-label="All rows on this page"
                                style={{
                                  maxHeight: "460px",
                                  overflow: "auto",
                                  border: "1px solid var(--ln)",
                                  borderRadius: "10px",
                                  padding: "8px",
                                }}
                              >
                                {v.wide ? (
                                  <table className={css.table} style={st.table}>
                                    <caption style={st.caption}>{v.rwC}</caption>
                                    <thead>
                                      <tr>
                                        <th scope="col" style={st.columnHead("10%")}>
                                          Row
                                        </th>
                                        <th scope="col" style={st.columnHead("20%")}>
                                          Time (UTC)
                                        </th>
                                        <th scope="col" style={st.columnHead("17%")}>
                                          Role
                                        </th>
                                        <th scope="col" style={st.columnHead("24%")}>
                                          Action
                                        </th>
                                        <th scope="col" style={st.columnHead("13%")}>
                                          Result
                                        </th>
                                        <th scope="col" style={st.columnHead("16%")}>
                                          Record code
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {(v.rows ?? []).map((r: Values, i0: number) => (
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
                                    <div style={st.strong14}>{v.rwC}</div>
                                    <ul style={st.plainList}>
                                      {(v.rows ?? []).map((r: Values, i0: number) => (
                                        <li key={i0} style={st.item}>
                                          <div style={st.strong}>{r?.a}</div>
                                          <dl style={st.factList}>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Time (UTC)</dt>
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
                                              <dt style={st.factLabel}>Action</dt>
                                              <dd className={css.num} style={st.factValue}>
                                                {r?.d}
                                              </dd>
                                            </div>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Result</dt>
                                              <dd className={css.num} style={st.factValue}>
                                                {r?.e}
                                              </dd>
                                            </div>
                                            <div style={st.factRow}>
                                              <dt style={st.factLabel}>Record code</dt>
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
                              </div>
                            ) : null}
                            {v.rxB ? (
                              <div style={st.row}>
                                <button type="button" aria-pressed={v.rxP} onClick={v.rxF} style={st.choice}>
                                  Show every row on this page: {v.rxT}
                                </button>
                                <p style={st.smallMuted}>{v.rxS}</p>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                        <p style={st.smallMuted}>
                          A record code stands for a record. The same record has the same code in this export and another code in any other
                          export, so you can follow it but not name it.
                        </p>
                      </>
                    ) : null}
                    {v.noR ? (
                      <p style={st.text}>
                        {v.xi} has no rows, because no event matched its filters. That is a valid export. It holds nothing to read.
                      </p>
                    ) : null}
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Has your saved copy changed?</h3>
                      <span style={st.pill}>Proposed. Simulated here</span>
                    </div>
                    <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                      The check compares a copy with the fingerprint you noted when the export was made:{" "}
                      <strong style={{ color: "var(--tx)" }}>{v.mfS}</strong> (demo fingerprint). Keep that note apart from the copy. Choose
                      a change to see what the check finds. Each one is made to a test copy. {v.xi} itself never changes.
                    </p>
                    <div role="group" aria-label="Change made to the test copy" style={st.wrap8}>
                      {(v.tcl ?? []).map((o: Values, i0: number) => (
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
                    {v.tcR ? (
                      <>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))",
                            gap: "12px",
                            alignItems: "end",
                          }}
                        >
                          <label style={st.fieldLabel}>
                            Row to change in the test copy
                            <input
                              type="text"
                              inputMode="numeric"
                              id="tr1557"
                              value={v.tr}
                              onChange={v.setTr}
                              aria-invalid={v.inv?.eTr}
                              aria-describedby="e-tr1557"
                              style={st.input}
                            />
                          </label>
                        </div>
                        {v.eTr ? (
                          <p role="alert" id="e-tr1557" style={st.fieldError}>
                            {v.eTr}
                          </p>
                        ) : null}
                      </>
                    ) : null}
                    <p id="vr1557" tabIndex={-1} role="status" style={st.answer}>
                      {v.vrT}
                    </p>
                    {v.vrO ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>{v.vtC}</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("14%")}>
                                  Place in the copy
                                </th>
                                <th scope="col" style={st.columnHead("12%")}>
                                  Row number
                                </th>
                                <th scope="col" style={st.columnHead("20%")}>
                                  Time (UTC)
                                </th>
                                <th scope="col" style={st.columnHead("24%")}>
                                  Action
                                </th>
                                <th scope="col" style={st.columnHead("12%")}>
                                  Result
                                </th>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Check
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.vt ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>{v.vtC}</div>
                            <ul style={st.plainList}>
                              {(v.vt ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Row number</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.b}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Time (UTC)</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.c}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Action</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Result</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.e}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Check</dt>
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
                    <p style={st.smallMuted}>
                      The check stops at the first problem. It says where a copy differs, not who changed it. If someone replaces both the
                      copy and your noted fingerprint, it cannot tell.
                    </p>
                  </section>
                  <section style={st.panel}>
                    <div style={st.rowBetween}>
                      <h3 style={st.h15}>Export details</h3>
                      <span style={st.pill}>Proposed. Simulated here</span>
                    </div>
                    <p id="det1557" tabIndex={-1} role="status" style={st.textStrong}>
                      {v.dtT}
                    </p>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      <dl style={st.factList}>
                        {(v.det ?? []).map((d: Values, i0: number) => (
                          <div key={i0} style={st.factRow}>
                            <dt style={st.factLabel}>{d?.k}</dt>
                            <dd className={css.num} style={st.factValue}>
                              {d?.v}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div style={st.stack8min}>
                        <h4 style={st.h14}>Not in the file</h4>
                        <ul style={st.bulletList}>
                          <li>Names of people and internal numbers of events</li>
                          <li>The contents of any event</li>
                          <li>Real record numbers, only a code</li>
                          <li>
                            How many events were left out. The number would itself say something about records you may not see. A. Okafor,
                            the owner, can see it.
                          </li>
                        </ul>
                      </div>
                    </div>
                  </section>
                </>
              ) : null}
              {v.may ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Make a new export</h3>
                    <span style={st.pill}>Proposed. Simulated here</span>
                  </div>
                  <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                    {v.xiL} Filters choose events for a new export. They never change one that is already made.
                  </p>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
                      gap: "12px",
                      alignItems: "end",
                    }}
                  >
                    <label style={st.fieldLabel}>
                      From, as YYYY-MM-DD
                      <input
                        type="text"
                        id="fr1557"
                        value={v.fr}
                        onChange={v.setFr}
                        aria-invalid={v.inv?.eFr}
                        aria-describedby="e-fr1557"
                        style={st.input}
                      />
                    </label>
                    <label style={st.fieldLabel}>
                      To and including, as YYYY-MM-DD
                      <input
                        type="text"
                        id="to1557"
                        value={v.to}
                        onChange={v.setTo}
                        aria-invalid={v.inv?.eTo}
                        aria-describedby="e-to1557"
                        style={st.input}
                      />
                    </label>
                    <label style={st.fieldLabel}>
                      Role
                      <select value={v.fRo} onChange={v.setRo} id="ro1557" style={st.input}>
                        <option value="">All roles</option>
                        <option value="analyst">Analyst</option>
                        <option value="reviewer">Reviewer</option>
                        <option value="owner">Owner</option>
                        <option value="read_only">Read-only member</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Action
                      <select value={v.fAc} onChange={v.setAc} id="ac1557" style={st.input}>
                        <option value="">All actions</option>
                        <option value="review.decided">Decided a review</option>
                        <option value="review.opened">Opened a review</option>
                        <option value="run.opened">Opened a run</option>
                        <option value="report.opened">Opened a report</option>
                        <option value="report.export_requested">Asked to export a report</option>
                        <option value="schedule.opened">Opened a schedule</option>
                        <option value="dataset.opened">Opened a data source</option>
                        <option value="copy.opened">Opened a copy record</option>
                        <option value="correction.opened">Opened a correction</option>
                        <option value="case.opened">Opened a case</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Record type
                      <select value={v.fOb} onChange={v.setOb} id="ob1557" style={st.input}>
                        <option value="">All you may see</option>
                        <option value="run">Runs</option>
                        <option value="review">Reviews</option>
                        <option value="report">Reports</option>
                        <option value="schedule">Schedules</option>
                        <option value="dataset">Data sources</option>
                        <option value="copy">Recipient copies</option>
                        <option value="correction">Corrections</option>
                        <option value="case">Cases</option>
                      </select>
                    </label>
                    <label style={st.fieldLabel}>
                      Result
                      <select value={v.fRe} onChange={v.setRe} id="re1557" style={st.input}>
                        <option value="">Done or denied</option>
                        <option value="recorded">Done</option>
                        <option value="denied">Denied</option>
                      </select>
                    </label>
                  </div>
                  {v.eFr ? (
                    <p role="alert" id="e-fr1557" style={st.fieldError}>
                      {v.eFr}
                    </p>
                  ) : null}
                  {v.eTo ? (
                    <p role="alert" id="e-to1557" style={st.fieldError}>
                      {v.eTo}
                    </p>
                  ) : null}
                  <p style={st.text}>{v.dwT}</p>
                  <p id="pv1557" tabIndex={-1} role="status" style={st.answer}>
                    {v.pvT}
                  </p>
                  <p style={st.smallMuted}>{v.pvP}</p>
                  <div style={st.row}>
                    <button type="button" onClick={v.mkGo} style={st.buttonPrimary}>
                      Make the export
                    </button>
                    <button type="button" onClick={v.clr} style={st.button}>
                      Clear filters
                    </button>
                  </div>
                  {v.mm ? (
                    <p id="mm1557" tabIndex={-1} role="status" style={st.callout}>
                      {v.mm}
                    </p>
                  ) : null}
                </section>
              ) : null}
              {v.isA ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Your requests</h3>
                    <span style={st.pill}>Proposed. Simulated here</span>
                  </div>
                  <p style={st.text}>{v.gT}</p>
                  {v.wide ? (
                    <table className={css.table} style={st.table}>
                      <caption style={st.caption}>Requests you made</caption>
                      <thead>
                        <tr>
                          <th scope="col" style={st.columnHead("24%")}>
                            When (UTC)
                          </th>
                          <th scope="col" style={st.columnHead("22%")}>
                            Export
                          </th>
                          <th scope="col" style={st.columnHead("26%")}>
                            Asked for
                          </th>
                          <th scope="col" style={st.columnHead("28%")}>
                            Outcome
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {(v.atl ?? []).map((r: Values, i0: number) => (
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
                      <div style={st.strong14}>Requests you made</div>
                      <ul style={st.plainList}>
                        {(v.atl ?? []).map((r: Values, i0: number) => (
                          <li key={i0} style={st.item}>
                            <div style={st.strong}>{r?.a}</div>
                            <dl style={st.factList}>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Export</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.b}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Asked for</dt>
                                <dd className={css.num} style={st.factValue}>
                                  {r?.c}
                                </dd>
                              </div>
                              <div style={st.factRow}>
                                <dt style={st.factLabel}>Outcome</dt>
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
                  {v.atM ? (
                    <div style={st.row}>
                      <button type="button" aria-pressed={v.atP} onClick={v.atF} style={st.choice}>
                        Show all {v.atN} requests: {v.atT}
                      </button>
                    </div>
                  ) : null}
                  <p style={st.smallMuted}>
                    A request is kept with the export, the time and the outcome. It holds no rows, filters or passwords. Keeping it never
                    starts another export.
                  </p>
                </section>
              ) : null}
              {v.may ? (
                <section style={st.panel}>
                  <div style={st.rowBetween}>
                    <h3 style={st.h15}>Not available here</h3>
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                      gap: "16px",
                      alignItems: "start",
                    }}
                  >
                    <div style={st.stack6min}>
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="h11557" style={st.buttonHeld}>
                          ⊘ Download the export
                        </button>
                      </div>
                      <p id="h11557" style={st.tinyMuted}>
                        Unavailable. No download has been built. The copy check above works on a test copy.
                      </p>
                    </div>
                    <div style={st.stack6min}>
                      <div style={st.row}>
                        <button type="button" aria-disabled="true" aria-describedby="h21557" style={st.buttonHeld}>
                          ⊘ Send or share the export
                        </button>
                      </div>
                      <p id="h21557" style={st.tinyMuted}>
                        On hold. Sending outside GeFi is not part of the pilot.
                      </p>
                    </div>
                  </div>
                </section>
              ) : null}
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
                        <strong>Row numbers, time, role, action, result, record code</strong>
                        <br />
                        rows.position, createdAt, actorRole, kind, result, subjectRef
                        <br />
                        <span style={st.muted}>
                          Fictional sample. The file format gefi-audit-export-v1 comes from pull request #1892, audit export
                          reference, merged as an offline reference that nothing in the product calls. Demo fingerprints replace
                          SHA-256.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Frozen at, policy, filters, coverage, reasons left out, start and end</strong>
                        <br />
                        manifest.frozenAt, policyRevision, filter, coverage, exclusions, start, end
                        <br />
                        <span style={st.muted}>
                          Calculated here with the same rules as #1892, an offline reference on main. When events are left out,
                          the file carries no event numbers.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Copy check</strong>
                        <br />
                        verifyExport: position, sequence, row_changed, end_mismatch, manifest_changed
                        <br />
                        <span style={st.muted}>
                          Merged in #1892 as an offline reference. It checks the file, not the activity record it came from.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Access AGR-002, policy AUDP-r2 and the requests</strong>
                        <br />
                        grant.*, access.outcome
                        <br />
                        <span style={st.muted}>
                          Demo values. No auditor role, stored export or page route exists. Rules added by this design: an export opens only
                          for its own auditor, it closes when the rules change, and a refused request for a new export is recorded.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>The page today</strong>
                        <br />
                        GET /v1/audit
                        <br />
                        <span style={st.muted}>
                          The main branch shows at most the 100 newest events a person may see, with no filter, export or order check.
                        </span>
                      </li>
                    </ul>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {v.isO ? (
            <>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is this export complete and unchanged, and what does it leave out?</h3>
                  <span style={st.pill}>Proposed. Simulated here</span>
                </div>
                {v.many ? (
                  <div style={st.stack6min}>
                    <p style={st.smallMuted}>Choose an export</p>
                    <div role="group" aria-label="Export" style={st.wrap8}>
                      {(v.exl ?? []).map((o: Values, i0: number) => (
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
                ) : null}
                <p id="ans1557" tabIndex={-1} role="status" style={st.answerLarge}>
                  {v.aT}
                </p>
                <p style={st.text}>{v.aP}</p>
                <div role="img" aria-label={v.covA} style={st.stack8}>
                  <div style={{ display: "flex", gap: "3px" }}>
                    <span
                      aria-hidden="true"
                      style={{ flex: `${v.b1} 0 4px`, height: "18px", borderRadius: "3px", background: "var(--prit)" }}
                    />
                    {v.b2y ? (
                      <span
                        aria-hidden="true"
                        style={{ flex: `${v.b2} 0 4px`, height: "18px", borderRadius: "3px", background: "var(--wa)" }}
                      />
                    ) : null}
                    {v.b3y ? (
                      <span
                        aria-hidden="true"
                        style={{ flex: `${v.b3} 0 4px`, height: "18px", borderRadius: "3px", background: "var(--bad)" }}
                      />
                    ) : null}
                    {v.b4y ? (
                      <span
                        aria-hidden="true"
                        style={{ flex: `${v.b4} 0 4px`, height: "18px", borderRadius: "3px", background: "var(--mu)" }}
                      />
                    ) : null}
                  </div>
                </div>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.cvC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("34%")}>
                          Events
                        </th>
                        <th scope="col" style={st.columnHead("14%", "right")}>
                          Number
                        </th>
                        <th scope="col" style={st.columnHead("52%")}>
                          Why
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.cov ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cellRight}>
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
                    <div style={st.strong14}>{v.cvC}</div>
                    <ul style={st.plainList}>
                      {(v.cov ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Number</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Why</dt>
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
                <p style={st.smallMuted}>P. Renner is told the reasons, never these numbers.</p>
                <p style={st.text}>{v.nx}</p>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.fuP} onClick={v.fuF} style={st.choice}>
                    Compare with a complete-history export: {v.fuT}
                  </button>
                </div>
                {v.fuO ? (
                  <div style={st.box}>
                    <h4 style={st.h14}>Test only: every record type allowed, nothing protected, no filter</h4>
                    <p style={st.text}>{v.fuX}</p>
                  </div>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Is the activity record itself complete?</h3>
                  <span style={st.pill}>Proposed. Simulated here</span>
                </div>
                <p id="src1557" tabIndex={-1} role="status" style={st.answer}>
                  {v.srT}
                </p>
                <div role="img" aria-label={v.srA} style={{ display: "flex", gap: "3px" }}>
                  <span
                    aria-hidden="true"
                    style={{ flex: `${v.s1} 0 4px`, height: "18px", borderRadius: "3px", background: "var(--prit)" }}
                  />
                  {v.s2y ? (
                    <span
                      aria-hidden="true"
                      style={{
                        flex: `${v.s2} 0 4px`,
                        height: "18px",
                        borderRadius: "3px",
                        boxSizing: "border-box",
                        border: "2px dashed var(--bad)",
                      }}
                    />
                  ) : null}
                </div>
                <p style={st.text}>{v.srP}</p>
                {v.srB ? (
                  <>
                    {v.wide ? (
                      <table className={css.table} style={st.table}>
                        <caption style={st.caption}>The record around the problem</caption>
                        <thead>
                          <tr>
                            <th scope="col" style={st.columnHead("16%")}>
                              Event number
                            </th>
                            <th scope="col" style={st.columnHead("22%")}>
                              Time (UTC)
                            </th>
                            <th scope="col" style={st.columnHead("22%")}>
                              Action
                            </th>
                            <th scope="col" style={st.columnHead("18%")}>
                              Record
                            </th>
                            <th scope="col" style={st.columnHead("22%")}>
                              Check
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(v.srt ?? []).map((r: Values, i0: number) => (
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
                        <div style={st.strong14}>The record around the problem</div>
                        <ul style={st.plainList}>
                          {(v.srt ?? []).map((r: Values, i0: number) => (
                            <li key={i0} style={st.item}>
                              <div style={st.strong}>{r?.a}</div>
                              <dl style={st.factList}>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Time (UTC)</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.b}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Action</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.c}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Record</dt>
                                  <dd className={css.num} style={st.factValue}>
                                    {r?.d}
                                  </dd>
                                </div>
                                <div style={st.factRow}>
                                  <dt style={st.factLabel}>Check</dt>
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
                <p style={st.smallMuted}>
                  The check runs before every new export. It finds a missing, changed or moved event. Events cut from the end are found only
                  with an end number kept earlier, outside the record. It does not show that every action in GeFi was recorded.
                </p>
                <div style={st.row}>
                  <button type="button" aria-pressed={v.lvP} onClick={v.lvF} style={st.choice}>
                    {v.lvL}
                  </button>
                </div>
                {v.lvO ? (
                  <>
                    {v.lvS ? (
                      <>
                        {v.wide ? (
                          <table className={css.table} style={st.table}>
                            <caption style={st.caption}>Events after {v.xi} was made</caption>
                            <thead>
                              <tr>
                                <th scope="col" style={st.columnHead("16%")}>
                                  Event number
                                </th>
                                <th scope="col" style={st.columnHead("22%")}>
                                  Time (UTC)
                                </th>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Role
                                </th>
                                <th scope="col" style={st.columnHead("26%")}>
                                  Action
                                </th>
                                <th scope="col" style={st.columnHead("18%")}>
                                  Record
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {(v.lat ?? []).map((r: Values, i0: number) => (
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
                            <div style={st.strong14}>Events after {v.xi} was made</div>
                            <ul style={st.plainList}>
                              {(v.lat ?? []).map((r: Values, i0: number) => (
                                <li key={i0} style={st.item}>
                                  <div style={st.strong}>{r?.a}</div>
                                  <dl style={st.factList}>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Time (UTC)</dt>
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
                                      <dt style={st.factLabel}>Action</dt>
                                      <dd className={css.num} style={st.factValue}>
                                        {r?.d}
                                      </dd>
                                    </div>
                                    <div style={st.factRow}>
                                      <dt style={st.factLabel}>Record</dt>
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
                    {v.lvZ ? <p style={st.smallMuted}>None is present now. Everything after event 250 was cut.</p> : null}
                  </>
                ) : null}
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Monitoring connection</h3>
                  <span style={st.pill}>Proposed. Simulated here</span>
                </div>
                <p id="mon1557" tabIndex={-1} role="status" style={st.answer}>
                  {v.moT}
                </p>
                <p style={st.text}>{v.moP}</p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>{v.mbC}</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("24%")}>
                          Rows of EXP-0021
                        </th>
                        <th scope="col" style={st.columnHead("12%", "right")}>
                          Tries
                        </th>
                        <th scope="col" style={st.columnHead("64%")}>
                          What happened
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.mb ?? []).map((r: Values, i0: number) => (
                        <tr key={i0}>
                          <th scope="row" style={st.cellHead}>
                            {r?.a}
                          </th>
                          <td className={css.num} style={st.cellRight}>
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
                    <div style={st.strong14}>{v.mbC}</div>
                    <ul style={st.plainList}>
                      {(v.mb ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Tries</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>What happened</dt>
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
                {v.moE ? (
                  <p style={st.smallMuted}>
                    The export is checked again before any row is sent. Resume is not offered while it is closed to P. Renner.
                  </p>
                ) : null}
                {v.moS ? (
                  <>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
                        gap: "12px",
                        alignItems: "end",
                      }}
                    >
                      <label style={st.fieldLabel}>
                        In this test, the system
                        <select value={v.md} onChange={v.setMd} id="md1557" style={st.input}>
                          <option value="ok">is back and confirms</option>
                          <option value="down">is still unavailable</option>
                          <option value="lost">receives rows but its confirmations are lost</option>
                          <option value="wrong">confirms a wrong row number</option>
                        </select>
                      </label>
                    </div>
                    <div style={st.row}>
                      <button type="button" onClick={v.moGo} style={st.buttonPrimary}>
                        Resume from row {v.moN}
                      </button>
                      <p style={st.smallMuted}>
                        The only offered start is the row after the last confirmed one. Repeated rows are ignored.
                      </p>
                    </div>
                  </>
                ) : null}
                {v.mr ? (
                  <p id="mr1557" tabIndex={-1} role="status" style={st.callout}>
                    {v.mr}
                  </p>
                ) : null}
                <div style={st.row}>
                  <button type="button" aria-pressed={v.rfP} onClick={v.rfF} style={st.choice}>
                    Show what the test system refuses: {v.rfT}
                  </button>
                </div>
                {v.rfO ? (
                  <ul
                    style={{
                      margin: "0",
                      paddingLeft: "18px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "6px",
                      fontSize: "14px",
                      lineHeight: "1.5",
                    }}
                  >
                    {(v.rfl ?? []).map((r: Values, i0: number) => (
                      <li key={i0} style={st.anywhere}>
                        {r?.t}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <h4 style={st.h14}>Sending history</h4>
                <ul
                  style={{
                    margin: "0",
                    paddingLeft: "18px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "6px",
                    fontSize: "14px",
                    lineHeight: "1.5",
                  }}
                >
                  {(v.mh ?? []).map((r: Values, i0: number) => (
                    <li key={i0} style={st.anywhere}>
                      {r?.t}
                    </li>
                  ))}
                </ul>
                <p style={st.smallMuted}>This is a test system on this page. No live monitoring system is connected.</p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Access, and who looked</h3>
                  <span style={st.pill}>Proposed. Simulated here</span>
                </div>
                <p style={st.text}>{v.gT}</p>
                {v.wide ? (
                  <table className={css.table} style={st.table}>
                    <caption style={st.caption}>Requests for audit exports</caption>
                    <thead>
                      <tr>
                        <th scope="col" style={st.columnHead("24%")}>
                          When (UTC)
                        </th>
                        <th scope="col" style={st.columnHead("22%")}>
                          Export
                        </th>
                        <th scope="col" style={st.columnHead("26%")}>
                          Person and request
                        </th>
                        <th scope="col" style={st.columnHead("28%")}>
                          Outcome
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(v.atl ?? []).map((r: Values, i0: number) => (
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
                    <div style={st.strong14}>Requests for audit exports</div>
                    <ul style={st.plainList}>
                      {(v.atl ?? []).map((r: Values, i0: number) => (
                        <li key={i0} style={st.item}>
                          <div style={st.strong}>{r?.a}</div>
                          <dl style={st.factList}>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Export</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.b}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Person and request</dt>
                              <dd className={css.num} style={st.factValue}>
                                {r?.c}
                              </dd>
                            </div>
                            <div style={st.factRow}>
                              <dt style={st.factLabel}>Outcome</dt>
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
                {v.atM ? (
                  <div style={st.row}>
                    <button type="button" aria-pressed={v.atP} onClick={v.atF} style={st.choice}>
                      Show all {v.atN} requests: {v.atT}
                    </button>
                  </div>
                ) : null}
                <p style={st.smallMuted}>
                  Each request is kept with the export, person, time and outcome, never with rows, filters or passwords. Each one also adds
                  one event to the activity record, outside the auditor’s access. It never starts another export.
                </p>
              </section>
              <section style={st.panel}>
                <div style={st.rowBetween}>
                  <h3 style={st.h15}>Not available here</h3>
                </div>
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
                      <button type="button" aria-disabled="true" aria-describedby="h31557" style={st.buttonHeld}>
                        ⊘ Connect live monitoring
                      </button>
                    </div>
                    <p id="h31557" style={st.tinyMuted}>
                      On hold. No destination has been approved.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h41557" style={st.buttonHeld}>
                        ⊘ Change or withdraw access
                      </button>
                    </div>
                    <p id="h41557" style={st.tinyMuted}>
                      Unavailable on this page. As owner you decide on access and on new exports, but no screen for that exists yet.
                    </p>
                  </div>
                  <div style={st.stack6min}>
                    <div style={st.row}>
                      <button type="button" aria-disabled="true" aria-describedby="h51557" style={st.buttonHeld}>
                        ⊘ Send or share the export
                      </button>
                    </div>
                    <p id="h51557" style={st.tinyMuted}>
                      On hold. Sending outside GeFi is not part of the pilot.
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
                        <strong>Event numbers and the record check</strong>
                        <br />
                        sequence, previousHash, event_missing, event_changed, head_missing
                        <br />
                        <span style={st.muted}>
                          On main since pull request #1864, numbered activity record. Events recorded after its database change
                          is applied have a number and a link. Older events have neither: their count and one fingerprint for
                          all of them are kept. GET /v1/audit leaves out the numbers and links, so a page cannot show them. The
                          check is a tool for operators.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>251 events and the 10 + 4 left out</strong>
                        <br />
                        source.firstSequence, source.lastSequence, exclusions
                        <br />
                        <span style={st.muted}>
                          Fictional sample, counted here. 251 events is also the test size in pull request #1892, audit export
                          reference, merged as an offline reference that nothing in the product calls. Its file never holds the
                          counts.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Refusal when the record is not complete</strong>
                        <br />
                        source_gap_before
                        <br />
                        <span style={st.muted}>
                          Merged in #1892 as an offline reference. An edited event whose own fingerprint was left alone passes
                          there, so this design runs the check from #1864 first.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Last confirmed row, tries, repeats ignored</strong>
                        <br />
                        acknowledged, unavailable, acknowledgment_lost, checkpoint_invalid, sink_gap, sink_conflict
                        <br />
                        <span style={st.muted}>
                          Merged in #1892 as an offline reference, with a test system in memory. Batches of 50 and 3 tries are
                          demo values. It does not wait between tries or check access while sending. This design adds one check:
                          rows are sent only while the export is open to its auditor.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Closing after a new protection, and the wait for the owner</strong>
                        <br />
                        none
                        <br />
                        <span style={st.muted}>
                          Added by this design. Every earlier export closes, also one with no row about that record. #1892 keeps exports
                          open when a record becomes protected later.
                        </span>
                      </li>
                      <li style={st.logEntry}>
                        <strong>Requests and access</strong>
                        <br />
                        access.outcome
                        <br />
                        <span style={st.muted}>
                          Proposed here. In #1892, an offline reference on main, a refused attempt to make an export leaves no
                          record; this design adds one.
                        </span>
                      </li>
                    </ul>
                  </>
                ) : null}
              </div>
            </>
          ) : null}
          {v.isJ ? (
            <section style={st.panel}>
              <div style={st.rowBetween}>
                <h3 style={st.h15}>Audit exports</h3>
                <span style={st.pill}>Proposed. Simulated here</span>
              </div>
              <p id="ans1557" tabIndex={-1} role="status" style={st.answerLarge}>
                No audit export is available to you.
              </p>
              <p style={{ margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" }}>
                This answer is the same whether or not an export exists. An export opens only for the auditor it was made for. A. Okafor,
                the owner, decides who gets access.
              </p>
              <div style={st.row}>
                <button type="button" onClick={v.askJ} style={st.buttonPrimary}>
                  Ask for an audit export
                </button>
              </div>
              {v.jm ? (
                <p id="jm1557" tabIndex={-1} role="status" style={st.callout}>
                  {v.jm}
                </p>
              ) : null}
            </section>
          ) : null}
          <section aria-label="Demo conditions" style={st.dashedPanel}>
            <h4 style={st.h14}>Demo conditions</h4>
            <p style={st.tinyMutedText}>For reviewing this design. These controls are not part of the product.</p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              <label style={st.fieldLabel}>
                Acting as
                <select value={v.who} onChange={v.setWho} id="who1557" style={st.input}>
                  <option value="PR">P. Renner (demo), auditor, read-only</option>
                  <option value="AO">A. Okafor, treasurer and owner</option>
                  <option value="JP">J. Park, read-only</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Access of the auditor
                <select value={v.cond} onChange={v.setCond} id="cond1557" style={st.input}>
                  <option value="ok">Current</option>
                  <option value="rev">Withdrawn</option>
                  <option value="exp">Access period over</option>
                  <option value="pol">Access rules have a new version</option>
                  <option value="hold">One more record is now protected</option>
                </select>
              </label>
              <label style={st.fieldLabel}>
                Activity record
                <select value={v.src} onChange={v.setSrc} id="srcs1557" style={st.input}>
                  <option value="ok">Complete</option>
                  <option value="miss">One event is missing</option>
                  <option value="edit">One event was edited</option>
                  <option value="swap">Two events changed places</option>
                  <option value="dup">One event is stored twice</option>
                  <option value="cut">The newest events were cut off</option>
                </select>
              </label>
            </div>
            {v.noJ ? (
              <>
                <div style={st.row}>
                  <button type="button" onClick={v.evN} style={st.button}>
                    Let a new event arrive
                  </button>
                  {v.lateN ? (
                    <button type="button" onClick={v.evL} style={st.button}>
                      Let a late event arrive, dated 14 Dec
                    </button>
                  ) : null}
                  <button type="button" onClick={v.evO} style={st.button}>
                    Mix in another organization’s events
                  </button>
                </div>
                {v.dm ? (
                  <p id="dm1557" tabIndex={-1} role="status" style={st.callout}>
                    {v.dm}
                  </p>
                ) : null}
              </>
            ) : null}
          </section>
          <section style={st.panel}>
            <div style={st.rowBetween}>
              <h3 style={st.h15}>What you did in this demo, as this person</h3>
              <button type="button" onClick={v.reset} style={st.button}>
                Reset demo
              </button>
            </div>
            {v.logNone ? (
              <p style={st.smallMuted}>Nothing yet. Opened pages, exports, sending and changed demo conditions are listed here.</p>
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
      {v.noAcc ? (
        <div role="alert" id="noacc" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              ⊘
            </span>
            <h3 style={st.h18}>{v.naH}</h3>
          </div>
          <p style={st.lead}>{v.naP}</p>
        </div>
      ) : null}
      {v.is?.next ? (
        <div role="status" style={st.card}>
          <div style={st.rowTight}>
            <span aria-hidden="true" style={st.cardIcon}>
              →
            </span>
            <h3 style={st.h18}>The copy of EXP-0021 is unchanged</h3>
          </div>
          <p style={st.lead}>
            All 237 rows match the fingerprint noted when the export was made. It is part of the history, not all of it. Read the export
            details to see what was left out and why.
          </p>
          <div>
            <button type="button" onClick={v.back?.next} style={st.buttonPrimaryBase}>
              See the export details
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
            <h3 style={st.h18}>No events match</h3>
          </div>
          <p style={st.lead}>
            No event from 1 to 14 Dec 2026 that P. Renner may see has role Owner and result Denied. A new export would have 0 rows. EXP-0021
            does not change. Use Clear filters on the page to see all events again.
          </p>
          <div>
            <button type="button" onClick={v.back?.empty} style={st.buttonPrimaryBase}>
              See the page with these filters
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
            <h3 style={st.h18}>Loading rows 101 to 200 of EXP-0021</h3>
          </div>
          <p style={st.lead}>The export does not change while you read. Access is checked again before the rows are shown.</p>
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
            <h3 style={st.h18}>Access withdrawn</h3>
          </div>
          <p style={st.lead}>
            P. Renner’s access AGR-002 was withdrawn on 15 Dec 2026, 10:30 UTC. No page, row or figure of the export is shown. The refused
            request is recorded without contents or passwords. A. Okafor, the owner, decides on access.
          </p>
          <div>
            <button type="button" onClick={v.back?.denied} style={st.buttonPrimary}>
              See the page without access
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
            <h3 style={st.h18}>Newer events are not in EXP-0021</h3>
          </div>
          <p style={st.lead}>
            A. Okafor’s view. By 10:25 UTC, 8 events had arrived after EXP-0021 was made, numbers 252 to 259. One is the record of the
            export itself and one is a page read. EXP-0021 does not include them. P. Renner can include them in a new export that ends on 15
            Dec 2026. They are told only that newer events may exist.
          </p>
          <div>
            <button type="button" onClick={v.back?.stale} style={st.buttonPrimaryBase}>
              See the newer events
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
            <h3 style={st.h18}>Event 86 is missing</h3>
          </div>
          <p style={st.lead}>
            A. Okafor’s view. The activity record is intact through event 85. No new export can be made until the owner has resolved it.
            EXP-0021 was made before the loss and still passes its own check. P. Renner is told only that the record is not complete.
          </p>
          <div>
            <button type="button" onClick={v.back?.rec} style={st.buttonPrimaryBase}>
              See the source check
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function Issue1557() {
  return <IssueScreen issue={1557} screen={Screen} context={Context} view={View} />;
}
