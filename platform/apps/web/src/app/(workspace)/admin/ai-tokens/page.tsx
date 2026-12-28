import Link from "next/link";
import { Shell } from "@/components/m8/shell";
import { TokenUsageReader } from "@/components/m8/token-usage-reader";
import { chosenMonth } from "@/lib/m8/token-usage";

export const metadata = { title: "AI token usage — GeFi" };

// #1255: what GET /v1/usage/tokens returns for a signed-in owner or admin. The server decides who may read it.
export default async function AiTokensPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const current = new Date().toISOString().slice(0, 7), month = chosenMonth((await searchParams).month, current);
  return (
    <Shell active="admin" crumbs={["Northwind Analytics", "Administration", "AI token usage"]} role="Organization owner or admin" axes={[
      { icon: "db", label: "Data", value: "Your organization's usage record" },
      { icon: "cpu", label: "Compute", value: "Read only" },
      { icon: "shield", label: "Verification", value: "Use as the AI provider reported it" },
      { icon: "flag", label: "Environment", value: "Needs a connected service and a sign-in" },
    ]}>
      <div className="ph"><div><h1>AI token usage</h1><p>Your organization&apos;s monthly AI tokens, who used them and any bought credits. Months follow UTC. GeFi sets the allowance and the credits; nothing here changes them or charges you.</p></div></div>
      <TokenUsageReader key={month ?? "none"} month={month} current={current} />
      <p><Link href="/admin">Back to administration</Link></p>
    </Shell>
  );
}
