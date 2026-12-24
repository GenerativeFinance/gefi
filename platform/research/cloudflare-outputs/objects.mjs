// #1525 trial: the private Worker in front of the R2 bucket. It has no public route, and the bucket has no public address.
const KEY = /^([a-f0-9]{64}\/){2}[a-f0-9]{64}$/, PREFIX = /^[a-f0-9]{64}\/$/;

export default {
  async fetch(request, env) {
    if (!env.OUTPUTS) return new Response(null, { status: 503 });
    const url = new URL(request.url), key = url.pathname.slice(1);
    if (request.method === "GET" && url.searchParams.has("prefix")) {
      const prefix = url.searchParams.get("prefix");
      if (!PREFIX.test(prefix)) return new Response(null, { status: 422 });
      const objects = [];
      for (let cursor, more = true; more;) {
        const page = await env.OUTPUTS.list({ prefix, cursor, ...(env.PAGE_SIZE && { limit: env.PAGE_SIZE }) });
        objects.push(...page.objects.map(object => ({ key: object.key, createdAt: object.uploaded.getTime() })));
        more = page.truncated; cursor = page.cursor;
      }
      return Response.json(objects);
    }
    if (!KEY.test(key)) return new Response(null, { status: 422 });
    if (request.method === "PUT") {
      // R2 refuses the write if any object has this key, and refuses bytes that do not match the digest in the key.
      const stored = await env.OUTPUTS.put(key, await request.arrayBuffer(), { onlyIf: new Headers({ "If-None-Match": "*" }), sha256: key.slice(-64) });
      return new Response(null, { status: stored ? 201 : 412 });
    }
    if (request.method === "GET") {
      const object = await env.OUTPUTS.get(key);
      return object ? new Response(object.body, { headers: { "cache-control": "no-store" } }) : new Response(null, { status: 404 });
    }
    if (request.method === "DELETE") { await env.OUTPUTS.delete(key); return new Response(null, { status: 204 }); }
    return new Response(null, { status: 405 });
  },
};
