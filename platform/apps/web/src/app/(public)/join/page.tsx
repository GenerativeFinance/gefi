import { headers } from "next/headers";
import Link from "next/link";
import { JoinForm } from "@/components/m8/join-form";
import { googleEnabled } from "@/lib/google-session";
import { joinProblem } from "@/lib/m8/join";
import { runtimeBindings } from "@/lib/runtime-bindings";

export const metadata = { title: "Join your organisation — GeFi", robots: { index: false },
  // Not "no-referrer": the browser would then send this page's form with "Origin: null", and the service refuses that. The token
  // is after the #, which no referrer carries.
  referrer: "same-origin" as const };

export default async function Join({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const problem = joinProblem((await searchParams).error);
  // As on the sign-in page: Google sign-in exists on one address only.
  const origin = (await headers()).get("host") === "gefi.io" ? "https://gefi.io" : "https://disabled.invalid";
  return <section className="wrap" style={{ paddingBlock: "4rem" }}>
    <h1>Join your organisation</h1>
    {problem ? <p role="alert">{problem}</p> : <JoinForm enabled={googleEnabled(new Request(new URL("/join", origin)), runtimeBindings())} />}
    <p><Link href="/sign-in">Already a member? Sign in</Link></p>
  </section>;
}
