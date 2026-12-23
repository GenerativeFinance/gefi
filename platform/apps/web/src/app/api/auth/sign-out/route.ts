import { runtimeBindings } from "@/lib/runtime-bindings";
import { endGoogleSession } from "@/lib/google-session";

export const dynamic = "force-dynamic";

export function POST(request: Request) {
  return endGoogleSession(request, runtimeBindings());
}
