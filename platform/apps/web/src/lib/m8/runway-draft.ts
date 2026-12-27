// #82: small edits to the runway request the person typed. Each helper returns new JSON text with one thing changed.
// Amounts are strings in the request and are never parsed into numbers here.
import { canonical } from "@gefi/schemas/domain/common";
import { formatMinor } from "./authorized-cash";
import { prepareRunwayRequest } from "./runway-run";

type Json = Record<string, unknown>;
export type DatedItem = { key: string; name: string; label: string; date: string };
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const rows = (value: unknown) => Array.isArray(value) ? value : [];

function parse(text: string): Json | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch { return null; }
}
const write = (value: Json, like: string) => JSON.stringify(value, null, like.trim() && !like.trim().includes("\n") ? 0 : 2);

/** The canonical request the page would send, or null while the text is not a complete request. */
export function canonicalRequest(text: string) {
  try { return prepareRunwayRequest(text); } catch { return null; }
}

export const isDate = (value: string) => {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value + "T00:00:00Z") : NaN;
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
};

function datedFields(request: Json | null) {
  const input = request?.input;
  if (!isRecord(input)) return [];
  const cash = isRecord(input.cash) ? input.cash : {};
  const money = (value: unknown) => typeof value === "string" && /^-?\d+$/.test(value) && typeof cash.currency === "string" &&
    typeof cash.minorDigits === "number" && Number.isInteger(cash.minorDigits) && cash.minorDigits >= 0 && cash.minorDigits <= 6
    ? formatMinor(value, cash.minorDigits, cash.currency) : null;
  const found: { item: DatedItem; owner: Json; field: string }[] = [];
  const add = (key: string, owner: unknown, field: string, kind: string, amount: string, suffix = "") => {
    if (!isRecord(owner) || typeof owner.id !== "string" || typeof owner[field] !== "string" || !isDate(owner[field])) return;
    const name = `${kind} ${owner.id}${suffix && ", " + suffix}`;
    const shown = money(owner[amount]);
    found.push({ item: { key, name, date: owner[field], label: shown ? `${name} (${shown}${kind === "Hire" ? " a month" : ""})` : name }, owner, field });
  };
  rows(cash.events).forEach((row, i) => add(`event-${i}`, row, "date", "Cash event", "amountMinor"));
  rows(input.funding).forEach((row, i) => add(`funding-${i}`, row, "date", "Funding", "amountMinor"));
  rows(input.hires).forEach((row, i) => {
    add(`hire-start-${i}`, row, "startDate", "Hire", "monthlyCostMinor", "start date");
    add(`hire-end-${i}`, row, "endExclusive", "Hire", "monthlyCostMinor", "end date");
  });
  return found;
}

/** Dated cash events, funding and hires in the request, named by the ids the person gave them. */
export const datedItems = (text: string): DatedItem[] => datedFields(parse(text)).map(({ item }) => item);

/** Changes one date and nothing else. Null when the text or the date cannot be used. */
export function setItemDate(text: string, key: string, date: string) {
  const request = parse(text);
  const target = datedFields(request).find(({ item }) => item.key === key);
  if (!request || !target || !isDate(date)) return null;
  target.owner[target.field] = date;
  return write(request, text);
}

/** Fills modelId and modelVersion and nothing else. Empty text starts a request with an empty input. */
export function setWorkspaceModel(text: string, model: { id: string; version: number }) {
  if (!text.trim()) return write({ modelId: model.id, modelVersion: model.version, input: {} }, "");
  const request = parse(text);
  return request ? write({ ...request, modelId: model.id, modelVersion: model.version }, text) : null;
}

export function requestModel(text: string) {
  const request = parse(text);
  return { readable: request !== null || !text.trim(), id: typeof request?.modelId === "string" ? request.modelId : null,
    version: typeof request?.modelVersion === "number" ? request.modelVersion : null };
}

/** What the draft changes against the request behind the shown result. */
export function draftChanges(sent: string, draft: string) {
  const before = parse(sent), after = parse(draft);
  if (!before || !after) return "The draft cannot be read as a request yet.";
  const next = datedFields(after);
  const moved: string[] = [];
  for (const target of datedFields(before)) {
    const match = next.find(({ item }) => item.key === target.item.key && item.name === target.item.name);
    if (!match || match.item.date === target.item.date) continue;
    moved.push(`${target.item.name} moves from ${target.item.date} to ${match.item.date}.`);
    target.owner[target.field] = match.item.date;
  }
  const same = canonical(before) === canonical(after);
  if (!moved.length) return same ? "" : "The inputs have changed.";
  return [...moved, same ? "Nothing else changes." : "Other inputs also changed."].join(" ");
}
