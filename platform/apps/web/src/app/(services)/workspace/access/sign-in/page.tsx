import { redirect } from "next/navigation";
import { safeReturnPath } from "@/lib/m8/organization-sign-in";

/** The workspace's sign-in links come here. The one sign-in page is /sign-in; the checked return address goes with it. */
export default async function WorkspaceSignInPage({ searchParams }: { searchParams: Promise<{ return?: string | string[] }> }) {
  redirect(`/sign-in?${new URLSearchParams({ next: safeReturnPath((await searchParams).return) })}`);
}
