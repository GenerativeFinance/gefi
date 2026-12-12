"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SiteIcon } from "./icon";

/**
 * Public site header. Below 960px the links collapse into an in-flow disclosure
 * (not a modal): aria-expanded/controls on the toggle, Escape closes it and
 * returns focus to the toggle, and closed links are display:none so they are
 * out of the tab order. Navigating closes it.
 */
export const SITE_NAV = [
  { href: "/explore/models", label: "Models" },
  { href: "/use-cases", label: "Use cases" },
  { href: "/privacy", label: "Privacy" },
  { href: "/resources", label: "Resources" },
  { href: "/pricing", label: "Pricing" },
  { href: "/sign-in", label: "Sign in" },
] as const;

const TRY_HREF = "/explore/models/cash-flow-runway#try";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const current = (href: string) => pathname === href || pathname.startsWith(href.split("#")[0] + "/");

  return (
    <header className="hdr" data-open={open ? "true" : "false"}>
      <div className="wrap">
        <Link className="brand" href="/" aria-label="GeFi home">
          {/* eslint-disable-next-line @next/next/no-img-element -- static brand PNG, fixed size */}
          <img src="/brand/gefi-logo.png" alt="GeFi" width={78} height={32} />
        </Link>
        <nav className="nav" id="site-nav" aria-label="Main">
          {SITE_NAV.map((l) => (
            <Link key={l.href} href={l.href} aria-current={current(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
          <Link className="btn p m-only" href={TRY_HREF}>Try the runway example</Link>
          <Link className="btn m-only" href="/contact?topic=access">Request access</Link>
        </nav>
        <div className="hacts">
          <Link className="btn q hide-m" href="/contact?topic=access">Request access</Link>
          <Link className="btn p hide-m" href={TRY_HREF}>Try the runway example</Link>
          <button
            ref={toggle}
            className="btn menu-btn"
            type="button"
            aria-expanded={open}
            aria-controls="site-nav"
            onClick={() => setOpen((o) => !o)}
          >
            <SiteIcon name={open ? "x" : "menu"} />
            {open ? "Close" : "Menu"}
          </button>
        </div>
      </div>
    </header>
  );
}
