/**
 * Evidence chips, the model page's evidence list and the evidence-labels legend (#1280 PR 1, #1259 G11-S01/S03/S04).
 *
 * Written with createElement in a .ts file so the page tests can render the exact markup the pages serve
 * (`react-dom/server`) without a JSX build step. Every printed word comes from `lib/site/model-evidence.ts`, which reads
 * the model evidence register and the #1289 contract; this file adds layout only.
 *
 * Rules: every chip prints its label and a date and links to the legend; chips of every tone have the same size and
 * weight; tones differ in icon, border style and colour as well as text, so no state relies on colour alone.
 */
import { createElement as h, type CSSProperties, type ReactNode } from "react";
import { MODEL_DISPLAY_LABELS, MODEL_LABEL_DECISION, STATUS_MAPPINGS, statusMapping } from "@gefi/schemas";
import {
  CHIP_TONES, LEGEND_PATH, MODEL_EVIDENCE_REGISTER, MODEL_LABEL_NOTES, REGISTER_PATH, REGISTER_STUDY_STATES, anchorFor,
  modelEvidenceFor, toneForModelLabel, type ChipTone, type EvidenceChip, type ModelEvidence,
} from "../../lib/site/model-evidence.ts";

/** Shared by every chip: size and weight never depend on the outcome. */
export const CHIP_BASE: CSSProperties = {
  display: "inline-flex", alignItems: "flex-start", gap: 6, minHeight: 26, padding: "3px 10px",
  borderRadius: 13, borderWidth: 1, fontSize: 13, fontWeight: 600, lineHeight: 1.4, textDecoration: "none",
};

type ToneStyle = { icon: string; border: CSSProperties["borderStyle"]; color: string; background: string; drawn: string };
/** Icon path (16px grid), border style and colours for each tone. `drawn` describes it in words for the legend. */
export const TONE_STYLE: Readonly<Record<ChipTone, ToneStyle>> = Object.freeze({
  passed: { icon: "M3 8.5l3 3 7-7", border: "solid", color: "var(--ok)", background: "var(--oks)", drawn: "tick, solid border" },
  failed: { icon: "M4 4l8 8M12 4l-8 8", border: "solid", color: "var(--bad)", background: "var(--bads)", drawn: "cross, solid border" },
  inconclusive: { icon: "M6 6a2 2 0 1 1 3 1.7c-.6.4-1 .8-1 1.6v.4M8 11.8v.1", border: "dashed", color: "var(--wa)", background: "var(--was)", drawn: "question mark, dashed border" },
  blocked: { icon: "M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM3.6 12.4l8.8-8.8", border: "solid", color: "var(--wa)", background: "#fff", drawn: "barred circle, solid border, white fill" },
  not_run: { icon: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z", border: "dashed", color: "var(--neu)", background: "var(--neus)", drawn: "open circle, dashed border" },
  absent: { icon: "M4 8h8", border: "dotted", color: "var(--pmu)", background: "#fff", drawn: "dash, dotted border" },
  unavailable: { icon: "M2.5 2.5l11 11M5 3.6A5.5 5.5 0 0 1 13.5 8M12.4 11.4A5.5 5.5 0 0 1 3.6 5", border: "dashed", color: "var(--neu)",
    background: "repeating-linear-gradient(135deg, var(--neus) 0 5px, #fff 5px 10px)", drawn: "broken circle, dashed border, striped fill" },
});

const icon = (tone: ChipTone) => h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6,
  strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true, style: { flex: "none", marginTop: 2 } }, h("path", { d: TONE_STYLE[tone].icon }));

export function chipStyle(tone: ChipTone): CSSProperties {
  const t = TONE_STYLE[tone];
  return { ...CHIP_BASE, borderStyle: t.border, borderColor: "currentColor", color: t.color, background: t.background };
}

/** One chip: icon, optional axis name, the label, the date; a link to the label's legend entry. */
export function EvidenceChipLink({ chip, axis }: { chip: EvidenceChip; axis?: string }) {
  return h("a", { href: chip.href, "data-evidence-chip": chip.tone, style: chipStyle(chip.tone) },
    icon(chip.tone),
    h("span", { style: { minWidth: 0, overflowWrap: "break-word" } },
      axis ? h("span", null, `${axis}:`) : null, axis ? " " : null,
      h("span", { "data-chip-label": true }, chip.label), " ",
      h("span", { "data-chip-date": true }, `· ${chip.date}`)));
}

const CARD: CSSProperties = { background: "var(--pcard)", border: "1px solid var(--pln)", borderRadius: 12, padding: 18, minWidth: 0 };
const GRID: CSSProperties = { display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fill, minmax(16rem, 1fr))", marginTop: 16 };

/** A link on its own line, at least 44px high. */
const TARGET: CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 44 };

/** Header rows for each experiment-versus-study disagreement: both outcomes side by side, the direction named. */
export function ModelEvidencePairs({ evidence }: { evidence: ModelEvidence }) {
  if (!evidence.pairs.length) return null;
  return h("div", { "data-evidence-pairs": true, style: { marginTop: 14, display: "grid", gap: 10, maxWidth: 820 } },
    ...evidence.pairs.map((pair) => h("div", { key: pair.studyId, "data-evidence-pair": pair.direction, className: "prov wa", style: { display: "block" } },
      h("p", { className: "sm b", style: { margin: 0 } }, "Experiment and study disagree"),
      h("div", { style: { display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(14rem, 1fr))", marginTop: 8 } },
        h("div", { "data-pair-side": "experiment" }, h("p", { className: "xs mu", style: { margin: "0 0 4px" } }, `Experiment ${evidence.experimentId}`),
          h(EvidenceChipLink, { chip: pair.experiment })),
        h("div", { "data-pair-side": "study" }, h("p", { className: "xs mu", style: { margin: "0 0 4px" } }, `Study ${pair.studyId}`),
          h(EvidenceChipLink, { chip: pair.study }))),
      h("p", { className: "xs", style: { margin: "8px 0 0" } }, pair.sentence, " Direction recorded in the register: ",
        h("code", { className: "mono" }, pair.direction), "."))));
}

/** The evidence list: every experiment, reference study and registered study, each its own card of the same size. */
export function ModelEvidenceSection({ evidence }: { evidence: ModelEvidence }) {
  return h("section", { className: "sec", "aria-labelledby": "evidence", "data-model-evidence": evidence.slug },
    h("div", { className: "wrap" },
      h("h2", { id: "evidence", className: "h3" }, "Recorded evidence"),
      h("p", { className: "sm mu", style: { marginTop: 8, maxWidth: 820 } },
        "Read from the model evidence register (", h("code", { className: "mono" }, MODEL_EVIDENCE_REGISTER.view), "), ",
        h("a", { href: `https://github.com/GenerativeFinance/gefi/blob/main/${REGISTER_PATH}` }, REGISTER_PATH), ". ",
        h("a", { href: LEGEND_PATH }, "What these labels mean"), "."),
      h("p", { className: "sm mu", "data-register-currency": true, style: { marginTop: 8, maxWidth: 820 } },
        "This page shows the register from its last build. A result added since then appears after the next build."),
      evidence.card ? h("p", { className: "sm", "data-model-card": evidence.card.version, style: { marginTop: 8, maxWidth: 820 } },
        h("a", { href: evidence.card.href, style: TARGET }, `Model card for ${evidence.card.version}: intended use, prohibited use, limits and recorded evidence`)) : null,
      evidence.items.length === 0
        ? h("p", { style: { marginTop: 12 } }, h(EvidenceChipLink, { chip: evidence.headline }))
        : h("ul", { role: "list", style: { ...GRID, listStyle: "none", padding: 0 } },
          ...evidence.items.map((item) => h("li", { key: `${item.kind}:${item.id}`, "data-evidence-item": item.kind, style: CARD },
            h("p", { className: "xs mu", style: { margin: 0 } }, item.kindLabel),
            h("p", { className: "sm b mono", style: { margin: "4px 0 10px", overflowWrap: "anywhere" } }, item.id),
            h(EvidenceChipLink, { chip: item.chip }),
            h("p", { className: "sm", style: { margin: "10px 0 0" } }, item.meaning),
            h("ul", { className: "xs mu", style: { margin: "8px 0 0", paddingLeft: 18, overflowWrap: "anywhere" } },
              ...item.facts.map((fact) => h("li", { key: fact }, fact))),
            h("p", { className: "xs", style: { margin: "8px 0 0", overflowWrap: "anywhere" } }, "Record: ", h("a", { href: item.record.href }, item.record.label)),
            item.result ? h("p", { className: "sm", "data-evidence-result": true, style: { margin: "4px 0 0", overflowWrap: "anywhere" } },
              h("a", { href: item.result.href, style: TARGET }, item.result.label)) : null))),
      h("p", { className: "xs mu", style: { marginTop: 14, maxWidth: 820 } },
        `The owner chose this closed list of labels (${MODEL_LABEL_DECISION.state}, #${MODEL_LABEL_DECISION.issue} part ${MODEL_LABEL_DECISION.part}).`)));
}

/* ---------------------------------------------------------------------------------------------- */
/* Legend                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

/** A sample label for each tone, taken from the contract, and what the tone means. */
const TONE_SAMPLE: Readonly<Record<ChipTone, { label: string; meaning: string }>> = Object.freeze({
  passed: statusMapping("outcome", "passed"), failed: statusMapping("outcome", "failed"),
  inconclusive: statusMapping("outcome", "inconclusive"), blocked: statusMapping("outcome", "blocked"),
  not_run: statusMapping("outcome", "not_run"),
  absent: { label: "No admitted evidence", meaning: "Nothing is recorded for this item." },
  unavailable: { label: "Evidence not loaded", meaning: "Something is recorded but could not be read here, so nothing is assumed." },
});

/** Meaning of a model display label: the contract row with the same label (evidence state first), else its note. */
export function modelLabelMeaning(label: (typeof MODEL_DISPLAY_LABELS)[number]): string {
  const row = STATUS_MAPPINGS.find((m) => m.vocabulary === "ci_evidence_state" && m.label === label)
    ?? STATUS_MAPPINGS.find((m) => m.vocabulary === "catalogue_availability" && m.label === label);
  const meaning = row?.meaning ?? MODEL_LABEL_NOTES[label];
  if (!meaning) throw new Error(`model label without a meaning: ${label}`);
  return meaning;
}

const sampleChip = (label: string, tone: ChipTone, anchor: string): EvidenceChip => ({ label, tone, href: `${LEGEND_PATH}#${anchor}`, date: "date as recorded" });

function table(caption: string, head: string[], rows: ReactNode[][], ids: string[]) {
  return h("div", { className: "tw", role: "region", "aria-label": caption, tabIndex: 0, style: { marginTop: 14 } },
    // A minimum width keeps chips and words whole; on narrow screens the labelled region scrolls sideways instead.
    h("table", { className: "tbl", style: { minWidth: "46rem" } },
      h("caption", { className: "sm mu", style: { textAlign: "left", padding: "10px 16px" } }, caption),
      h("thead", null, h("tr", null, ...head.map((c) => h("th", { key: c, scope: "col" }, c)))),
      h("tbody", null, ...rows.map((cells, i) => h("tr", { key: ids[i], id: ids[i], tabIndex: -1, className: "legend-row" },
        ...cells.map((c, j) => h("td", { key: j, style: j === 0 ? { minWidth: "13rem" } : undefined }, c,
          // Shown by site.css only on the row a chip opened (:target), so it needs no script.
          j === 0 ? h("span", { className: "legend-followed" }, "The label you followed") : null)))))));
}

/** The legend page body: every #1289 display label with its meaning, generated from the contract. */
export function EvidenceLegend() {
  const counts = new Map<string, number>();
  for (const row of MODEL_EVIDENCE_REGISTER.models) {
    const label = modelEvidenceFor(row.slug).headline.label;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return h("div", { "data-evidence-legend": true },
    h("section", { "aria-labelledby": "model-labels" },
      h("h2", { id: "model-labels", className: "h3" }, "Model evidence labels"),
      h("p", { className: "sm mu", style: { marginTop: 8, maxWidth: 820 } },
        "The chip in a model page header. It is derived from the model's row in the evidence register; ",
        `the owner chose this closed list (${MODEL_LABEL_DECISION.state}, #${MODEL_LABEL_DECISION.issue} part ${MODEL_LABEL_DECISION.part}).`),
      table("Model evidence labels, their meaning and how many register rows carry each",
        ["Label", "Meaning", "Register rows"],
        MODEL_DISPLAY_LABELS.map((label) => [h(EvidenceChipLink, { chip: sampleChip(label, toneForModelLabel(label), anchorFor("model", label)) }),
          modelLabelMeaning(label), String(counts.get(label) ?? 0)]),
        MODEL_DISPLAY_LABELS.map((label) => anchorFor("model", label)))),

    h("section", { "aria-labelledby": "chip-tones", style: { marginTop: 40 } },
      h("h2", { id: "chip-tones", className: "h3" }, "How a chip is drawn"),
      h("p", { className: "sm mu", style: { marginTop: 8, maxWidth: 820 } },
        "Every chip prints its label and a date and links here. Chips have one size and weight; the icon and border differ by state, so colour is never the only difference."),
      table("Chip states, how each is drawn and what it means", ["State", "Drawn as", "Meaning"],
        CHIP_TONES.map((tone) => [h(EvidenceChipLink, { chip: sampleChip(TONE_SAMPLE[tone].label, tone, anchorFor("tone", tone)) }), TONE_STYLE[tone].drawn, TONE_SAMPLE[tone].meaning]),
        CHIP_TONES.map((tone) => anchorFor("tone", tone)))),

    h("section", { "aria-labelledby": "all-values", style: { marginTop: 40 } },
      h("h2", { id: "all-values", className: "h3" }, "Every status value and its label"),
      h("p", { className: "sm mu", style: { marginTop: 8, maxWidth: 820 } },
        "One printed label for each value of each status vocabulary. The axis keeps availability, lifecycle, activation, capability, gate and evidence apart; an implemented gate's label also names its scope."),
      table("Status values by vocabulary, with axis, outcome, label and meaning", ["Vocabulary", "Value", "Axis", "Outcome", "Label", "Meaning"],
        STATUS_MAPPINGS.map((m) => [h("code", { className: "mono" }, m.vocabulary), h("code", { className: "mono" }, m.value), m.axis,
          h("code", { className: "mono" }, m.outcome), h("b", null, m.label), m.meaning]),
        STATUS_MAPPINGS.map((m) => anchorFor("row", m.vocabulary, m.value)))),

    h("section", { "aria-labelledby": "study-states", style: { marginTop: 40 } },
      h("h2", { id: "study-states", className: "h3" }, "Registered study states"),
      h("p", { className: "sm mu", style: { marginTop: 8, maxWidth: 820 } },
        "States the evidence register records for a registered study when no outcome was read. They are not outcomes: none means passed or not run."),
      table("Registered study states and their meaning", ["Label", "Register value", "Meaning"],
        Object.entries(REGISTER_STUDY_STATES).map(([state, s]) => [h(EvidenceChipLink, { chip: sampleChip(s.label, s.tone, anchorFor("study", state)) }),
          h("code", { className: "mono" }, state), s.meaning]),
        Object.keys(REGISTER_STUDY_STATES).map((state) => anchorFor("study", state)))));
}
