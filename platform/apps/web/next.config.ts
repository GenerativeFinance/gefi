import type { NextConfig } from "next";
import path from "path";
import { readWebConfig } from "./runtime-config.mjs";

const nextConfig: NextConfig = {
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
