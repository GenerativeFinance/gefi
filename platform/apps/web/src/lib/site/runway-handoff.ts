// My workspace (#1256): the calculator's hand-off to the save step. The six inputs of one calculated result are
// written to this tab's session storage and read by /workspace/personal?step=save. Nothing here makes a request,
// and this module must not import the personal client: the public calculator page imports it, and that page must
// not reach the owner API. No figure is put in an address.

export const HANDOFF_KEY = "gefi.personal.pending-run";
export const HANDOFF_FORMAT = "gefi.personal-pending-run.v1";
/** The six-input demo example. The same name as PERSONAL_ENGINE in @gefi/schemas/domain/personal-workspace. */
export const HANDOFF_ENGINE = "example-runway-1";
export const HANDOFF_INPUT_IDS = ["A-01", "A-02", "A-03", "A-04", "A-05", "A-06"] as const;
export type HandoffInputId = (typeof HANDOFF_INPUT_IDS)[number];
export type HandoffInputs = Record<HandoffInputId, number>;

/** What the tab calculated, kept only so the save step can show it beside the server's own result. */
export type HandoffTabResult = {
  /** Full months before the first month-end below zero; null means none inside the 24 months ("24+"). */
  runwayMonths: number | null;
  firstNegativeLabel: string | null;
  /** Month-end cash of the last month, unrounded. */
  closingCash: number;
};

export type HandoffDraft = {
  format: typeof HANDOFF_FORMAT;
  engine: typeof HANDOFF_ENGINE;
  inputs: HandoffInputs;
  tab: HandoffTabResult;
  /** The identifier the calculator made for this result in the tab. It is not a server record. */
  localRunId: string;
  writtenAt: string;
};

export type HandoffReading = { kind: "none" } | { kind: "unreadable" } | { kind: "draft"; draft: HandoffDraft };

type RunLike = {
  id: string;
  assumptions: readonly { id: string; value: number }[];
  periods: readonly { label: string; cash: number }[];
};

/** The same limits as the calculator form and the save contract. Rates are fractions: 0.06 is 6% a month. */
function inRange(id: HandoffInputId, value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (id === "A-01" || id === "A-02" || id === "A-05") return value >= 0 && value <= 1e12;
  if (id === "A-04") return value >= 0 && value <= 1;
  return value > -1 && value <= 1;
}

function readInputs(value: unknown): HandoffInputs | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== HANDOFF_INPUT_IDS.length) return null;
  const out = {} as HandoffInputs;
  for (const id of HANDOFF_INPUT_IDS) {
    const n = record[id];
    if (!inRange(id, n)) return null;
    out[id] = n === 0 ? 0 : n; // negative zero is read as zero
  }
  return out;
}

/** The draft of one calculated result, or null when the result does not hold six inputs inside their limits. */
export function draftFromRun(run: RunLike, now: Date = new Date()): HandoffDraft | null {
  const inputs = readInputs(Object.fromEntries(run.assumptions.map((a) => [a.id, a.value])));
  const last = run.periods.at(-1);
  if (!inputs || run.periods.length !== 24 || !last || !Number.isFinite(last.cash) || !run.id) return null;
  const firstNegative = run.periods.findIndex((p) => p.cash < 0);
  return {
    format: HANDOFF_FORMAT,
    engine: HANDOFF_ENGINE,
    inputs,
    tab: {
      runwayMonths: firstNegative < 0 ? null : firstNegative,
      firstNegativeLabel: firstNegative < 0 ? null : run.periods[firstNegative].label,
      closingCash: last.cash,
    },
    localRunId: run.id,
    writtenAt: now.toISOString(),
  };
}

export function parseHandoff(text: string | null): HandoffReading {
  if (text === null) return { kind: "none" };
  try {
    const value = JSON.parse(text) as Partial<HandoffDraft> | null;
    if (typeof value !== "object" || value === null || value.format !== HANDOFF_FORMAT || value.engine !== HANDOFF_ENGINE) return { kind: "unreadable" };
    const inputs = readInputs(value.inputs);
    const tab = value.tab as Partial<HandoffTabResult> | undefined;
    const months = tab?.runwayMonths;
    if (!inputs || typeof tab !== "object" || tab === null) return { kind: "unreadable" };
    if (!(months === null || (Number.isInteger(months) && (months as number) >= 0 && (months as number) <= 23))) return { kind: "unreadable" };
    if ((months === null) !== (tab.firstNegativeLabel === null)) return { kind: "unreadable" };
    if (tab.firstNegativeLabel !== null && !/^[A-Z][a-z]{2} 202[78]$/.test(String(tab.firstNegativeLabel))) return { kind: "unreadable" };
    if (typeof tab.closingCash !== "number" || !Number.isFinite(tab.closingCash)) return { kind: "unreadable" };
    if (typeof value.localRunId !== "string" || !/^[A-Za-z0-9-]{1,80}$/.test(value.localRunId)) return { kind: "unreadable" };
    if (typeof value.writtenAt !== "string" || Number.isNaN(Date.parse(value.writtenAt))) return { kind: "unreadable" };
    return {
      kind: "draft",
      draft: {
        format: HANDOFF_FORMAT,
        engine: HANDOFF_ENGINE,
        inputs,
        tab: { runwayMonths: months as number | null, firstNegativeLabel: tab.firstNegativeLabel as string | null, closingCash: tab.closingCash },
        localRunId: value.localRunId,
        writtenAt: value.writtenAt,
      },
    };
  } catch {
    return { kind: "unreadable" };
  }
}

/** This tab's session storage, or null where the browser refuses it (private windows, some settings). */
export function tabStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}

/** True only when the draft can be read back exactly as written. */
export function writeHandoff(storage: Pick<Storage, "getItem" | "setItem"> | null | undefined, draft: HandoffDraft): boolean {
  if (!storage) return false;
  try {
    const text = JSON.stringify(draft);
    storage.setItem(HANDOFF_KEY, text);
    return storage.getItem(HANDOFF_KEY) === text;
  } catch {
    return false;
  }
}

/** A storage that cannot be read gives "unreadable", never "none": the page must not say there was no draft. */
export function readHandoff(storage: Pick<Storage, "getItem"> | null | undefined): HandoffReading {
  if (!storage) return { kind: "unreadable" };
  try { return parseHandoff(storage.getItem(HANDOFF_KEY)); } catch { return { kind: "unreadable" }; }
}

export function removeHandoff(storage: Pick<Storage, "getItem" | "removeItem"> | null | undefined): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(HANDOFF_KEY);
    return storage.getItem(HANDOFF_KEY) === null;
  } catch {
    return false;
  }
}

/** The draft of the result an address names, or null. The save step's link back and the browser's Back both name it. */
export function returningDraft(namedRunId: string, storage: Pick<Storage, "getItem"> | null = tabStorage()): HandoffDraft | null {
  const reading = readHandoff(storage);
  return reading.kind === "draft" && reading.draft.localRunId === namedRunId ? reading.draft : null;
}

/** Used by the calculator card: write the draft of the result on screen into this tab. Nothing is sent. */
export function handOffRun(run: RunLike, storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null = tabStorage()): boolean {
  const draft = draftFromRun(run);
  if (draft !== null && writeHandoff(storage, draft)) return true;
  // The result on screen could not be handed over. An earlier draft must not stand in for it: the save step would
  // show another calculation's inputs as the one just chosen.
  removeHandoff(storage);
  return false;
}
