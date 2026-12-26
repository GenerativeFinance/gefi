import { webMode } from "@/lib/web-mode";

// #1293: for the one page that is rendered at build time and so cannot know its deployment's mode (`/programme`).
export const dynamic = "force-dynamic";
export async function GET() {
  return Response.json({ mode: await webMode() }, { headers: { "Cache-Control": "no-store" } });
}
