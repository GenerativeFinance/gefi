import { runtimeBindings } from "@/lib/runtime-bindings";
import { startGoogle } from "@/lib/google-session";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return startGoogle(request, runtimeBindings());
}
