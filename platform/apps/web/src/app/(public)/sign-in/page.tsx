import { runtimeBindings } from "@/lib/runtime-bindings";
import { headers } from "next/headers";
import Link from "next/link";
import { forwardControlRequest } from "@/lib/control-proxy";
import { allowedReturn, googleEnabled, readGoogleSession } from "@/lib/google-session";
import { memberReturn } from "@/lib/m8/organization-sign-in";
import { SiteIcon } from "@/components/site/icon";
import { SignInChoices } from "@/components/site/sign-in-choices";

export const metadata = { title: "Sign in — GeFi" };

const ERRORS: Record<string, string> = {
  google: "Google sign-in could not be completed. Please try again.",
  mfa: "This workspace requires multi-factor sign-in. Turn on 2-Step Verification for your Google account, then sign in again.",
  access: "You are not signed in, and nothing was saved. This Google account is not a member of an organization here, and My workspace could not be opened for it. This site may not offer My workspace yet. Ask your organization's administrator, or request access below.",
  "sign-out": "You are signed out of this browser, but the session could not be ended on the server. It expires within an hour.",
};

/** My workspace (#1256): private to the person who signs in, with or without an organisation. Synthetic data only. */
const MY_WORKSPACE = "/workspace/personal";

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string | string[]; next?: string | string[] }> }) {
  const incoming = await headers();
  const origin = incoming.get("host") === "gefi.io" ? "https://gefi.io" : "https://disabled.invalid";
  const request = new Request(new URL("/sign-in", origin), { headers: incoming });
  const env = runtimeBindings();
  const enabled = googleEnabled(request, env);
  const sealed = enabled ? await readGoogleSession(request, env) : undefined;
  // A session ended elsewhere still has its cookie here; the API says whether it is open.
  // A personal session is not known to the organisation routes, so its own route is asked.
  const upstream = sealed && await forwardControlRequest(request, sealed.kind === "personal" ? ["v1", "personal", "workspace"] : ["v1", "auth", "me"], env);
  await upstream?.body?.cancel();
  const session = upstream?.status === 401 ? undefined : sealed;
  const query = await searchParams;
  const code = typeof query.error === "string" ? query.error : "";
  const error = Object.hasOwn(ERRORS, code) ? ERRORS[code] : undefined;
  // Where to return after sign-in: one of the two listed My workspace addresses, or nothing. Any other value is dropped here
  // and again by the sign-in start, so it reaches neither a link on this page nor Google.
  const next = allowedReturn(query.next);
  // The workspace page a member came from. It checks the access again before it shows anything.
  const back = next ? undefined : memberReturn(query.next);

  return (
    <section className="sec" style={{ paddingTop: "56px" }}>
      <div className="wrap">
        <p className="eyebrow">Account</p>
        <h1 className="h2" style={{ marginTop: "8px" }}>Sign in to GeFi</h1>
        {session ? (
          <>
            {session.kind === "personal"
              ? <p className="lead" style={{ marginTop: "10px", maxWidth: "760px", overflowWrap: "anywhere" }}>Signed in as {session.email}. My workspace is private to you. Synthetic data only. Do not enter real company figures.</p>
              : <p className="lead" style={{ marginTop: "10px", maxWidth: "760px", overflowWrap: "anywhere" }}>Signed in as {session.email}. Your organization manages access to its projects.</p>}
            <div className="row" style={{ marginTop: "24px" }}>
              <Link className={session.kind === "personal" ? "btn" : "btn p"} href={session.kind === "personal" ? "/workspace/access" : back ?? "/workspace/access"}>{session.kind !== "personal" && back ? "Back to the page you left" : "Check workspace access"}</Link>
              <Link className={session.kind === "personal" ? "btn p" : "btn"} href={next ?? MY_WORKSPACE}>Open My workspace</Link>
              <form action="/api/auth/sign-out" method="post"><button className="btn" type="submit">Sign out</button></form>
            </div>
          </>
        ) : (
          <>
            <p className="lead" style={{ marginTop: "10px", maxWidth: "760px" }}>Signing in is for two things: a private space for your saved runs and reports, where this site offers it, and your organization’s projects.</p>
            {error && <p className="prov err" role="alert" style={{ marginTop: "20px", maxWidth: "760px", fontSize: "15px" }}><SiteIcon name="warn" /><span>{error}</span></p>}
            <SignInChoices enabled={enabled} next={next} back={back} />
          </>
        )}
      </div>
    </section>
  );
}
