import { G10Page, g10State } from "@/components/m8/g10-reference";
import { ExactValues } from "@/components/m8/g10-exact-values";

// G10 board (#96): Exact values and chart. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Exact values and chart — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function ExactValuesPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { state, frame } = g10State("exact", requested);
  return <G10Page screenKey="exact" requested={requested} slots={{ after: frame.chart ? <ExactValues key={state.key} chart={frame.chart} /> : undefined }} />;
}
