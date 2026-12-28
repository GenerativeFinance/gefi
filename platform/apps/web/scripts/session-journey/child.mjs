// Loaded into the web and API processes of the session journey (#2305), before their own code. It changes three things and no GeFi code:
// - names: the hosts in GEFI_JOURNEY_HOSTS ({"host": port}) are this computer. Every other host is refused, so nothing leaves it;
// - the clock: `{ clock: ms }` over IPC moves this process forward, to let a pending sign-in run out;
// - run as a program, it serves the built web app over TLS as https://gefi.io, the only origin where sign-in is offered.
import dns from "node:dns";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const hosts = JSON.parse(process.env.GEFI_JOURNEY_HOSTS), LOCAL = new Set(["127.0.0.1", "localhost"]);
const refuse = (host) => { console.error(`JOURNEY-OUTBOUND ${host}`); return Object.assign(new Error(`outbound call refused: ${host}`), { code: "ENOTFOUND" }); };
const lookup = dns.lookup;
dns.lookup = (host, options, done) => {
  const callback = done ?? options, all = typeof options === "object" && options.all;
  if (Object.hasOwn(hosts, host)) return process.nextTick(() => (all ? callback(null, [{ address: "127.0.0.1", family: 4 }]) : callback(null, "127.0.0.1", 4)));
  return LOCAL.has(host) ? lookup(host, options, done) : process.nextTick(() => callback(refuse(host)));
};
const send = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (!Object.hasOwn(hosts, url.hostname)) { if (LOCAL.has(url.hostname)) return send(input, init); throw refuse(url.hostname); }
  url.port = String(hosts[url.hostname]);
  return send(input instanceof Request ? new Request(url, input) : url, init);
};
let ahead = 0;
const RealDate = Date;
globalThis.Date = class Date extends RealDate {
  constructor(...parts) { if (parts.length) super(...parts); else super(RealDate.now() + ahead); }
  static now() { return RealDate.now() + ahead; }
  // Members of its own: Next.js wraps Date and copies only those.
  static parse = RealDate.parse;
  static UTC = RealDate.UTC;
};
process.on("message", (message) => { if (Number.isFinite(message?.clock)) { ahead = message.clock; process.send({ clock: ahead }); } });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const next = createRequire(import.meta.url)("next"), [port, key, cert] = process.argv.slice(2);
  const app = next({ dev: false, dir: fileURLToPath(new URL("../..", import.meta.url)), hostname: "gefi.io", port: 443 });
  await app.prepare();
  createServer({ key: readFileSync(key), cert: readFileSync(cert) }, app.getRequestHandler()).listen(Number(port), "127.0.0.1", () => process.send({ ready: true }));
} else process.channel?.unref();
