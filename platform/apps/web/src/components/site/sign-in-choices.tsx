import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { SiteIcon } from "./icon";

const MY_WORKSPACE = "/workspace/personal";
/** The save step of My workspace: a person sent here from it has a calculation waiting to be saved. */
const SAVE_STEP = `${MY_WORKSPACE}?step=save`;

type Fact = readonly [term: string, text: string];

const PERSONAL: readonly Fact[] = [
  ["What it is for", "Your saved runs and the reports you build from them, where this site offers it"],
  ["Who can open it", "Only you"],
  ["Figures", "Synthetic figures only for now"],
];
const ORGANIZATION: readonly Fact[] = [
  ["What it is for", "Projects you work on with other people in your organization"],
  ["Who can open it", "The people your organization gives access to a project"],
  ["No access yet?", "Ask your organization’s administrator"],
];

function Choice({ title, facts, children }: { title: string; facts: readonly Fact[]; children: ReactNode }) {
  return (
    <li className="card" style={{ display: "flex", flexDirection: "column" }}>
      <h2 className="h3">{title}</h2>
      <dl className="sm entry-facts" style={{ marginTop: "12px" }}>
        {facts.map(([term, text]) => <Fragment key={term}><dt className="b">{term}</dt><dd className="mu">{text}</dd></Fragment>)}
      </dl>
      <div style={{ marginTop: "auto", paddingTop: "18px" }}>{children}</div>
    </li>
  );
}

/**
 * The two ways in on the sign-in page, as cards of equal rank: the private space of one person, and an organization's
 * projects. A provider's button is shown only where that provider is configured; otherwise one sentence says that
 * sign-in is unavailable and its two actions follow it as links. Each card's button returns to the place the card names.
 * `next` and `back` are return addresses the page has already checked: one of the two listed My workspace addresses, and the
 * workspace page a member came from.
 */
export function SignInChoices({ enabled, next, back }: { enabled: boolean; next?: string; back?: string }) {
  return (
    <ul className="g2" style={{ listStyle: "none", padding: 0, marginTop: "28px" }}>
      <Choice title="My workspace · Only you" facts={PERSONAL}>
        {!enabled && (
          <p className="prov" style={{ border: "1px solid var(--pln2)", fontSize: "15px" }}>
            <SiteIcon name="info" />
            <span>Sign-in is temporarily unavailable. Try the sample or request access. No sign-in service is connected to this site today.</span>
          </p>
        )}
        <div className="row" style={{ marginTop: enabled ? 0 : "14px" }}>
          {enabled
            ? <a className="btn p" href={`/api/auth/google/start?next=${encodeURIComponent(next ?? MY_WORKSPACE)}`}>Continue with Google</a>
            : <Link className="btn p" href="/explore/models/cash-flow-runway">Try the sample</Link>}
          <Link className="btn" href="/contact?topic=access">Request access</Link>
          {next === SAVE_STEP && <Link className="btn" href={SAVE_STEP}>Back to your calculation</Link>}
        </div>
      </Choice>
      <Choice title="Your organization’s projects" facts={ORGANIZATION}>
        {!enabled && <p className="sm mu">Sign-in is not available on this site today.</p>}
        <div className="row" style={{ marginTop: enabled ? 0 : "14px" }}>
          {enabled && <a className="btn p" href={`/api/auth/google/start${back ? `?${new URLSearchParams({ next: back })}` : ""}`}>Sign in as a member with Google</a>}
          <Link className="btn" href="/workspace/access">Open organization access</Link>
        </div>
      </Choice>
    </ul>
  );
}
