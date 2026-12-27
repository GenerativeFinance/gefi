import { runtimeBindings } from "@/lib/runtime-bindings";
import { startGoogle, startInvitedGoogle } from "@/lib/google-session";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return startGoogle(request, runtimeBindings());
}

/** The join page's form (#1276). */
export function POST(request: Request) {
  return startInvitedGoogle(request, runtimeBindings());
}
