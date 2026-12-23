/**
 * The analysis a reader left when they opened help (#111).
 *
 * The origin travels in the URL so the guide, the worked example and the way back all name the
 * same run, comparison and page. The runs themselves are session-only browser memory, so an
 * origin can outlive its run (refresh, new tab): callers must check that it still exists.
 */
export const JOURNEY_VIEWS = {
  builder: { path: "/models/builder", label: "Assumptions & graph" },
  scenarios: { path: "/scenarios", label: "Scenarios" },
  evaluation: { path: "/evaluation", label: "Evaluation" },
  reviews: { path: "/reviews", label: "Review packet" },
  governance: { path: "/governance", label: "Governance" },
  reports: { path: "/reports", label: "Reports" },
} as const;
export type JourneyView = keyof typeof JOURNEY_VIEWS;

export const METRIC_HELP = {
  closing: {
    label: "Closing cash · Dec 2028",
    node: "O-01 = D-05(24)",
    answer:
      "Closing cash is the end-of-month cash in period 24 (Dec 2028). Each month, cash = prior cash + revenue × gross margin − operating expenses, starting from opening cash A-01.",
    anchor: "m1",
  },
  runway: {
    label: "Runway · full non-negative months",
    node: "O-02 = number of full months before the first D-05(t) < 0",
    answer:
      "Runway counts the full months before the first negative month-end cash balance. Zero itself does not end runway. A later recovery leaves the first shortfall date and runway count unchanged. 24+ means no shortfall inside the 24-month horizon.",
    anchor: "m2",
  },
  reconciliation: {
    label: "C-01 reconciliation",
    node: "C-01: D-05(24) = A-01 + Σ D-04",
    answer:
      "C-01 checks that opening cash plus the sum of the 24 monthly net cash flows equals closing cash, within USD 0.50. It is an arithmetic check of this run, not a forecast-quality or proof claim.",
    anchor: "m3",
  },
} as const;
export type Metric = keyof typeof METRIC_HELP;

/** The fixed worked example the runway guide teaches with. It is a demo fixture, never the reader's run. */
export const WORKED_EXAMPLE = {
  runId: "RUN-2291",
  compareId: "RUN-2292",
  modelId: "MDL-0007",
  modelVersion: "1.3",
  label: "Baseline demo fixture RUN-2291 (compared with downside RUN-2292)",
  inputConvention: "Rates are entered as percentages: 3 means 3% per month and is calculated as 0.03.",
} as const;

export const METHOD_ARTICLE = "/resources/methods/runway-calculation";

export const RUNWAY_METHOD_SECTION = "mdl-0007-v1-3";
export const RUNWAY_METHOD_HREF = `${METHOD_ARTICLE}#${RUNWAY_METHOD_SECTION}`;

/** A catalogue model or another revision needs its own reviewed method. */
export function runwayMethodHref(
  identity: Readonly<{ modelId: string; modelVersion: string }>,
  metric?: Metric,
): string | undefined {
  if (identity.modelId !== WORKED_EXAMPLE.modelId || identity.modelVersion !== WORKED_EXAMPLE.modelVersion)
    return undefined;
  return metric ? `${RUNWAY_METHOD_HREF}-${METRIC_HELP[metric].anchor}` : RUNWAY_METHOD_HREF;
}

export type LearningOrigin = Readonly<{
  run: string;
  compare?: string;
  view: JourneyView;
  metric?: Metric;
}>;

const RUN_ID = /^(RUN-\d{4}|LOCAL-RUN-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

type Params = Record<string, string | string[] | undefined> | URLSearchParams;
function read(params: Params, key: string) {
  const value = params instanceof URLSearchParams ? params.get(key) ?? undefined : params[key];
  return typeof value === "string" ? value : undefined;
}

/** A well-formed origin, or undefined. Unknown views, metrics or malformed run IDs are ignored, not guessed. */
export function parseLearningOrigin(params: Params): LearningOrigin | undefined {
  const run = read(params, "from-run");
  const view = read(params, "from-view");
  if (!run || !RUN_ID.test(run) || !view || !(view in JOURNEY_VIEWS)) return undefined;
  const compare = read(params, "from-compare");
  const metric = read(params, "metric");
  return Object.freeze({
    run,
    view: view as JourneyView,
    ...(compare && RUN_ID.test(compare) && compare !== run ? { compare } : {}),
    ...(metric && metric in METRIC_HELP ? { metric: metric as Metric } : {}),
  });
}

export function originParams(origin: LearningOrigin) {
  const query = new URLSearchParams({ "from-run": origin.run, "from-view": origin.view });
  if (origin.compare) query.set("from-compare", origin.compare);
  if (origin.metric) query.set("metric", origin.metric);
  return query;
}

function journey(view: JourneyView, run: string, compare?: string) {
  const query = new URLSearchParams({ model: "MDL-0007", source: "demo", run });
  if (compare) query.set("compare", compare);
  return { path: JOURNEY_VIEWS[view].path, query };
}

/** Help for a metric (or the guide in general) that remembers where the reader came from. */
export function helpHref(origin: LearningOrigin) {
  return `/learn?guide=runway&${originParams(origin)}`;
}

/** The reader's own run and comparison, on the page they left. */
export function returnHref(origin: LearningOrigin) {
  const { path, query } = journey(origin.view, origin.run, origin.compare);
  return `${path}?${query}`;
}

/** The worked example, opened deliberately; it carries the origin so the reader can get back. */
export function exampleHref(origin?: LearningOrigin) {
  const { path, query } = journey("builder", WORKED_EXAMPLE.runId, WORKED_EXAMPLE.compareId);
  if (origin && origin.run !== WORKED_EXAMPLE.runId)
    for (const [key, value] of originParams(origin)) query.set(key, value);
  return `${path}?${query}`;
}

export function describeOrigin(origin: LearningOrigin) {
  return `${origin.run}${origin.compare ? ` compared with ${origin.compare}` : ""} · ${JOURNEY_VIEWS[origin.view].label}`;
}

/**
 * Whether the origin can still be reopened from this browser session.
 * "available": run (and comparison, if any) exist. "comparison_lost": the run exists but its comparison
 * does not. "run_lost": the run itself is gone; nothing was substituted.
 */
export function originStatus(origin: LearningOrigin, runIds: readonly string[]) {
  if (!runIds.includes(origin.run)) return "run_lost" as const;
  if (origin.compare && !runIds.includes(origin.compare)) return "comparison_lost" as const;
  return "available" as const;
}
