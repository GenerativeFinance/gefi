import { startGoogle } from "@/lib/google-session";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return startGoogle(request);
}
