/** Independent reference scoring for fixed synthetic GF-M80 review cases. */
import { isDeepStrictEqual } from "node:util";

type Assertion = {
  citation: { sourceId: string; factId: string };
  value: string | null;
  unit: string;
  currency: string | null;
  basis: string;
};

export function scoreAssertions(rows: readonly Assertion[], reference: readonly Assertion[]) {
  const project = ({ citation, value, unit, currency, basis }: Assertion): Assertion =>
    ({ citation: { sourceId: citation.sourceId, factId: citation.factId }, value, unit, currency, basis });
  const expected = reference.map(project);
  const observed = rows.map(project);
  return {
    checked: observed.length,
    unsupported: observed.filter((row) => !expected.some((fact) => isDeepStrictEqual(fact, row))),
    missing: expected.filter((fact) => !observed.some((row) => isDeepStrictEqual(fact, row))),
  };
}

type Lane = "drafting" | "review" | "applicability";

export function finding(lane: Lane, id: string, expected: unknown, observed: unknown) {
  return { lane, id, expected, observed, matched: isDeepStrictEqual(expected, observed) };
}
