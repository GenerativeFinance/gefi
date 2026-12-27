import { runtimeBindings } from "@/lib/runtime-bindings";
import { forwardControlRequest } from "@/lib/control-proxy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ path: string[] }> };

async function proxy(request: Request, context: Context) {
  return forwardControlRequest(request, (await context.params).path, runtimeBindings());
}

// Next.js answers OPTIONS itself, with these methods and no permission for another site.
export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE, proxy as HEAD };
