/** One API process for institutional-journey.test.ts to kill in the middle of a request. It listens on the socket path it is given. */
import { createServer } from "node:http";
import { postgresRepository } from "../src/repository.ts";
import { openApp } from "./institutional-reports-fixture.ts";

const { app } = await openApp(postgresRepository(process.env.TEST_JOURNEY_DATABASE_URL!));
createServer(async (request, response) => {
  const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(chunk as Buffer);
  const headers = Object.fromEntries(["authorization", "content-type", "idempotency-key"].map(name => [name, String(request.headers[name] ?? "")]));
  const result = await app.request(request.url!, { method: request.method, headers, body: Buffer.concat(chunks) });
  response.writeHead(result.status); response.end(await result.text());
}).listen(process.argv[2]!, () => console.log("ready"));
