"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { entryHeaderLink, REQUEST_ACCESS_HREF, SIGN_IN_HREF, TRY_HREF } from "@/lib/site/public-entry";
import { SiteIcon } from "./icon";
import { useEntryState } from "./use-entry-state";

/**
 * Public site header. At 960px and below the links collapse into an in-flow disclosure
 * (not a modal): aria-expanded/controls on the toggle, Escape closes it and
 * returns focus to the toggle, and closed links are display:none so they are
 * out of the tab order. Navigating closes it. The toggle comes before the links in the
 * document, so Tab goes from Menu into the opened list, and "Sign in" stays beside it.
 * The sign-in link reflects only the HTTP status of the access check: "Open your
 * workspace" for a current session, "Go to organization entry" after a session ended,
 * otherwise "Sign in". On the desktop row the longer two show a short text so the header stays
 * on one line; the accessible name and the menu entry keep the full label.
 */
export const SITE_NAV = [
  { href: "/explore/models", label: "Models" },
  { href: "/use-cases", label: "Use cases" },
  { href: "/privacy", label: "Privacy" },
  { href: "/resources", label: "Resources" },
  { href: "/pricing", label: "Pricing" },
] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const state = useEntryState();
  const entry = entryHeaderLink(state);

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
        <div className="hmenu">
          {state !== "returned" && <Link className="btn q" href={SIGN_IN_HREF} data-testid="sign-in-m">Sign in</Link>}
          <button
            ref={toggle}
            className="btn"
            type="button"
            aria-expanded={open}
            aria-controls="site-nav"
            onClick={() => setOpen((o) => !o)}
          >
            <SiteIcon name={open ? "x" : "menu"} />
            {open ? "Close" : "Menu"}
          </button>
        </div>
        <nav className="nav" id="site-nav" aria-label="Main">
          {SITE_NAV.map((l) => (
            <Link key={l.href} href={l.href} aria-current={current(l.href) ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
          <Link className="btn p m-only" href={TRY_HREF}>Try the runway example</Link>
          <Link className="btn m-only" href={entry.href} data-testid="org-entry-m">{entry.label}</Link>
          <Link className="btn m-only" href={REQUEST_ACCESS_HREF}>Request access</Link>
        </nav>
        <div className="hacts">
          <Link className="btn q" href={entry.href} aria-label={entry.label} data-testid="org-entry">{entry.short}</Link>
          <Link className="btn q" href={REQUEST_ACCESS_HREF}>Request access</Link>
          <Link className="btn p" href={TRY_HREF}>Try the runway example</Link>
        </div>
      </div>
    </header>
  );
}
