"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, type ComponentProps } from "react";
import { contextualFinancialHref } from "@/lib/m8/contextual-navigation";

type Props = Omit<ComponentProps<typeof Link>, "href"> & { href: string };
function CurrentFinancialLink({ href, ...props }: Props) {
  const path = usePathname(), query = useSearchParams();
  return <Link {...props} href={contextualFinancialHref(href, path, query.toString())} />;
}
/** Only the link needs search-param hydration; the surrounding workspace stays server-rendered. */
export function FinancialNavLink(props: Props) {
  return <Suspense fallback={<Link {...props} />}><CurrentFinancialLink {...props} /></Suspense>;
}
