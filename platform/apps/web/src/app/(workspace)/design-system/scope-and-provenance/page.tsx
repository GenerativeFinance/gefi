import { G10Page, g10State } from "@/components/m8/g10-reference";
import { CopyId } from "@/components/m8/g10-copy-id";

// G10 board (#96): Scope and provenance. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Scope and provenance — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function ScopeAndProvenancePage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { frame } = g10State("scope", requested);
  const id = frame.ctx.match(/LOCAL-RUN-\w+|RUN-\d+/)?.[0];
  return <G10Page screenKey="scope" requested={requested} slots={{ contextAction: id ? <CopyId value={id} /> : undefined }} />;
}
