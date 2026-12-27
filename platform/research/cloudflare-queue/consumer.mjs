// #1522 trial: sends and consumes job dispatch messages. A message is one opaque reference and nothing else.
// The API decides what each delivery means. This Worker only acknowledges, retries or dead-letters it.
const REFERENCE = /^[a-f0-9]{64}$/;

export default {
  /** Private binding for the dispatcher. */
  async fetch(request, env) {
    const references = await request.json();
    if (!Array.isArray(references) || !references.every(reference => REFERENCE.test(reference))) return Response.json({ error: "invalid_reference" }, { status: 422 });
    for (let at = 0; at < references.length; at += 100) await env.DISPATCH.sendBatch(references.slice(at, at + 100).map(body => ({ body, contentType: "json" })));
    return Response.json({ sent: references.length });
  },

  async queue(batch, env) {
    // One bad message must not make the others in its batch run again.
    await Promise.all(batch.messages.map(async message => {
      try {
        const response = await env.API.fetch("https://api.internal/deliver", { method: "POST", body: JSON.stringify(message.body), signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error("api_unavailable");
        const { ack, status } = await response.json();
        if (status === "expired") await env.DEAD_LETTERS.send(message.body);
        if (ack === true) message.ack(); else message.retry();
      } catch {
        message.retry(); // After the last retry the queue moves the message to the dead-letter queue itself.
      }
    }));
  },
};
