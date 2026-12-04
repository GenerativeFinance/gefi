import app from "./.open-next/worker.js";
import { websiteHeaders } from "./pages-headers.mjs";

export default {
  async fetch(request, env, ctx) {
    const upstream = await app.fetch(request, env, ctx);
    const response = new Response(upstream.body, upstream);
    for (const [name, value] of Object.entries(websiteHeaders)) {
      response.headers.set(name, value);
    }
    return response;
  },
};
