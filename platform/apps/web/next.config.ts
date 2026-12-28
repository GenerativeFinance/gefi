import type { NextConfig } from "next";
import path from "path";
import { readWebConfig } from "./runtime-config.mjs";
import { commitBuildId } from "./src/lib/site/build-id.mjs";

const nextConfig: NextConfig = {
  // The deployed page payload then names its source commit; null keeps Next.js's random ID.
  generateBuildId: async () => commitBuildId(process.env),
  async redirects() {
    return [
      { source: "/dashboard", destination: "/home", permanent: false },
      { source: "/dashboard.html", destination: "/home", permanent: false },
      { source: "/explore/models/startup-runway-tracker", destination: "/explore/models/cash-flow-runway", permanent: true },
      { source: "/models/cash-flow-runway", destination: "/models/startup-runway-tracker", permanent: true },
    ];
  },
  transpilePackages: ["@gefi/schemas"],
  outputFileTracingRoot: path.join(__dirname, "../.."),
};

export default function config(phase: string): NextConfig {
  // Building a relocatable image needs no runtime service addresses. Starting
  // either dev or production serving must validate the actual runtime values.
  if (phase === "phase-production-server" || phase === "phase-development-server") {
    readWebConfig(process.env);
  }
  return nextConfig;
}
