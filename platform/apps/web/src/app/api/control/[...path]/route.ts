import { runtimeBindings } from "@/lib/runtime-bindings";
import { forwardControlRequest } from "@/lib/control-proxy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
type Context = { params: Promise<{ path: string[] }> };

async function proxy(request: Request, context: Context) {
  return forwardControlRequest(request, (await context.params).path, runtimeBindings());
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE, proxy as OPTIONS, proxy as HEAD };
