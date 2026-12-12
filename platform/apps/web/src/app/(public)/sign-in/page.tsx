import { runtimeBindings } from "@/lib/runtime-bindings";
import { headers } from "next/headers";
import Link from "next/link";
import { googleEnabled, readGoogleSession } from "@/lib/google-session";

export const metadata = { title: "Sign in — GeFi" };

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const incoming = await headers();
  const origin = incoming.get("host") === "gefi.io" ? "https://gefi.io" : "https://disabled.invalid";
  const request = new Request(new URL("/sign-in", origin), { headers: incoming });
  const env = runtimeBindings();
  const enabled = googleEnabled(request, env);
  const session = enabled ? await readGoogleSession(request, env) : undefined;
  const error = (await searchParams).error === "google";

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
          {error && <p role="alert">Google sign-in could not be completed. Please try again.</p>}
          {enabled ? <a className="btn p" href="/api/auth/google/start">Continue with Google</a>
            : <p>Google sign-in is unavailable on this deployment.</p>}
          <p><Link href="/contact?topic=access">Request workspace access</Link></p>
        </>
      )}
    </section>
  );
}
