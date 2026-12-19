import Link from "next/link";
import { G10Page } from "@/components/m8/g10-reference";

// G10 board (#96): What each status means. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "What each status means — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function StatesPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  return <G10Page screenKey="matrix" requested={requested} slots={{ after: <p className="sm mu">The earlier preview of the twelve shared states and the metric-state table stay on <Link href="/design-system#h-states">the component list page</Link>.</p> }} />;
}
