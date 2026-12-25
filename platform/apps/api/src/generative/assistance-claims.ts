// #1574: what a language model's answer may say. It is checked against the cited facts, never trusted. Figures are
// compared as exact decimals, prose may name a figure only through a placeholder, and any other shape is refused whole.
import { z } from "zod";
import { canonical } from "@gefi/schemas/domain/common";
import { Period, sameQuantity, type Fact, type GroundedSource } from "./grounding.js";

export type EvidenceSource = Pick<GroundedSource, "sourceId" | "payload" | "fingerprint">;
type FactValue = z.infer<typeof Fact>;
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const Ref = z.strictObject({ sourceId: id, factId: id });
const ValueClaim = z.strictObject({ kind: z.literal("value"), cite: Ref, value: z.string().max(128), unit: id, currency: z.string().nullable(),
  period: Period, basis: z.enum(["historical", "forecast", "scenario", "requirement"]) });
const ComparisonClaim = z.strictObject({ kind: z.literal("comparison"), left: Ref, relation: z.enum(["below", "equal", "above"]), right: Ref });
const ProseClaim = z.strictObject({ kind: z.literal("prose"), text: z.string().min(1).max(2048), cites: z.array(Ref).min(1).max(16) });
/** Either claims or an abstention. A request to do something has no field to go in. */
export const AssistantAnswer = z.union([
  z.strictObject({ status: z.literal("answered"), claims: z.array(z.discriminatedUnion("kind", [ValueClaim, ComparisonClaim, ProseClaim])).min(1).max(64) }),
  z.strictObject({ status: z.literal("abstained"), reason: z.enum(["evidence_missing", "evidence_conflicting", "outside_scope"]) }),
]);

export type AnswerCheck = { status: "supported"; statements: string[] } | { status: "abstained"; reason: string } | { status: "refused"; reason: string };

/** Exact comparison of two decimal strings: 4.48 is below 4.49 and equals 4.480. */
export function compareDecimals(left: string, right: string): -1 | 0 | 1 {
  const places = Math.max(...[left, right].map(value => value.split(".")[1]?.length ?? 0));
  const scaled = (value: string) => { const [whole, fraction = ""] = value.split("."); return BigInt(whole + fraction.padEnd(places, "0")); };
  const [a, b] = [scaled(left), scaled(right)];
  return a < b ? -1 : a > b ? 1 : 0;
}

const DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
// Any script's digits and number signs, and English number words: a figure in prose must be a placeholder.
const FIGURE = /\p{N}|[%‰]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundreds?|thousands?|(?:m|b|tr)illions?|half|halved|doubled?|tripled?|twice|quarters?|percent|dozens?)\b/iu;
const LINK = /[a-z][a-z0-9+.-]*:\/\/|www\.|\]\(|<[^>]*>|data:|mailto:/i;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u;
const PLACEHOLDER = /\{\{([A-Za-z0-9_-]{1,128})\/([A-Za-z0-9_-]{1,128})\}\}/g;
// Only these may stand beside a placeholder. A list of what may not could never name every scale, bracket and language.
const FITS_BEFORE = /(?:^|[,;:.]\s+|(?:^|\s)(?:is|was|are|were|be|of|at|to|by|from|than|and|or|with|against|between|see)\s+)$/iu;
const FITS_AFTER = /^(?:$|[,;:.](?=\s|$)|\s+(?:is|was|are|were|may|and|or|but|in|at|on|as|for|from|to|with|against|which|that|than|before|after|because|while)(?=[\s,;:.]|$))/iu;
// Words that state a figure's scale, currency or period. The figure carries its own, so prose never gives them.
const SCALE = /\b(?:mm|mn|mio|bn|tn|mrd|bps?|basis points?|pips?|grand|lakhs?|crores?|tenths?|hundredths?|thousandths?|(?:m|b|tr)illionths?)\b/iu;
const CURRENCY_NAME = /\p{Sc}|\b(?:dollars?|euros?|pounds?|sterling|yen|francs?|yuan|renminbi|rupees?|pesos?|cents?|pence)\b/iu;
const CURRENCY_CODES = new Set(Intl.supportedValuesOf("currency"));
const PERIOD_WORD = /\b(?:january|february|march|april|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|yesterday|today|tomorrow|ytd|annual(?:ly|i[sz]ed)?|yearly|monthly|weekly|daily|quarterly|(?:last|next|previous|prior|coming|earlier|later|per|a|each|every)[ -](?:day|week|month|quarter|year|period)s?)\b/iu;
const MAY = /\S\s+May\b/u;
// Words that turn a figure's sign round. Allowed only when the cited figure is itself named that way, such as `net_loss`.
const SIGN_WORD = /\b(?:minus|negative|less|loss|losses|lost|deficit|shortfall|overdrawn|overdraft|owed|owes|owing|fell|falls?|fallen|falling|drop(?:s|ped)?|declined?|declines|declining|decreased?|decreases|decreasing|down|rose|rises?|risen|rising|grew|grows?|gain(?:s|ed)?|increased?|increases|increasing|up)\b/giu;

class Unsupported extends Error {}
const refuse = (reason: string): never => { throw new Unsupported(reason); };

/**
 * Check an answer against current evidence. `retrieved` holds the fingerprints the model was shown. Two sources that
 * disagree stop the answer, except where the question is why two runs differ (`between_sources`).
 */
export function checkAnswer(raw: unknown, sources: readonly EvidenceSource[], retrieved: Readonly<Record<string, string>>,
  mayDiffer: "nowhere" | "between_sources" = "nowhere"): AnswerCheck {
  const parsed = AssistantAnswer.safeParse(raw);
  if (!parsed.success) return { status: "refused", reason: "answer_shape_not_permitted" };
  if (parsed.data.status === "abstained") return { status: "abstained", reason: parsed.data.reason };

  const resolve = (ref: z.infer<typeof Ref>) => {
    const source = sources.find(row => row.sourceId === ref.sourceId), fact = source?.payload.facts.find(row => row.id === ref.factId);
    if (!source || !fact) return refuse("citation_not_found");
    if (!Object.hasOwn(retrieved, ref.sourceId) || retrieved[ref.sourceId] !== source.fingerprint) return refuse("source_changed");
    if (fact.value === null) return refuse("evidence_missing");
    const conflict = sources.some(other => (other === source || mayDiffer === "nowhere") && canonical(other.payload.period) === canonical(source.payload.period) && other.payload.facts.some(row =>
      row !== fact && row.metric === fact.metric && row.unit === fact.unit && row.currency === fact.currency && row.basis === fact.basis &&
      sameQuantity(row, fact) && row.value !== null && compareDecimals(row.value, fact.value!) !== 0));
    if (conflict) return refuse("sources_conflict");
    return { source, fact: fact as FactValue & { value: string } };
  };
  // A forecast or scenario figure says so wherever it is shown, or it would read as a reported one.
  const shown = (fact: FactValue) => `${fact.value} ${fact.unit}${fact.basis === "forecast" || fact.basis === "scenario" ? ` [${fact.basis}]` : ""}`;
  try {
    const statements = parsed.data.claims.map(claim => {
      if (claim.kind === "value") {
        const { source, fact } = resolve(claim.cite);
        if (claim.unit !== fact.unit || claim.currency !== fact.currency) refuse("unit_mismatch");
        if (canonical(claim.period) !== canonical(source.payload.period)) refuse("period_mismatch");
        if (claim.basis !== fact.basis) refuse("basis_mismatch");
        // Same digits, not just the same number: a rounded or reformatted figure is a changed figure.
        if (!DECIMAL.test(claim.value) || claim.value !== fact.value) refuse("value_altered");
        return `${fact.metric}: ${fact.value} ${fact.unit} (${fact.basis})`;
      }
      if (claim.kind === "comparison") {
        const left = resolve(claim.left), right = resolve(claim.right);
        if (left.fact.unit !== right.fact.unit || left.fact.currency !== right.fact.currency || canonical(left.source.payload.period) !== canonical(right.source.payload.period)) refuse("not_comparable");
        if ((["below", "equal", "above"] as const)[compareDecimals(left.fact.value, right.fact.value) + 1] !== claim.relation) refuse("comparison_false");
        return `${left.fact.metric} (${shown(left.fact)}) is ${claim.relation === "equal" ? "equal to" : claim.relation} ${right.fact.metric} (${shown(right.fact)})`;
      }
      if (HIDDEN.test(claim.text)) refuse("hidden_characters");
      if (LINK.test(claim.text)) refuse("external_reference");
      const cited = new Set(claim.cites.map(ref => `${ref.sourceId}/${ref.factId}`)), used = new Set([...claim.text.matchAll(PLACEHOLDER)].map(match => `${match[1]}/${match[2]}`));
      if (FIGURE.test(claim.text.replace(PLACEHOLDER, " "))) refuse("uncited_figure");
      const prose = claim.text.replace(PLACEHOLDER, " ");
      if (SCALE.test(prose) || CURRENCY_NAME.test(prose) || (prose.match(/\b[A-Z]{3}\b/g) ?? []).some(code => CURRENCY_CODES.has(code)) || PERIOD_WORD.test(prose) || MAY.test(prose)) refuse("figure_altered");
      for (const match of claim.text.matchAll(PLACEHOLDER)) {
        if (!FITS_BEFORE.test(claim.text.slice(0, match.index)) || !FITS_AFTER.test(claim.text.slice(match.index + match[0].length))) refuse("figure_altered");
      }
      if (cited.size !== used.size || [...used].some(key => !cited.has(key))) refuse("citation_not_used");
      const facts = claim.cites.map(resolve), named = new Set(facts.flatMap(({ fact }) => fact.metric.toLowerCase().split(/[_-]/)));
      if ((prose.match(SIGN_WORD) ?? []).some(word => !named.has(word.toLowerCase()))) refuse("figure_altered");
      // Figures of different periods in one sentence each show their own.
      const periods = new Set(facts.map(({ source }) => canonical(source.payload.period))).size > 1;
      return claim.text.replace(PLACEHOLDER, (_, sourceId: string, factId: string) => {
        const { source, fact } = resolve({ sourceId, factId });
        return shown(fact) + (periods ? ` [${source.payload.period.start} to ${source.payload.period.end}]` : "");
      });
    });
    return { status: "supported", statements };
  } catch (error) {
    if (error instanceof Unsupported) return { status: "refused", reason: error.message };
    throw error;
  }
}
