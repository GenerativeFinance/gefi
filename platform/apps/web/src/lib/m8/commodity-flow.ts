import { z } from "zod";

// Adapters for retained research artifacts, not an admission or run contract.
const quantity = z.string().max(100).regex(/^\d+(?:\.\d{1,12})?$/);
const name = z.string().min(1).max(200);
const week = z.string().regex(/^\d{4}-W\d{2}$/).refine((value) => {
  const year = Number(value.slice(0, 4)), number = Number(value.slice(6));
  const jan1 = new Date(`${value.slice(0, 4)}-01-01T00:00:00Z`).getUTCDay();
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return year > 0 && number >= 1 && number <= (jan1 === 4 || (jan1 === 3 && leap) ? 53 : 52);
});
const cell = z.object({
  corridorId: name, week, cargoClass: name, unit: name,
  observedQuantity: quantity, coverage: quantity.nullable(),
  coverageFlag: z.enum(["sufficient", "insufficient_coverage", "coverage_unavailable"]),
  estimate: quantity.nullable(),
}).passthrough();
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const monday = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value && date.getUTCDay() === 1;
});
function isoWeek(start: string) {
  const thursday = new Date(start + "T00:00:00Z");
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  const year = thursday.toISOString().slice(0, 4);
  const first = new Date(year + "-01-01T00:00:00Z");
  const number = Math.ceil(((thursday.valueOf() - first.valueOf()) / 86400000 + 1) / 7);
  return `${year}-W${String(number).padStart(2, "0")}`;
}
const study = z.object({
  experimentId: z.literal("GF-M05-MQ"), stage: z.enum(["development", "final"]),
  sourceRevision: z.string().regex(/^[a-f0-9]{40}$/),
  protocolSha256: z.string().regex(/^[a-f0-9]{64}$/),
  consumerTestFixture: z.object({ kind: name, scope: name }).optional(),
  observations: z.array(z.object({
    origin: z.object({ port: name, reportedCount: count, weekStart: monday }),
    knownManifestCount: count.positive().nullable(), asOfObserved: cell,
    samples: z.object({ conditional: z.array(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)).max(10000).nullable() }),
  })).min(1).max(1000),
});
const lineage = z.object({
  protocol: z.literal("gfm05-source-vintage-v1"),
  protocolSha256: z.string().regex(/^[a-f0-9]{64}$/),
  cases: z.array(z.object({
    id: name, asOf: z.string().datetime(),
    partition: z.object({ corridorId: name, week, dischargePort: name }),
    observed: z.object({ status: z.enum(["qualified_fixture", "use_denied"]) }),
    producer: z.object({ version: z.literal("commodity-flow-interface-1.0.0"), cell }).nullable(),
    coverageEvidence: z.object({
      status: z.enum(["roster_available", "roster_unavailable"]),
      expectedSegments: count.positive().optional(),
      visibleSegments: z.array(name), missingSegments: z.array(name),
    }).optional(),
  })).min(1).max(1000),
});

const scale = 10n ** 12n;
function exact(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * scale + BigInt(fraction.padEnd(12, "0"));
}
function decimal(value: bigint) {
  const fraction = (value % scale).toString().padStart(12, "0").replace(/0+$/, "");
  return (value / scale).toString() + (fraction ? "." + fraction : "");
}
function rosterFraction(numerator: number, denominator: number) {
  const n = BigInt(numerator) * scale, d = BigInt(denominator);
  const quotient = n / d, remainder = n % d;
  return quotient + (2n * remainder > d || (2n * remainder === d && quotient % 2n !== 0n) ? 1n : 0n);
}

export type FlowRow = {
  id: string; port: string; period: string; cutoff: string; unit: string;
  observed: string | null; missing: string | null; total: string | null;
  coverage: string; availability: string;
};
export type FlowView = { source: string; identity: string; rows: FlowRow[] };

function coverage(value: z.infer<typeof cell>, numerator?: number, denominator?: number, label = "manifests") {
  if (value.coverage === null) {
    if (value.coverageFlag !== "coverage_unavailable") throw new Error("Contradictory coverage state.");
    return "Unavailable — no measured roster";
  }
  if (value.coverageFlag === "coverage_unavailable" || exact(value.coverage) > scale)
    throw new Error("Contradictory coverage state.");
  if (denominator === undefined || numerator === undefined) throw new Error("Coverage denominator is missing.");
  if (numerator > denominator || exact(value.coverage) !== rosterFraction(numerator, denominator))
    throw new Error("Coverage does not reconcile with its measured roster.");
  return `${numerator}/${denominator} ${label} · ${decimal(exact(value.coverage) * 100n)}% · ${value.coverageFlag.replaceAll("_", " ")}`;
}

export function inspectCommodityFlow(raw: unknown): FlowView {
  const isStudy = typeof raw === "object" && raw !== null && "experimentId" in raw;
  let view: FlowView;
  if (isStudy) {
    const report = study.parse(raw);
    view = {
      source: report.consumerTestFixture ? `Synthetic consumer boundary fixture (${report.consumerTestFixture.kind}); not a scored study attempt`
        : `#731 synthetic ${report.stage} missing-quantity study`,
      identity: `Protocol ${report.protocolSha256} · source ${report.sourceRevision}`,
      rows: report.observations.map((item) => {
        const c = item.asOfObserved;
        if (isoWeek(item.origin.weekStart) !== c.week) throw new Error("Study origin and observed period disagree.");
        const observed = exact(c.observedQuantity);
        const measured = coverage(c, item.origin.reportedCount, item.knownManifestCount ?? undefined);
        const values = item.samples.conditional;
        let reason = "Conditional median of retained synthetic total draws; missing volume excludes observed cargo.";
        let total: bigint | null = null;
        if (c.unit !== "barrels") reason = "Unsupported estimate — study draws are barrels; observed unit differs.";
        else if (item.knownManifestCount === null || item.origin.reportedCount === 0 || c.coverage === null || c.estimate === null)
          reason = "Unsupported estimate — measured roster or eligible observed-flow estimate unavailable.";
        else if (!values?.length) reason = "Unsupported estimate — no conditional draws recorded.";
        else {
          if (exact(c.estimate) !== observed) throw new Error("Observed-flow estimate has been coverage-scaled.");
          const sorted = [...values].sort((a, b) => a - b);
          if (sorted.some((value) => BigInt(value) * scale < observed)) throw new Error("A forecast total is below observed cargo.");
          total = BigInt(sorted[Math.ceil(sorted.length / 2) - 1]) * scale;
        }
        return { id: `${item.origin.port}/${c.week}/${c.cargoClass}`, port: item.origin.port,
          period: c.week, cutoff: `Origin week starts ${item.origin.weekStart}; receipt cutoff is in the study protocol`, unit: c.unit,
          observed: decimal(observed), missing: total === null ? null : decimal(total - observed),
          total: total === null ? null : decimal(total), coverage: measured, availability: reason };
      }),
    };
  } else {
    const report = lineage.parse(raw);
    view = {
      source: "#826 synthetic source-vintage probes (unmerged research candidate)",
      identity: `Protocol ${report.protocolSha256} · producer commodity-flow-interface-1.0.0. Built-in snapshot: #826 head afece1c7b997d0d60df6f30970e215c17c90454f.`,
      rows: report.cases.map((item) => {
        const c = item.producer?.cell;
        if ((item.observed.status === "use_denied") !== (c === undefined)) throw new Error("Contradictory source-use state.");
        if (c && (c.week !== item.partition.week || c.corridorId !== item.partition.corridorId))
          throw new Error("Source partition and producer cell disagree.");
        const roster = item.coverageEvidence;
        const expected = roster?.status === "roster_available" ? roster.expectedSegments : undefined;
        if (expected !== undefined && (new Set([...roster!.visibleSegments, ...roster!.missingSegments]).size !== expected
          || roster!.visibleSegments.length + roster!.missingSegments.length !== expected))
          throw new Error("Receiver roster is duplicated or incomplete.");
        return { id: item.id, port: item.partition.dischargePort, period: item.partition.week,
          cutoff: item.asOf, unit: c?.unit ?? "Withheld", observed: c ? decimal(exact(c.observedQuantity)) : null,
          missing: null, total: null,
          coverage: c ? coverage(c, roster?.visibleSegments.length, expected, "receiver segments") : "Withheld",
          availability: c ? "Unsupported estimate — this producer reports observed cargo only; no missing-volume forecast."
            : "Withheld — source use denied in the fixture; no producer output." };
      }),
    };
  }
  if (new Set(view.rows.map((row) => row.id)).size !== view.rows.length) throw new Error("Duplicate port/period observation identity.");
  return view;
}

export function selectFlowRows(view: FlowView, port: string, period: string) {
  return view.rows.filter((row) => (!port || row.port === port) && (!period || row.period === period));
}
