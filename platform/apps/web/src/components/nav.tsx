"use client";

import Link from "next/link";
import { useWebMode } from "@/components/web-mode";
import { navigationFor } from "@/lib/m8/navigation";

const links = [
  { href: "/", label: "Home" },
  { href: "/home", label: "M8 workspace" },
  { href: "/models", label: "Models" },
  { href: "/workspace", label: "Calculation lookup" },
  { href: "/federations", label: "Federation readiness" },
  { href: "/privacy", label: "Privacy" },
];

export function Nav() {
  // #1293: the same pilot pages as the workspace sidebar.
  const shown = useWebMode() === "staging" ? navigationFor("staging").groups.flatMap(group => group.items) : links;
  return (
    <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4">
        <Link href="/" className="text-lg font-semibold tracking-tight text-cyan-300">
          GeFi
        </Link>
        <nav className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-300">
          {shown.map((l) => (
            <Link key={l.href} href={l.href} className="hover:text-white">
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
