import { G10Page } from "@/components/m8/g10-reference";

// G10 board (#96): Keyboard and touch. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Keyboard and touch — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function KeyboardAndTouchPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  return <G10Page screenKey="paths" requested={requested} active="learn" crumbs={["Northwind Analytics", "Learning & docs", "Keyboard and touch"]} />;
}
