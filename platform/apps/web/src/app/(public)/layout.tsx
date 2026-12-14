import { Inter, JetBrains_Mono } from "next/font/google";
import { SiteHeader } from "@/components/site/site-header";
import { SiteFooter } from "@/components/site/site-footer";
import { SkipToContent } from "@/components/site/skip-to-content";
import "./site.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-jbm", subsets: ["latin"] });

/**
 * Public website (results & privacy redesign, Dec 3, 2026).
 * Light public density on the shared GeFi tokens. Every figure on these pages is
 * fictional sample data or derived from the model inventory; nothing here implies
 * authentication, persistence, certification or live execution.
 */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`site ${inter.variable} ${mono.variable}`}>
      <SkipToContent />
      <SiteHeader />
      <main id="main" tabIndex={-1}>{children}</main>
      <SiteFooter />
    </div>
  );
}
