// Styles that repeat across the issue screens (#1513). They use the workspace tokens, so a screen follows the design
// system; .light in issue-screen.module.css gives the same names their public-page values.
import type { CSSProperties } from "react";

/** A table's column heading. */
export const columnHead = (width: string, textAlign: "left" | "right" = "left"): CSSProperties => ({
  width,
  textAlign,
  padding: "10px 12px",
  fontSize: "12px",
  fontWeight: "600",
  color: "var(--mu)",
  background: "var(--s2)",
  borderBottom: "1px solid var(--ln)",
});

export const factRow: CSSProperties = { display: "flex", flexWrap: "wrap", gap: "0 12px" };
export const factValue: CSSProperties = { margin: "0", flex: "1 1 150px", minWidth: "0", overflowWrap: "anywhere" };
export const factLabel: CSSProperties = { flex: "0 0 130px", color: "var(--mu)" };
export const row: CSSProperties = { display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" };
export const h15: CSSProperties = { margin: "0", fontSize: "15px" };
export const rowBetween: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  justifyContent: "space-between",
  gap: "8px",
  alignItems: "center",
};
export const smallMuted: CSSProperties = { margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--mu)", overflowWrap: "anywhere" };
export const fieldLabel: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  fontSize: "13px",
  fontWeight: "600",
  flex: "0 0 auto",
  minWidth: "0",
};
export const input: CSSProperties = {
  minHeight: "44px",
  boxSizing: "border-box",
  width: "100%",
  border: "1px solid var(--control-border)",
  borderRadius: "8px",
  padding: "0 12px",
  background: "var(--bg)",
  color: "var(--tx)",
  font: "inherit",
  fontSize: "14px",
};
export const panel: CSSProperties = {
  border: "1px solid var(--ln)",
  background: "var(--s1)",
  borderRadius: "10px",
  padding: "14px",
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  minWidth: "0",
};
export const cell: CSSProperties = {
  verticalAlign: "top",
  padding: "10px 12px",
  borderBottom: "1px solid var(--ln)",
  textAlign: "left",
  overflowWrap: "anywhere",
};
export const button: CSSProperties = {
  minHeight: "44px",
  padding: "0 16px",
  borderRadius: "8px",
  border: "1px solid var(--control-border)",
  background: "transparent",
  color: "var(--tx)",
  font: "inherit",
  fontSize: "14px",
  fontWeight: "600",
  cursor: "pointer",
};
export const factList: CSSProperties = {
  margin: "0",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  fontSize: "13px",
  lineHeight: "1.5",
};
export const plainList: CSSProperties = {
  listStyle: "none",
  margin: "0",
  padding: "0",
  display: "flex",
  flexDirection: "column",
  gap: "8px",
};
export const h14: CSSProperties = { margin: "0", fontSize: "14px", lineHeight: "1.35" };
export const muted: CSSProperties = { color: "var(--mu)" };
export const rowTight: CSSProperties = { display: "flex", gap: "10px", alignItems: "center" };
export const h18: CSSProperties = { margin: "0", fontSize: "18px" };
export const strong14: CSSProperties = { fontSize: "14px", fontWeight: "600" };
export const pill: CSSProperties = {
  border: "1px solid var(--ln)",
  borderRadius: "99px",
  padding: "2px 10px",
  fontSize: "12px",
  fontWeight: "600",
  color: "var(--mu)",
};
export const card: CSSProperties = {
  border: "1px solid var(--ln)",
  background: "var(--s1)",
  borderRadius: "12px",
  padding: "20px",
  display: "flex",
  flexDirection: "column",
  gap: "12px",
};
export const cardIcon: CSSProperties = { fontSize: "20px", color: "var(--prit)" };
export const lead: CSSProperties = { margin: "0", fontSize: "14px", lineHeight: "1.55", color: "var(--mu)" };
export const strong: CSSProperties = { fontWeight: "600", fontSize: "14px" };
export const item: CSSProperties = {
  border: "1px solid var(--ln)",
  borderRadius: "10px",
  padding: "12px",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
};
export const stack8: CSSProperties = { display: "flex", flexDirection: "column", gap: "8px" };
export const cellRight: CSSProperties = {
  verticalAlign: "top",
  padding: "10px 12px",
  borderBottom: "1px solid var(--ln)",
  textAlign: "right",
  overflowWrap: "anywhere",
};
export const cellHead: CSSProperties = {
  textAlign: "left",
  verticalAlign: "top",
  padding: "10px 12px",
  fontWeight: "600",
  borderBottom: "1px solid var(--ln)",
};
export const caption: CSSProperties = { textAlign: "left", fontSize: "14px", fontWeight: "600", padding: "0 0 8px" };
export const fieldError: CSSProperties = { margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--bad)" };
export const logEntry: CSSProperties = {
  borderTop: "1px solid var(--ln)",
  paddingTop: "8px",
  fontSize: "13px",
  lineHeight: "1.5",
  overflowWrap: "anywhere",
};
export const tinyMutedAny: CSSProperties = { fontSize: "12px", color: "var(--mu)", overflowWrap: "anywhere" };
export const buttonPrimary: CSSProperties = {
  minHeight: "44px",
  padding: "0 16px",
  borderRadius: "8px",
  border: "0",
  background: "var(--prit)",
  color: "var(--bg)",
  font: "inherit",
  fontSize: "14px",
  fontWeight: "600",
  cursor: "pointer",
};
export const buttonPrimaryBase: CSSProperties = {
  minHeight: "44px",
  padding: "0 16px",
  borderRadius: "8px",
  border: "0",
  background: "var(--prit)",
  color: "var(--bg)",
  font: "inherit",
  fontWeight: "600",
  cursor: "pointer",
};
export const figure: CSSProperties = { fontSize: "20px", fontWeight: "700", overflowWrap: "anywhere" };
export const tinyLabel: CSSProperties = { fontSize: "12px", fontWeight: "600", color: "var(--mu)" };
export const text: CSSProperties = { margin: "0", fontSize: "14px", lineHeight: "1.5", color: "var(--tx)", overflowWrap: "anywhere" };
export const small: CSSProperties = { margin: "0", fontSize: "13px", lineHeight: "1.5", color: "var(--tx)", overflowWrap: "anywhere" };
export const kpi: CSSProperties = {
  border: "1px solid var(--ln)",
  background: "var(--s1)",
  borderRadius: "10px",
  padding: "12px 14px",
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  minWidth: "0",
};
export const tinyMutedText: CSSProperties = {
  margin: "0",
  fontSize: "12px",
  lineHeight: "1.5",
  color: "var(--mu)",
  overflowWrap: "anywhere",
};
export const table: CSSProperties = {
  width: "100%",
  borderCollapse: "separate",
  borderSpacing: "0",
  border: "1px solid var(--ln)",
  borderRadius: "10px",
  fontSize: "13px",
  lineHeight: "1.45",
  color: "var(--tx)",
};
export const choice: CSSProperties = {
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
  textAlign: "left",
};
export const callout: CSSProperties = {
  margin: "0",
  fontSize: "14px",
  lineHeight: "1.5",
  borderLeft: "3px solid var(--prit)",
  paddingLeft: "10px",
  overflowWrap: "anywhere",
};
export const wrap8: CSSProperties = { display: "flex", flexWrap: "wrap", gap: "8px" };
export const answer: CSSProperties = {
  margin: "0",
  fontSize: "16px",
  lineHeight: "1.5",
  color: "var(--tx)",
  fontWeight: "600",
  overflowWrap: "anywhere",
};
export const buttonHeld: CSSProperties = {
  minHeight: "44px",
  padding: "0 16px",
  borderRadius: "8px",
  border: "1px dashed var(--mu)",
  background: "transparent",
  color: "var(--mu)",
  font: "inherit",
  fontSize: "14px",
  fontWeight: "600",
  cursor: "not-allowed",
};
export const box: CSSProperties = {
  border: "1px solid var(--ln)",
  borderRadius: "8px",
  padding: "12px",
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  minWidth: "0",
};
export const tinyMuted: CSSProperties = { margin: "0", fontSize: "12px", lineHeight: "1.5", color: "var(--mu)" };
export const pairRow: CSSProperties = { display: "flex", justifyContent: "space-between", gap: "12px", fontSize: "13px" };
export const pairValue: CSSProperties = { margin: "0", textAlign: "right", overflowWrap: "anywhere" };
export const boxStrong: CSSProperties = {
  border: "1px solid var(--control-border)",
  borderRadius: "8px",
  padding: "12px",
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  minWidth: "0",
};
export const tinyNote: CSSProperties = { fontSize: "12px", color: "var(--mu)" };
export const bulletList: CSSProperties = {
  margin: "0",
  paddingLeft: "18px",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  fontSize: "13px",
  lineHeight: "1.5",
};
export const textStrong: CSSProperties = {
  margin: "0",
  fontSize: "14px",
  lineHeight: "1.5",
  color: "var(--tx)",
  fontWeight: "600",
  overflowWrap: "anywhere",
};
export const stack6min: CSSProperties = { display: "flex", flexDirection: "column", gap: "6px", minWidth: "0" };
export const stack12min: CSSProperties = { display: "flex", flexDirection: "column", gap: "12px", minWidth: "0" };
export const anywhere: CSSProperties = { overflowWrap: "anywhere" };
export const cellPlain: CSSProperties = { verticalAlign: "top", padding: "10px 12px", borderBottom: "1px solid var(--ln)" };
export const stack6: CSSProperties = { display: "flex", flexDirection: "column", gap: "6px" };
export const columns: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))",
  gap: "16px",
  alignItems: "start",
};
export const noShrink: CSSProperties = { flex: "none" };
export const kpiGrid: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "10px" };
export const screen: CSSProperties = { padding: "24px 20px 32px", display: "flex", flexDirection: "column", gap: "20px", minWidth: "0" };
export const title: CSSProperties = { margin: "0", fontSize: "26px", lineHeight: "1.2", letterSpacing: "-.01em" };
export const tableClip: CSSProperties = {
  width: "100%",
  borderCollapse: "separate",
  borderSpacing: "0",
  overflow: "clip",
  border: "1px solid var(--ln)",
  borderRadius: "10px",
  fontSize: "13px",
  lineHeight: "1.45",
  color: "var(--tx)",
};
export const answerLarge: CSSProperties = {
  margin: "0",
  fontSize: "18px",
  lineHeight: "1.5",
  color: "var(--tx)",
  fontWeight: "600",
  overflowWrap: "anywhere",
};
export const screenBody: CSSProperties = { display: "flex", flexDirection: "column", gap: "16px", minWidth: "0", position: "relative" };
export const skeleton92: CSSProperties = { height: "14px", borderRadius: "6px", background: "var(--ln)", width: "92%" };
export const skeleton76: CSSProperties = { height: "14px", borderRadius: "6px", background: "var(--ln)", width: "76%" };
export const skeleton84: CSSProperties = { height: "14px", borderRadius: "6px", background: "var(--ln)", width: "84%" };
export const skeleton60: CSSProperties = { height: "14px", borderRadius: "6px", background: "var(--ln)", width: "60%" };
export const intro: CSSProperties = { margin: "0", fontSize: "15px", lineHeight: "1.55", color: "var(--mu)", maxWidth: "720px" };
export const plainListTight: CSSProperties = {
  listStyle: "none",
  margin: "0",
  padding: "0",
  display: "flex",
  flexDirection: "column",
  gap: "6px",
};
export const disclosureText: CSSProperties = {
  flex: "1 1 auto",
  minWidth: "0",
  display: "flex",
  flexWrap: "wrap",
  gap: "2px 16px",
  justifyContent: "space-between",
  alignItems: "center",
};
export const stackMin: CSSProperties = { display: "flex", flexDirection: "column", minWidth: "0" };
export const disclosure: CSSProperties = { border: "1px solid var(--ln)", borderRadius: "8px", overflow: "clip" };
export const fieldStack: CSSProperties = { display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px", fontWeight: "600" };
export const disclosureButton: CSSProperties = {
  width: "100%",
  minHeight: "48px",
  padding: "8px 12px",
  border: "0",
  background: "transparent",
  color: "var(--tx)",
  font: "inherit",
  textAlign: "left",
  display: "flex",
  gap: "12px",
  alignItems: "center",
  cursor: "pointer",
};
export const disclosureBody: CSSProperties = {
  borderTop: "1px solid var(--ln)",
  padding: "12px",
  display: "flex",
  flexDirection: "column",
  gap: "10px",
};
export const dashedPanel: CSSProperties = {
  border: "1px dashed var(--control-border)",
  borderRadius: "10px",
  padding: "14px",
  display: "flex",
  flexDirection: "column",
  gap: "10px",
};
export const factListTight: CSSProperties = { margin: "0", display: "flex", flexDirection: "column", gap: "4px" };
export const checkRow: CSSProperties = {
  display: "flex",
  gap: "10px",
  alignItems: "center",
  minHeight: "44px",
  fontSize: "14px",
  cursor: "pointer",
};
export const stack8min: CSSProperties = { display: "flex", flexDirection: "column", gap: "8px", minWidth: "0" };
export const textarea: CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  border: "1px solid var(--control-border)",
  borderRadius: "8px",
  background: "var(--bg)",
  color: "var(--tx)",
  font: "inherit",
  fontSize: "14px",
  padding: "10px 12px",
  minHeight: "72px",
  resize: "vertical",
  lineHeight: "1.5",
};
export const stack16min: CSSProperties = { display: "flex", flexDirection: "column", gap: "16px", minWidth: "0" };
export const cardToggle: CSSProperties = {
  minHeight: "44px",
  border: "0",
  padding: "0",
  background: "transparent",
  color: "var(--tx)",
  font: "inherit",
  fontSize: "14px",
  fontWeight: "600",
  textAlign: "left",
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "12px",
  cursor: "pointer",
};
export const lightMuted: CSSProperties = { fontWeight: "400", color: "var(--mu)" };
export const row12: CSSProperties = { display: "flex", gap: "12px" };
export const factLabelWide: CSSProperties = { flex: "0 0 42%", color: "var(--mu)" };
export const factValueFlex: CSSProperties = { margin: "0", flex: "1 1 0", minWidth: "0", overflowWrap: "anywhere" };
export const checkbox: CSSProperties = { width: "20px", height: "20px", minHeight: "20px", flex: "none", accentColor: "var(--prit)" };
