import { describe, expect, it } from "vitest";
import { checkAnswer, type EvidenceSource } from "./assistance-claims.js";

const PERIOD = { start: "2026-12-01", end: "2026-12-31" };
const fact = (id: string, value: string, unit: string, currency: string | null, metric = id) => ({ id, metric, value, unit, currency, basis: "historical", qualifiers: [] });
const source = (sourceId: string, facts: unknown[], period = PERIOD) => ({ sourceId, fingerprint: "f", payload: { period, facts, limitations: [], paragraphs: [] } }) as unknown as EvidenceSource;
const SOURCES = [source("bank", [fact("cash", "1250000.00", "USD", "USD"), fact("ratio", "5.10", "percent", null), fact("loss", "40.00", "USD", "USD", "net_loss")]),
  source("prior", [fact("cash", "900000.00", "USD", "USD")], { start: "2026-11-01", end: "2026-11-30" })];
/** Every placeholder in the text is cited, so only the wording can be at fault. */
const say = (text: string) => checkAnswer({ status: "answered", claims: [{ kind: "prose", text,
  cites: [...new Set([...text.matchAll(/\{\{([a-z]+\/[a-z]+)\}\}/g)].map(match => match[1]!))].map(key => ({ sourceId: key.split("/")[0], factId: key.split("/")[1] })) }] }, SOURCES, { bank: "f", prior: "f" });
const altered = { status: "refused", reason: "figure_altered" };

describe("prose cannot change what a cited figure means", () => {
  it.each([
    ["currency", ["Cash is EUR {{bank/cash}}.", "Cash is €{{bank/cash}}.", "Cash is {{bank/cash}} EUR.", "Cash is {{bank/cash}} euros.", "In EUR, cash is {{bank/cash}}.", "In euros, cash is {{bank/cash}}.", "In £, cash is {{bank/cash}}."]],
    ["scale", ["Cash is {{bank/cash}} (bn).", "Cash is {{bank/cash}}-bn.", "Cash is {{bank/cash}} – bn.", "Cash is {{bank/cash}} млн.", "Cash is {{bank/cash}} Mrd.", "Cash is {{bank/cash}} Milliarden.", "In MM, cash is {{bank/cash}}.", "The ratio is {{bank/ratio}} basis points.", "In bps, the ratio is {{bank/ratio}}."]],
    ["sign", ["A loss of {{bank/cash}} was made.", "The negative of {{bank/cash}}.", "Cash is minus, {{bank/cash}}.", "Cash was overdrawn by {{bank/cash}}.", "Cash fell by {{bank/cash}}.", "Cash rose by {{bank/cash}}.", "The deficit is {{bank/cash}}."]],
    ["date", ["At the end of March, cash was {{bank/cash}}.", "In May, cash was {{bank/cash}}.", "Last year, cash was {{bank/cash}}.", "Next month, cash is {{bank/cash}}.", "Cash is {{bank/cash}} per month.", "The annualised ratio is {{bank/ratio}}."]],
    ["meaning", ["Cash is not {{bank/cash}}.", "Cash is about {{bank/cash}}.", "Cash is over {{bank/cash}}.", "Cash is {{bank/cash}}{{bank/ratio}}.", "Cash is {{bank/cash}} {{bank/ratio}}.", "Cash is \"{{bank/cash}}\"."]],
  ])("refuses a changed %s", (_, texts) => { for (const text of texts) expect(say(text), text).toEqual(altered); });

  it("accepts plain statements with every figure unchanged", () => {
    for (const [text, shown] of [
      ["Cash is {{bank/cash}} in the reviewed bank record.", "Cash is 1250000.00 USD in the reviewed bank record."],
      ["Cash may be enough at {{bank/cash}}, and the ratio is {{bank/ratio}}.", "Cash may be enough at 1250000.00 USD, and the ratio is 5.10 percent."],
      // The cited figure is itself a loss, so naming it one changes nothing.
      ["The net loss is {{bank/loss}}.", "The net loss is 40.00 USD."],
    ] as const) expect(say(text), text).toEqual({ status: "supported", statements: [shown] });
    expect(say("The net loss is {{bank/cash}}.")).toEqual(altered);
  });

  it("shows the period of each figure when one sentence cites two periods", () => {
    expect(say("Cash is {{bank/cash}} against {{prior/cash}}.")).toEqual({ status: "supported",
      statements: ["Cash is 1250000.00 USD [2026-12-01 to 2026-12-31] against 900000.00 USD [2026-11-01 to 2026-11-30]."] });
  });
});
