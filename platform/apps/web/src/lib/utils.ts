export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

// Browser requests stay on the web origin. The server resolves the container
// or deployed API address from validated runtime configuration.
export const API_BASE = "/api/control";
