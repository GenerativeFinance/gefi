// #1255: monthly AI tokens, bought credits and usage, as GET /v1/usage/tokens reports them to an owner or admin.
// Read only: GeFi's operator sets the allowance and the credits.
import { Id } from "@gefi/schemas/domain/common";
import { z } from "zod";
import { readProjectResponse, type Failure, type Outcome } from "./project-model-registry.ts";
import { SIGNED_OUT } from "./service-state-copy.ts";

const count = z.number().int().nonnegative();
const Month = z.string().regex(/^2[0-9]{3}-(0[1-9]|1[0-2])$/);
const At = z.iso.datetime();
const share = z.object({ id: z.string().min(1), operations: count, inputTokens: count, outputTokens: count });
const tokenReport = z.object({
  month: Month, monthlyTokens: count.nullable(), remainingTokens: count.nullable(), usedTokens: count, beyondReservedTokens: count,
  unsettled: z.array(z.object({ operationKey: Id, tokens: count, since: At })),
  credits: z.array(z.object({ creditId: Id, tokens: count, reversedTokens: count, remainingTokens: count, expiresAt: At.nullable() })),
  byMember: z.array(share), byProject: z.array(share), byModel: z.array(share),
});
export type TokenReport = z.infer<typeof tokenReport>;
export type Share = z.infer<typeof share>;
const memberList = z.object({ items: z.array(z.object({ userId: z.string(), displayName: z.string() })) });

/** The month in the address, or null when it is not a month that has begun. No month means this one. */
export function chosenMonth(value: string | string[] | undefined, current: string): string | null {
  if (value === undefined) return current;
  return typeof value === "string" && Month.safeParse(value).success && value <= current ? value : null;
}
export function monthBy(month: string, step: 1 | -1): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + step, 1)).toISOString().slice(0, 7);
}
export const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const tokens = (value: number) => value.toLocaleString("en-US");
export const total = (row: Pick<Share, "inputTokens" | "outputTokens">) => row.inputTokens + row.outputTokens;

const sum = (rows: readonly Share[]) => rows.reduce((all, row) => all + total(row), 0);

/** One month. An answer for another month, or one whose parts do not add up to its total, is not shown. */
export async function readTokenReport(month: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<Outcome<TokenReport>> {
  const answer = await readProjectResponse(`/api/control/v1/usage/tokens?month=${month}`, tokenReport, signal, fetcher);
  if (answer.kind !== "ok") return answer;
  const { data } = answer;
  const whole = data.month === month && [data.byMember, data.byProject, data.byModel].every(rows => sum(rows) === data.usedTokens);
  return whole ? answer : { kind: "malformed", status: 200 };
}
/** Names for the member IDs. The report is complete without them, so a failure here leaves the IDs. */
export async function readMemberNames(signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<ReadonlyMap<string, string>> {
  const answer = await readProjectResponse("/api/control/v1/members", memberList, signal, fetcher);
  return new Map(answer.kind === "ok" ? answer.data.items.map(member => [member.userId, member.displayName]) : []);
}

/** The figures at the top, in the order shown. */
export function summary(report: TokenReport, current: string): { label: string; value: string; note: string }[] {
  const past = report.month < current, held = report.unsettled.reduce((all, row) => all + row.tokens, 0);
  return [
    { label: "Monthly allowance", value: report.monthlyTokens === null ? "Not set" : tokens(report.monthlyTokens),
      note: report.monthlyTokens !== null ? "Set by GeFi." : past ? "No allowance applied to this month." : "GeFi has set none, so AI calls are refused." },
    { label: "Used", value: tokens(report.usedTokens), note: "As the AI provider reported it, input and output together." },
    ...(report.remainingTokens === null ? [] : [{ label: past ? "Unused at the end" : "Left this month", value: tokens(report.remainingTokens),
      note: past ? "It ended with the month." : "Bought credits are extra. Unused tokens end with the month." }]),
    ...(held ? [{ label: "Held, use unknown", value: tokens(held), note: "The provider has not reported what these calls used. They are listed below." }] : []),
    ...(report.beyondReservedTokens ? [{ label: "Over the reserved amount", value: tokens(report.beyondReservedTokens), note: "Calls that used more than they had reserved. Included in Used." }] : []),
  ];
}

export function creditState(credit: TokenReport["credits"][number], now: number): string {
  const ended = credit.expiresAt !== null && Date.parse(credit.expiresAt) <= now;
  return [ended ? "Expired" : credit.remainingTokens ? "Available" : "Nothing left", ...(credit.reversedTokens ? [`${tokens(credit.reversedTokens)} taken back`] : [])].join(", ");
}

export const TOKEN_FAILURES: Record<Failure, { title: string; text: string }> = {
  signed_out: { title: "Sign in to see token usage", text: SIGNED_OUT.text },
  denied: { title: "Only an owner or admin can see token usage", text: "Your role in this organization does not include it." },
  not_found: { title: "Token usage is not available here", text: "This service has no usage record for your organization." },
  invalid_identity: { title: "This month cannot be read", text: "The service refused the month in the address." },
  unavailable: { title: "Token usage could not be loaded", text: "The service gave no usable answer. No earlier figures are shown." },
  malformed: { title: "Token usage could not be checked", text: "The answer was incomplete or did not add up, so no figures are shown." },
};
