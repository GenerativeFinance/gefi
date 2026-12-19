import { G10Page, g10State } from "@/components/m8/g10-reference";
import { ErrorSummaryForm } from "@/components/m8/g10-error-form";

// G10 board (#96): Error summary. Spec: platform/docs/design/g01-g10/g10-components.md. Every state is reachable with ?state=.
export const metadata = { title: "Error summary — GeFi" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const stateOf = async (searchParams: Props["searchParams"]) => { const value = (await searchParams).state; return typeof value === "string" ? value : undefined; };

export default async function ErrorSummaryPage({ searchParams }: Props) {
  const requested = await stateOf(searchParams);
  const { screen, state } = g10State("errors", requested);
  return <G10Page screenKey="errors" requested={requested} slots={{ after: <ErrorSummaryForm key={state.key} fields={screen.fields!} formHint={screen.formHint!} submit={screen.submit!} start={state.key} /> }} />;
}
