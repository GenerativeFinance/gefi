import { runtimeBindings } from "@/lib/runtime-bindings";
import { headers } from "next/headers";
import Link from "next/link";
import { forwardControlRequest } from "@/lib/control-proxy";
import { googleEnabled, readGoogleSession } from "@/lib/google-session";

export const metadata = { title: "Sign in — GeFi" };

const ERRORS: Record<string, string> = {
  google: "Google sign-in could not be completed. Please try again.",
  mfa: "This workspace requires multi-factor sign-in. Turn on 2-Step Verification for your Google account, then sign in again.",
  access: "This Google account does not have access to a workspace here. Ask your organization's administrator, or request access below.",
  "sign-out": "You are signed out of this browser, but the session could not be ended on the server. It expires within an hour.",
};

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const incoming = await headers();
  const origin = incoming.get("host") === "gefi.io" ? "https://gefi.io" : "https://disabled.invalid";
  const request = new Request(new URL("/sign-in", origin), { headers: incoming });
  const env = runtimeBindings();
  const enabled = googleEnabled(request, env);
  const sealed = enabled ? await readGoogleSession(request, env) : undefined;
  // A session ended elsewhere still has its cookie here; the API says whether it is open.
  const upstream = sealed && await forwardControlRequest(request, ["v1", "auth", "me"], env);
  await upstream?.body?.cancel();
  const session = upstream?.status === 401 ? undefined : sealed;
  const code = (await searchParams).error ?? "";
  const error = Object.hasOwn(ERRORS, code) ? ERRORS[code] : undefined;

  return (
    <section className="wrap" style={{ paddingBlock: "4rem" }}>
      <h1>Sign in to GeFi</h1>
      {session ? (
        <>
          <p>Signed in as {session.email}. Your organization manages access to its projects.</p>
          <div className="row">
            <Link className="btn p" href="/workspace/access">Check workspace access</Link>
            <form action="/api/auth/sign-out" method="post"><button className="btn" type="submit">Sign out</button></form>
          </div>
        </>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          {enabled ? <a className="btn p" href="/api/auth/google/start">Continue with Google</a>
            : <p>Google sign-in is unavailable on this deployment.</p>}
          <p><Link href="/contact?topic=access">Request workspace access</Link></p>
        </>
      )}
    </section>
  );
}
