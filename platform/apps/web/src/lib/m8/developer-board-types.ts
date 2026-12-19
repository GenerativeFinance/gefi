// G05 · Developer work (#94): types and routes for the board, safe to import in client components.
// The board's copy lives in developer-board.json (copied from platform/docs/design/g01-g10/data/g05.json,
// without the spec-only reuse, note, keyboard and narrow-width notes). Every record in it is a demo fixture.

export type Tone = "ok" | "warn" | "bad" | "info" | "wait" | "off";
export type Pair = [string, string];

export interface RowAction { act: string; to: ScreenKey; st?: string; ctx?: string; alias?: string }
export type Row = (string | RowAction)[];

export interface BoardCard {
  title: string; tag: string; tone: Tone; rows: Pair[];
  act?: string; to?: ScreenKey; st?: string; ctx?: string;
  /** A card without a destination: the sentence says why there is no control. */
  off?: string;
}

export interface BoardTable { title: string; minW?: string; cols: string[]; rows: string[][] }

export interface BoardChart {
  title: string; unit: string; period: string; decimals: number; mark?: number;
  labels: string[]; series: { name: string; values: (number | null)[] }[]; note?: string;
}

/** [id, label, hint (the field message), example, pattern, options?] */
export type BoardField = [string, string, string, string, string, string[]?];

export interface BoardState {
  key: string; label: string; tone: Tone; title: string; text: string; task: string;
  cta?: string; to?: ScreenKey; toSt?: string; next?: string;
  ctx?: string; ctxHere?: string; chip?: string; identity?: string;
  kv?: Pair[]; noKv?: boolean; rows?: Row[]; noRows?: boolean;
  cards?: BoardCard[]; noCards?: boolean; chart?: BoardChart; noChart?: boolean;
}

export interface BoardGate {
  title: string; text: string; owner: string; needs: string; until: string; options: string[]; cta: string;
}

/** An action: [label, screen, context?, state?] */
export type BoardAction = [string, ScreenKey, string?, string?];

export interface BoardScreen {
  id: string; route: string; issues: string; kind: string; h1: string; lede: string; ctx: string; chip: string;
  kv: Pair[]; states: BoardState[]; defs: [string, string, string][]; actions: BoardAction[];
  cards?: BoardCard[]; cardsTitle?: string; cols?: string[]; rows?: Row[]; tableLabel?: string; minW?: string; unit?: string;
  search?: string; tables?: BoardTable[]; chart?: BoardChart; gate?: BoardGate; identity?: string;
  fields?: BoardField[]; submit?: string; saved?: string; savedState?: string; formHint?: string;
}

export const SCREEN_KEYS = [
  "overview", "mine", "version", "build", "coverage", "submit", "queue",
  "bench", "approve", "release", "env", "live", "monitor", "assign",
] as const;
export type ScreenKey = (typeof SCREEN_KEYS)[number];

/**
 * Where each screen lives. The spec's routes marked "Reuse" are existing pages; the developer view of each is a
 * child route next to it, and the existing page links to it. /deployments/jobs/new and /deployments/production are
 * the spec's own proposed routes.
 */
export const SCREEN_ROUTES: Record<ScreenKey, string> = {
  overview: "/home/developer",
  mine: "/models/mine",
  version: "/models/mine/versions",
  build: "/models/builder/draft",
  coverage: "/evaluation/data-coverage",
  submit: "/deployments/jobs/new",
  queue: "/deployments/jobs/mine",
  bench: "/evaluation/benchmark",
  approve: "/reviews/approval-request",
  release: "/deployments/release",
  env: "/deployments/environments",
  live: "/deployments/production",
  monitor: "/deployments/monitoring",
  assign: "/collaboration/assignments",
};

/** Short names for the board navigation, in journey order. */
export const SCREEN_NAMES: Record<ScreenKey, string> = {
  overview: "Developer work",
  mine: "My models",
  version: "Pick a version",
  build: "Change and save a draft",
  coverage: "Check data coverage and window",
  submit: "Submit a training job",
  queue: "Follow the job, retry",
  bench: "Benchmark and costs",
  approve: "Request approval",
  release: "Owned release",
  env: "Deployment environment",
  live: "Production start / stop (held)",
  monitor: "Monitoring, alerts, logs",
  assign: "Shared assignments",
};

export function isScreenKey(value: unknown): value is ScreenKey {
  return typeof value === "string" && (SCREEN_KEYS as readonly string[]).includes(value);
}

/** Query values the link keeps between screens (the spec: project and version are kept in the link). */
export interface KeptQuery { project?: string; version?: string }

const PROJECT = /^PRJ-\d{3}$/;
const VERSION = /^v\d+\.\d+$/;

/** Keep only well-formed project and version values; anything else is dropped rather than echoed. */
export function keptQuery(input: { project?: unknown; version?: unknown }): KeptQuery {
  const kept: KeptQuery = {};
  if (typeof input.project === "string" && PROJECT.test(input.project)) kept.project = input.project;
  if (typeof input.version === "string" && VERSION.test(input.version)) kept.version = input.version;
  return kept;
}

export function screenHref(screen: ScreenKey, state?: string, keep: KeptQuery = {}): string {
  const params = new URLSearchParams();
  if (keep.project) params.set("project", keep.project);
  if (keep.version) params.set("version", keep.version);
  if (state) params.set("state", state);
  const query = params.toString();
  return SCREEN_ROUTES[screen] + (query ? `?${query}` : "");
}

/** The chip class for a tone (m8.css chip variants). */
export function toneChip(tone: Tone): string {
  return { ok: "ok", warn: "wa", bad: "bad", info: "inf", wait: "sim", off: "ol" }[tone];
}
