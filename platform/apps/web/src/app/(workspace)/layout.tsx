import { Inter, JetBrains_Mono } from "next/font/google";
import { PilotFrame } from "@/components/pilot-notice";
import { webMode } from "@/lib/web-mode";
import "./m8.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-jbm", subsets: ["latin"] });

/**
 * M8 workspace (Claude Design programme, issues #94–#112).
 * Every screen here is a labelled prototype on the shared demo fixture graph:
 * no authentication, persistence, proofs, payments or live execution are implied.
 */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${inter.variable} ${mono.variable}`}><PilotFrame mode={await webMode()}>{children}</PilotFrame></div>;
}
