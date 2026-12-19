export function readWebConfig(env: Record<string, string | undefined>): {
  mode: "demo" | "staging" | "production";
  apiUrl: string;
};
