import { forwardControlRequest } from "@/lib/control-proxy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const response = await forwardControlRequest(request, ["ready"]);
  if (!response.ok) return Response.json({ ok: false, service: "gefi-web", error: "control_api_not_ready" }, { status: 503 });
  try {
    const upstream = await response.json();
    if (upstream.ok !== true || upstream.service !== "gefi-api") throw new Error("invalid_upstream_readiness");
    return Response.json({ ok: true, service: "gefi-web", mode: upstream.mode, productionReady: upstream.productionReady }, { headers: { "cache-control": "no-store" } });
  } catch { return Response.json({ ok: false, service: "gefi-web", error: "invalid_control_readiness" }, { status: 503 }); }
}
