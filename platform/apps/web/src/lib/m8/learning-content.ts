import { METHOD_ARTICLE, RUNWAY_METHOD_HREF } from "./learning-context.ts";

const RUNWAY_SUBJECT = "first cash shortfall, negative cash, when did cash first turn negative, when does cash run out, cash turns negative, burn";

export type LearningDocument = {
  id: string; title: string; role: string; contract: string; scope: string;
  paragraphs: string[]; example: string; errors: string[]; limitations: string[];
  related: { label: string; href: string }[];
  /** Other words readers use for this subject. Searched, never shown. */
  subject?: string;
};
/** Published reading content about existing contracts, not an availability or authority registry. */
export const LEARNING_DOCS: LearningDocument[] = [
  { id: "runway", subject: RUNWAY_SUBJECT, title: "Read a cash-flow calculation", role: "Model builder / analyst", contract: "MDL-0007 v1.3 · browser demo graph",
    scope: "Engineering reference · fictional Atlas inputs; calculation in this tab, no server persistence.",
    paragraphs: ["Inspect the input, unit, period and source before reading a total. The demo uses USD per month over 24 periods. Enter 3 for a 3% monthly growth assumption; the calculation uses the fraction 0.03.", "Closing cash is opening cash plus inflows minus outflows. Changing an assumption marks the earlier local snapshot stale; Calculate creates a new local run. A changed-assumption case is not a forecast or a probability distribution."],
    example: "Opening 10,000 USD + receipts 1,000 USD − payments 2,500 USD = closing 8,500 USD.\nThe next period opens at 8,500 USD. This arithmetic example is not a stored GeFi run.",
    errors: ["Blank, non-finite or out-of-range input: correct the named field before calculating.", "A LOCAL-RUN ID disappears after reload: return to the builder and calculate a new run. No baseline is substituted for the lost result."],
    limitations: ["Local snapshots and read markers live in browser memory only. They are not approvals, saved projects or certificates.", "The demo does not model tax, working capital or customer-specific accounting policy. No confidence band or predictive accuracy is established."],
    related: [{ label: "Read every runway formula and input convention", href: RUNWAY_METHOD_HREF }, { label: "Open the labelled baseline example", href: "/models/builder?model=MDL-0007&run=RUN-2291" }] },
  { id: "cash-review", title: "Review and export an authorized cash result", role: "Project member / reviewer", contract: "Owner API v1 · cashflow-1-0-0",
    scope: "Engineering reference · service actions require a configured owner API, current identity and project grants.",
    paragraphs: ["Choose the project and exact returned model version in the authorized cash page. The run, manifest, receipt and verified output identify the calculation. A model edit does not rewrite the historical result or approve a new version for execution.", "Input changes use proposal, independent review and apply. Recalculate only after the operator admits the new version and its scenario policy. Reviewers approve the exact result bytes; every assigned reviewer must have a current counted approval before export."],
    example: "GET /v1/financial/cash-projects\nGET /v1/financial/cash-runs/{runId}\nGET /v1/financial/cash-runs/{runId}/artifact\nGET /v1/financial/cash-runs/{runId}/reviews/{reviewId}/export\n\nThese owner routes require authorization. An example ID, a pasted digest or a demo role grants nothing.",
    errors: ["Approval pending: ask the assigned independent reviewers to inspect the exact result, then refresh its review.", "Current version not admitted: request operator admission; do not substitute the earlier version's inputs.", "Access refused: displayed protected values are cleared. Recheck current grants; do not retry with another project's identifiers.", "Digest mismatch: withhold the result or download and re-read the owner record."],
    limitations: ["A result review is not a model evaluation, proof, privacy guarantee or deployment promotion.", "The deployed owner API must support reviewer reads under current grants as well as assignment. A missing integration must remain unavailable."],
    related: [{ label: "Open authorized cash review (current access required)", href: "/reviews/cash" }, { label: "Inspect the browser's identity and project access", href: "/workspace/access" }] },
  { id: "data", title: "Read dataset rights and federation readiness", role: "Data custodian / federation operator", contract: "DS-0102 v3 · labelled metadata examples",
    scope: "Engineering reference · metadata inspection and local drafts do not authorize a data transfer.",
    paragraphs: ["Keep event time, availability time, vintage and dataset version distinct. Inspect permitted purpose, outputs, expiry, retention and training terms. An earlier completed run does not establish permission to use the source again today.", "A metadata-compatible participant is not a connected or authorized participant. Quorum, dropout and policy readiness must be evaluated separately from a label saying participant-local storage."],
    example: "Dataset version → recorded rights → current permission check → proposed task\nMetadata match ≠ current grant ≠ a completed federation round",
    errors: ["Missing rights or current permission: show unknown/unavailable and ask the data owner; do not infer consent.", "Schema mismatch or expired terms: explain which version cannot be used and select a compatible, currently permitted version."],
    limitations: ["Never paste raw protected rows, credentials or personal data into a metadata draft.", "Joining a learning group does not grant dataset access or enroll a federation participant."],
    related: [{ label: "Inspect dataset versions and rights", href: "/data?dataset=DS-0102%403" }, { label: "Inspect labelled federation readiness", href: "/federations" }] },
  { id: "scenarios", title: "Distinguish scenarios, generated paths and forecasts", role: "Analyst / model builder", contract: "MDL-0007 v1.3 · labelled scenario examples",
    scope: "Engineering reference · a sample configuration is not an executed trained model experiment.",
    paragraphs: ["A baseline and a user-defined downside compare assumptions. Keep model version, dates, units and financing assumptions consistent so a difference has a clear explanation.", "A path fan needs the generating process, seed, distribution, population and interval definition. Seeded Monte Carlo paths are an untrained synthetic process. A percentile band is not evidence of forecast accuracy, calibration or an authorized generative study."],
    example: "Baseline growth 6% vs user-defined growth 2%\nKeep the same model version, opening balance and reporting horizon.\nLabel any generated illustration separately from the deterministic comparison.",
    errors: ["Missing or incompatible comparison run: name the missing ID and recover explicitly; do not substitute another scenario.", "Unavailable configuration or study execution: show not_run or unavailable rather than inventing a distribution."],
    limitations: ["A full model experiment remains not_run until its registered study executes.", "No recommendation, investment utility or forecast coverage follows from a visually smooth fan."],
    related: [{ label: "Open the labelled scenario comparison", href: "/scenarios?run=RUN-2291&compare=RUN-2292" }, { label: "Inspect retained experiment evidence", href: "/evaluation" }] },
  { id: "evidence", title: "Read evidence and proof scope", role: "Reviewer / data custodian", contract: "gefi.contracts.v1 · exact statement and workload scope",
    scope: "Engineering reference · supplied records, local digest checks and runtime verifier receipts are different evidence.",
    paragraphs: ["Start with the selected model version, data version, run and output. Ask what the evidence covers, who supplied it and when it was observed. A matching SHA-256 establishes matching bytes, not correctness or current permission.", "Keep numeric verification, predictive evaluation, raw-data locality, transport protection, secure aggregation, differential privacy and zero-knowledge proof separate. Unsupported, not_run, unknown and not integrated are not verified states."],
    example: "FZKML-EX-01: standalone fixed-scope example; not integrated with GeFi financial runs.\nA supplied { verified: true } field cannot authorize an action or certify an arbitrary model.",
    errors: ["Malformed or mismatched evidence: withhold the claim and clear the imported file before retrying.", "Current permission or verifier unavailable: keep that fact explicit; a recorded example cannot replace a live owner response."],
    limitations: ["The standalone lab does not prove a cash-flow, DCF or arbitrary classifier workload.", "An approved result review does not turn proof or privacy not_run into a successful verification."],
    related: [{ label: "Open the specialist evidence inspector", href: "/evidence" }, { label: "Read public privacy scope", href: "/privacy" }] },
  { id: "release", title: "Prepare a review and read a release decision", role: "Reviewer / operator", contract: "Labelled review/release examples · current service authority required",
    scope: "Engineering reference · a local draft and a recorded decision are separate objects.",
    paragraphs: ["A review packet needs exact model, input, run, output and evidence identities, findings and scoped decisions. A local task or review draft is unsubmitted until an authorized service records it.", "Inspect release and rollback identities, reasons and execution observations independently from job history. A successful job or a green numerical check alone does not authorize a release or a rollback."],
    example: "Draft → current authority check → recorded decision → release execution evidence\nNo step can be inferred from a sample badge or an unsubmitted draft.",
    errors: ["Missing authority, required evidence or current policy: leave the action unavailable and show the missing criterion.", "A failed or superseded attempt stays in history; it must not be replaced by the latest success."],
    limitations: ["Example controls do not send messages, change membership or deploy software.", "Research and paper outputs must remain labelled; they are not trading or funding instructions."],
    related: [{ label: "Inspect the labelled review packet", href: "/reviews" }, { label: "Inspect release and job views", href: "/deployments" }] },
];

export type PublishedMethod = Readonly<{ title: string; kind: "Method" | "Research method"; appliesTo: string; href: string; description: string; subject?: string }>;

/** Every page under /resources/methods, titled as the page is. Being listed does not make a model runnable. */
export const PUBLISHED_METHODS: readonly PublishedMethod[] = [
  { title: "How the runway calculation works", kind: "Method", appliesTo: "Cash-flow & runway · MDL-0007 v1.3", href: METHOD_ARTICLE,
    description: "The deterministic monthly cash calculation, step by step, with its formulas and checks.", subject: RUNWAY_SUBJECT },
  { title: "How to evaluate a credit default model", kind: "Research method", appliesTo: "Credit Oracle · GF-M06 · sample only", href: "/resources/methods/credit-oracle",
    description: "12-month default probability, synthetic calibration results, scorecard, test design and what is not validated for lending." },
  { title: "How a merger changes earnings per share", kind: "Research method", appliesTo: "Accretion / Dilution · GF-M22 · research specification", href: "/resources/methods/accretion-dilution",
    description: "EPS, acquisition consideration, interest, purchase accounting, synergies, financing mix and closing date." },
  { title: "Researching market tops, bottoms and reversals", kind: "Research method", appliesTo: "Reversal Detector · GF-M54 · research specification", href: "/resources/methods/reversal-detector",
    description: "Event definitions, leakage controls, directional-change and regime research, and the evidence needed before predictive claims." },
  { title: "Portfolio Optimiser: research & validation", kind: "Research method", appliesTo: "Portfolio Optimiser · GF-M02 · synthetic data only", href: "/resources/methods/portfolio-optimiser",
    description: "Minimum-variance portfolio method, synthetic held-out results and implementation limits." },
  { title: "Real Options Valuation: pricing managerial flexibility", kind: "Research method", appliesTo: "Real Options Valuation · GF-M20 · research specification", href: "/resources/methods/real-options-valuation",
    description: "Binomial pricing, risk-neutral assumptions, exercise policies, numerical evidence and model limitations." },
  { title: "From trading signals to constrained portfolio proposals", kind: "Research method", appliesTo: "Strategy Construction Engine · GF-M75 · research specification", href: "/resources/methods/strategy-construction-engine",
    description: "Position sizing, portfolio risk, transaction costs, exposure limits and validation." },
];

/** Search words without the punctuation around them, so a typed question ("…negative?") finds what its words find. */
export function searchTerms(query: string) {
  return query.toLowerCase().split(/\s+/).filter(Boolean)
    .map(word => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "") || word);
}

export function searchPublishedMethods(query: string) {
  const terms = searchTerms(query);
  return PUBLISHED_METHODS.filter(method => {
    const haystack = [method.title, method.kind, method.appliesTo, method.description, method.subject ?? ""].join(" ").toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

export function searchLearningDocs(query: string) {
  const terms = searchTerms(query);
  return LEARNING_DOCS.filter(doc => {
    const haystack = [doc.title, doc.role, doc.contract, doc.scope, doc.subject ?? "", ...doc.paragraphs, ...doc.errors, ...doc.limitations].join(" ").toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

export type LearningEvent = { id: string; title: string; startsAt: string; endsAt: string; state: "scheduled" | "cancelled" | "recording"; note: string };
/** Labelled event examples, not a real programme, speaker list or booking service. */
export const LEARNING_EVENTS: LearningEvent[] = [
  { id: "scheduled", title: "Evaluating a model out of time", startsAt: "2026-12-10T15:00:00Z", endsAt: "2026-12-10T16:00:00Z", state: "scheduled", note: "Illustrative schedule only. No event registration or speaker is confirmed." },
  { id: "closed", title: "Reading a scenario comparison", startsAt: "2026-11-19T15:00:00Z", endsAt: "2026-11-19T16:00:00Z", state: "scheduled", note: "Historical example. Registration is closed; no recording has been supplied." },
  { id: "cancelled", title: "Dataset rights clinic", startsAt: "2026-12-12T15:00:00Z", endsAt: "2026-12-12T16:00:00Z", state: "cancelled", note: "Cancelled example. No joining or registration action is offered." },
  { id: "recording", title: "Platform tour", startsAt: "2025-06-12T14:00:00Z", endsAt: "2025-06-12T15:00:00Z", state: "recording", note: "Recording-state example. No media file is attached; a recording cannot be played here." },
];
export function learningEventState(event: LearningEvent, now: number) {
  if (event.state === "cancelled") return "Cancelled";
  if (event.state === "recording") return "Recording unavailable";
  if (!Number.isFinite(now) || !Number.isFinite(Date.parse(event.startsAt)) || !Number.isFinite(Date.parse(event.endsAt)) || Date.parse(event.endsAt) <= Date.parse(event.startsAt)) return "Schedule unavailable";
  if (now >= Date.parse(event.endsAt)) return "Registration closed";
  if (now >= Date.parse(event.startsAt)) return "In progress · example";
  return "Upcoming · example";
}
export function learningEventTime(instant: string, zone: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(new Date(instant));
}
