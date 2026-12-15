import { OrganizationSignIn } from "@/components/m8/organization-sign-in";
import { safeReturnPath } from "@/lib/m8/organization-sign-in";

export const metadata = { title: "Sign in through your organization — GeFi" };

/** G01-S05: the organization sign-in hand-off. No identity service is connected, so it explains and signs nobody in. */
export default async function OrganizationSignInPage({ searchParams }: {
  searchParams: Promise<{ return?: string | string[] }>;
}) {
  const { return: raw } = await searchParams;
  return (
    <section className="max-w-3xl min-w-0 flex flex-col gap-6">
      <h1 className="text-3xl font-semibold">Sign in through your organization</h1>
      <p className="text-slate-300">
        GeFi does not keep passwords. Enter your work e-mail to find your organization’s sign-in page; after signing in
        there you come back to the page you asked for. Organization sign-in is not connected yet, so this page explains
        the steps and signs nobody in.
      </p>
      <OrganizationSignIn returnPath={safeReturnPath(raw)} />
    </section>
  );
}
