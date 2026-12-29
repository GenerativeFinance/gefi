import Link from "next/link";
import { WorkspaceAccessPanel } from "@/components/m8/workspace-access-panel";

export const metadata = { title: "Authorized workspace — GeFi" };

export default function WorkspaceAccessPage() {
  return (
    <section className="max-w-3xl min-w-0 flex flex-col gap-6">
      <div className="ph"><div>
        <h1>Authorized workspace</h1>
        <p>
          This page checks which of your organization’s projects you can open. If you cannot open one, it lists the ways
          in. One of them is My workspace, a private space for one person, where this site offers it.
        </p>
      </div></div>
      <p className="text-slate-300">
        Once you are signed in, choose a project: the address keeps your choice, and every page checks your access again
        before showing anything.
      </p>
      <WorkspaceAccessPanel confirmAssumptionDiscard entryActions openWork />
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
          <Link className="text-cyan-300 underline" href="/workspace/access/settings">
            Rename or archive a project
          </Link>
        </li>
        <li>
          <Link className="text-cyan-300 underline" href="/workspace/access/people">
            Manage the people in your organisation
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
