import Link from "next/link";
import { WorkspaceAccessPanel } from "@/components/m8/workspace-access-panel";
import { DEFAULT_RETURN_PATH, signInHref } from "@/lib/m8/organization-sign-in";
import { PERSONAL_SIGN_IN_HREF, SIGN_IN_PLACES } from "@/lib/site/public-entry";

export const metadata = { title: "Authorized workspace — GeFi" };

const { personal, organization } = SIGN_IN_PLACES;
// The panel below has its own link named "Sign in through your organization"; this one names the page it opens.
const PLACES = [
  { ...personal, href: PERSONAL_SIGN_IN_HREF, label: "Sign in", tone: "p" },
  { ...organization, href: signInHref(DEFAULT_RETURN_PATH), label: "Organization sign-in", tone: "" },
];

export default function WorkspaceAccessPage() {
  return (
    <section className="max-w-3xl min-w-0 flex flex-col gap-6">
      <div className="ph"><div>
        <h1>Authorized workspace</h1>
        <p>
          Sign in to your own private space, or to your organization’s projects. If you are not a member of an
          organization yet, request access; to look around, open the demo workspace.
        </p>
      </div></div>
      <ul className="grid gap-4 sm:grid-cols-2" aria-label="Where to sign in">
        {PLACES.map((place) => (
          <li key={place.heading} className="flex min-w-0 flex-col gap-3 rounded-lg border border-slate-700 p-4">
            <h2 className="text-lg font-semibold">{place.heading}</h2>
            <p className="text-sm text-slate-300">{place.text}</p>
            <Link className={`btn ${place.tone} mt-auto w-full sm:w-auto sm:self-start`} style={{ minHeight: 44 }} href={place.href}>{place.label}</Link>
          </li>
        ))}
      </ul>
      <p className="text-slate-300">
        Once you are signed in, choose a project: the address keeps your choice, and every page checks your access again
        before showing anything.
      </p>
      <WorkspaceAccessPanel confirmAssumptionDiscard entryActions />
      <Link className="flex min-h-11 items-center text-cyan-300 underline" href="/explore/models">
        Browse the public model catalogue
      </Link>
      <ul className="[&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center">
        <li>
          <Link className="text-cyan-300 underline" href="/workspace/models">
            Open the model versions of an authorized project
          </Link>
        </li>
        <li>
          <Link className="text-cyan-300 underline" href="/workspace/datasets">
            Select a dataset snapshot for a new run
          </Link>
        </li>
        <li>
          <Link className="text-cyan-300 underline" href="/sign-in">
            Sign in with your GeFi account
          </Link>
        </li>
      </ul>
    </section>
  );
}
