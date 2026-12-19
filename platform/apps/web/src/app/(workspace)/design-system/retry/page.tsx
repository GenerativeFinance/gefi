import { G10Page, g10State } from "@/components/m8/g10-reference";
import { RetryNote } from "@/components/m8/g10-retry-note";

// G10 board (#96): Retry with your work kept. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Retry with your work kept — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function RetryPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { screen, state } = g10State("retry", requested);
  return <G10Page screenKey="retry" requested={requested} slots={{
    panel: <RetryNote key={state.key} states={screen.states} initial={state.key} baseKv={screen.kv!} />, kv: null,
    cta: <p className="sm mu">The next step for each answer is the action in the panel above. Nothing is sent: no review-note service exists.</p>,
  }} />;
}
