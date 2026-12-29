import Link from "next/link";
import { PERSONAL_HREF, SIGN_IN_HREF } from "@/lib/site/public-entry";

export function SiteFooter() {
  return (
    <footer className="ftr">
      <div className="wrap">
        <div className="g4" style={{ gap: 32 }}>
          <div className="stack" style={{ gap: 12 }}>
            <Link className="brand" href="/" aria-label="GeFi home">
              {/* eslint-disable-next-line @next/next/no-img-element -- static brand PNG, fixed size */}
              <img src="/brand/gefi-logo.png" alt="GeFi" width={73} height={30} />
            </Link>
            <p className="xs" style={{ color: "#A3AAC2", maxWidth: 260 }}>
              Financial models with their assumptions, evidence and limits in view.
            </p>
          </div>
          <div>
            <h2 className="fh">Product</h2>
            <ul>
              <li><Link href="/explore/models">Models</Link></li>
              <li><Link href="/use-cases">Use cases</Link></li>
              <li><Link href="/pricing">Pricing</Link></li>
              <li><Link href="/explore/models/cash-flow-runway#try">Runway example</Link></li>
              <li><Link href={SIGN_IN_HREF}>Sign in</Link></li>
              <li><Link href={PERSONAL_HREF}>My workspace</Link></li>
            </ul>
          </div>
          <div>
            <h2 className="fh">Learn</h2>
            <ul>
              <li><Link href="/resources">Resources</Link></li>
              <li><Link href="/resources/methods/runway-calculation">Runway calculation method</Link></li>
              <li><Link href="/privacy">Privacy overview</Link></li>
              <li><Link href="/legal#support">Support</Link></li>
            </ul>
          </div>
          <div>
            <h2 className="fh">Company</h2>
            <ul>
              <li><Link href="/about">About &amp; partnerships</Link></li>
              <li><Link href="/contact">Contact</Link></li>
              <li><Link href="/legal">Legal</Link></li>
              <li><Link href="/home">Demo workspace</Link></li>
            </ul>
          </div>
        </div>
        <p className="fine">
          © 2026 GeFi. Examples use fictional demo data. Nothing on this site is investment advice. Model outputs
          depend on the assumptions shown with them.
        </p>
      </div>
    </footer>
  );
}
