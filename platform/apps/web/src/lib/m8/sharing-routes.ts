// #1578: reads the committed comparison of three ways to share a result between institutions, for /federations.
// The record is platform/contracts/v1/federation-route-comparison.json, written by
// platform/ci/federation_route_comparison.py from the merged document platform/docs/federation-route-comparison.md
// (ci/tests/test_federation_route_comparison.py fails when a cell differs). It is a comparison for a decision, not a
// decision: no route can be chosen here, nothing starts, and no cost or privacy figure exists to show.
import { z } from "zod";
import observed from "../../../../../contracts/v1/federation-route-comparison.json" with { type: "json" };
import { OWNER_MINIMUM_GROUP } from "./federation-service-statement";

const text = z.string().trim().min(1).max(600);
const ROUTES = ["Minimal aggregate", "Customer-controlled", "Federated round"] as const;
/** The rows this page knows how to print, in the document's order. A row added to or dropped from the document needs a look here first. */
export const ROUTE_ROWS = ["What happens", "What leaves an institution", "What the coordinator sees", "Smallest group", "Withdrawal before sending", "Withdrawal after release", "Privacy guarantee", "Ready in GeFi"] as const;

const row = <L extends string>(label: L) => z.object({ label: z.literal(label), cells: z.tuple([text, text, text]) }).strict();
const record = z.object({
  schema: z.literal("gefi.federation-route-comparison.v1"),
  source: z.object({ document: z.literal("platform/docs/federation-route-comparison.md"), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  title: text,
  // The document must still say that this is not a decision, that the hold stands and that no costs were measured.
  status: text.refine((value) => ["not a decision", "No use case has been approved", "#1250 stands", "stays disabled", "No costs were measured"].every((part) => value.includes(part))),
  routes: z.tuple([z.literal(ROUTES[0]), z.literal(ROUTES[1]), z.literal(ROUTES[2])]),
  rows: z.tuple([row(ROUTE_ROWS[0]), row(ROUTE_ROWS[1]), row(ROUTE_ROWS[2]), row(ROUTE_ROWS[3]), row(ROUTE_ROWS[4]), row(ROUTE_ROWS[5]), row(ROUTE_ROWS[6]), row(ROUTE_ROWS[7])]),
  afterTable: z.array(text).min(1).max(4),
  supply: z.array(text).min(1).max(12),
  payment: z.array(text).length(1),
  enforcedIntro: text,
  enforcedRetention: z.array(text).max(4),
  enforced: z.array(z.object({
    case: text, behaviour: text, testFile: z.string().regex(/^[a-z0-9-]+\.test\.ts$/),
    tests: z.array(z.object({ titlePart: text, shortened: z.boolean() }).strict()).min(1), sameAsAbove: z.boolean(),
  }).strict()).min(1).max(40),
  notShown: z.array(text).min(1).max(8),
}).strict();

export type SharingRoutesView =
  | { status: "unavailable"; reason: string }
  | {
      status: "available";
      title: string; documentStatus: string; document: string; documentSha256: string;
      routes: readonly [string, string, string];
      rows: { label: (typeof ROUTE_ROWS)[number]; cells: readonly [string, string, string] }[];
      afterTable: string[]; supply: string[]; payment: string;
      enforced: { intro: string; rows: { id: string; case: string; behaviour: string; test: string }[]; retention: string[]; notShown: string[] };
    };

export const SHARING_ROUTES_UNAVAILABLE = "The committed comparison of the three routes could not be read in the expected form, so nothing is shown.";

/** Strict: an extra or missing row, route or field, or a status line that lost its limits, gives the unavailable state. */
export function readSharingRoutes(input: unknown = observed): SharingRoutesView {
  const parsed = record.safeParse(input);
  if (!parsed.success) return { status: "unavailable", reason: SHARING_ROUTES_UNAVAILABLE };
  const data = parsed.data;
  return {
    status: "available",
    title: data.title, documentStatus: data.status, document: data.source.document, documentSha256: data.source.sha256,
    routes: data.routes, rows: data.rows.map(({ label, cells }) => ({ label, cells })),
    afterTable: data.afterTable, supply: data.supply, payment: data.payment[0],
    enforced: {
      intro: data.enforcedIntro, retention: data.enforcedRetention, notShown: data.notShown,
      rows: data.enforced.map((item, index) => ({
        id: `case-${index + 1}`, case: item.case, behaviour: item.behaviour,
        test: `${item.testFile}: ${item.tests.map((test) => (test.shortened ? `${test.titlePart}…` : test.titlePart)).join("; ")}`,
      })),
    },
  };
}

/** Printed under the "Smallest group" row. The document's own cells stay as written above it. */
export const SMALLEST_GROUP_NOTE = [
  OWNER_MINIMUM_GROUP,
  "The product enforces no smallest group for a minimal aggregate or a customer-controlled result, because neither route has a product flow.",
] as const;

/** What this section does not offer, each with its reason. Printed as text, never as a control. */
export const SHARING_NOT_AVAILABLE = [
  { name: "Choose a route or start one", reason: "Nothing can be chosen or started from this comparison. No use case has been approved and the hold stands." },
  { name: "Enrol, sign for or withdraw an institution", reason: "The service accepts only participants of one organization in a round, so there is no flow between institutions to enrol in or leave." },
  { name: "Costs of each route", reason: "No costs were measured, so none are shown." },
  { name: "Payment for a contribution", reason: "Kept outside the calculation. It is a separate decision, and this page derives no amount from activity or data volume." },
  { name: "A proof method, such as zero-knowledge machine learning", reason: "One optional method, not a route. It is unavailable: the tests behind the federated code use a made-up prover answer." },
] as const;
