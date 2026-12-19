import { G10Page } from "@/components/m8/g10-reference";

// G10 board (#96): What was checked. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "What was checked — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function ChecksPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  return <G10Page screenKey="validation" requested={requested} slots={{ after: <p className="sm mu">This ledger is the 10 Dec 2026 audit as published on the G10 board. A row moves to “Checked” only with a named method, date, build and observer; the automated checks added with these pages are listed in their pull request and are not counted here.</p> }} />;
}
