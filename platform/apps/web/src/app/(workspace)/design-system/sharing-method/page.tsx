import { G10Page, g10State } from "@/components/m8/g10-reference";
import { HeldAction } from "@/components/m8/held-decision-panel";

// G10 board (#96): Sharing method card. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Sharing method card — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function SharingMethodPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { state } = g10State("sharing", requested);
  const draft = state.key === "draft" || state.key === "draftread";
  return <G10Page screenKey="sharing" requested={requested} slots={{ after: draft ? <HeldAction label="Submit this request" reason="Not available: the grant service is not connected. Your choice stays a draft in this tab; nothing is granted and no one is told." /> : undefined }} />;
}
