import Link from "next/link";

/** Shown where a runway result exists in this browser tab only (#94): the page that stores one in a project. */
export function WhereToStore() {
  return (
    <p className="sm" data-testid="where-to-store">
      To store a runway result with its record and ask for a review, use the{" "}
      <Link href="/venture-round-pack">Venture round pack</Link>. It needs a sign-in and a project. A run from this tab
      cannot be moved there, so you enter the figures again.
    </p>
  );
}
