import app from "./.open-next/worker.js";
import { websiteHeaders } from "./pages-headers.mjs";

const pagesWorker = {
  async fetch(request, env, ctx) {
    const upstream = await app.fetch(request, env, ctx);
    const response = new Response(upstream.body, upstream);
    for (const [name, value] of Object.entries(websiteHeaders)) {
      if (!response.headers.has(name)) response.headers.set(name, value);
    }
    return response;
  },
};

export default pagesWorker;
