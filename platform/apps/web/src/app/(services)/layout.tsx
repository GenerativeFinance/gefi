import { Geist, Geist_Mono, Inter, JetBrains_Mono } from "next/font/google";
import { ServiceFrame } from "@/components/m8/service-frame";
// Every rule in m8.css is scoped under .app, so pages that keep the site header are unaffected.
import { PilotFrame } from "@/components/pilot-notice";
import { webMode } from "@/lib/web-mode";
import "../(workspace)/m8.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-jbm", subsets: ["latin"] });

/**
 * Live API vertical slices. /workspace, /workspace/access(/sign-in) and /workspace/models use the workspace shell
 * with a service header (G01-S13); other routes here keep the site header and its skip link.
 */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${mono.variable}`}>
      <PilotFrame mode={await webMode()}><ServiceFrame>{children}</ServiceFrame></PilotFrame>
    </div>
  );
}
