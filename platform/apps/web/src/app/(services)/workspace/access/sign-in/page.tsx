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
      <div className="ph"><div>
        <h1>Sign in through your organization</h1>
        <p>
          GeFi does not keep passwords. Once organization sign-in is connected, you sign in on your organization’s own
          page and come back to the page you asked for.
        </p>
      </div></div>
      <OrganizationSignIn returnPath={safeReturnPath(raw)} />
    </section>
  );
}
