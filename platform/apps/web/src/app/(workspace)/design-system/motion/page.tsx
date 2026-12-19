import { G10Page, g10State } from "@/components/m8/g10-reference";
import { ReducedMotionReading, RetryCountdown } from "@/components/m8/g10-countdown";

// G10 board (#96): Motion. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Motion — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function MotionPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { state } = g10State("motion", requested);
  return <G10Page screenKey="motion" requested={requested} slots={{ after: <>
    <ReducedMotionReading />
    {state.key === "countdown" && <RetryCountdown />}
  </> }} />;
}
