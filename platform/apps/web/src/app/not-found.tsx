import Link from "next/link";

export const metadata = { title: "Page not found — GeFi" };

/**
 * Any address that matches no route (#96). Workspace routes that name a missing object keep their own page.
 * It loads no route-group stylesheet, because Next would then send that stylesheet to every route.
 */
export default function NotFound() {
  const link = "underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current";
  return (
    <main id="main" className="mx-auto max-w-2xl px-6 py-24" data-missing="route">
      <h1 className="text-3xl font-semibold">Page not found</h1>
      <p className="mt-4">There is no page at this address. The link may be out of date or mistyped.</p>
      <nav aria-label="Where to go next" className="mt-8">
        <ul className="space-y-4">
          <li><Link className={link} href="/">GeFi home page</Link></li>
          <li><Link className={link} href="/explore/models">Browse the public model catalogue</Link></li>
          <li><Link className={link} href="/home">Open the workspace</Link></li>
          <li><Link className={link} href="/contact">Contact us</Link></li>
        </ul>
      </nav>
    </main>
  );
}
