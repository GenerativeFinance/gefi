import { G10Page, g10State } from "@/components/m8/g10-reference";
import { HeldDecisionPanel } from "@/components/m8/held-decision-panel";

// G10 board (#96): Held decision panel. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Held decision panel — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function HeldDecisionPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { screen } = g10State("held", requested);
  return <G10Page screenKey="held" requested={requested} slots={{ after: <HeldDecisionPanel gate={screen.gate!} /> }} />;
}
