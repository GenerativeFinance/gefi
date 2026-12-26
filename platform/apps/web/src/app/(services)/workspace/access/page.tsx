import Link from "next/link";
import { WorkspaceAccessPanel } from "@/components/m8/workspace-access-panel";

export const metadata = { title: "Authorized workspace — GeFi" };

export default function WorkspaceAccessPage() {
  return (
    <section className="max-w-3xl min-w-0 flex flex-col gap-6">
      <h1 className="text-3xl font-semibold">Authorized workspace</h1>
      <p className="text-slate-300">
        Sign in through your organization to open your projects. If you are not a member yet, request access; to look
        around, open the demo workspace. Once you are signed in, choose a project: the address keeps your choice, and
        every page checks your access again before showing anything.
      </p>
      <WorkspaceAccessPanel confirmAssumptionDiscard entryActions />
      <Link className="block text-cyan-300 underline" href="/explore/models">
        Browse the public model catalogue
      </Link>
      <ul className="space-y-2">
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
