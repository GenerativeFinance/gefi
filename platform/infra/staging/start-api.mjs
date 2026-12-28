// Runs the identity relay and the API as one unit: if either stops, both stop and the platform starts a new container.
// They share a Unix socket in a directory only this user can write to, as the relay requires. The API image has no shell,
// so this is JavaScript. Terraform passes it to `node` in the image's own working directory, /app/apps/api.
import { spawn } from "node:child_process";
import { lstatSync, mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const socket = process.env.GEFI_IDENTITY_RELAY_SOCKET;
const running = new Set();
let ending;

/** Stops both and exits. The first reason decides the exit code. Whoever ignores the request is killed after eight seconds. */
function stop(code) {
  ending ??= (async () => {
    const signal = name => running.forEach(child => child.kill(name));
    signal("SIGTERM");
    for (let wait = 0; running.size && wait < 80; wait++) await sleep(100);
    signal("SIGKILL");
    process.exit(code);
  })();
}

function start(file, env) {
  const child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", file], { env, stdio: "inherit" });
  running.add(child);
  const ended = () => {
    running.delete(child);
    if (!ending) console.error("the API or the identity relay stopped; stopping both");
    stop(1);
  };
  child.once("exit", ended).once("error", ended);
}

for (const name of ["SIGTERM", "SIGINT"]) process.on(name, () => stop(0));
mkdirSync(dirname(socket), { recursive: true, mode: 0o700 });
chmodSync(dirname(socket), 0o700); // It may exist already, with wider rights.

// The relay needs neither the database address nor its password.
const { DATABASE_URL: _, ...withoutDatabase } = process.env;
start("src/identity-relay-main.ts", withoutDatabase);
const listening = () => lstatSync(socket, { throwIfNoEntry: false })?.isSocket() ?? false;
for (let wait = 0; !ending && !listening() && wait < 100; wait++) await sleep(200);
if (!ending && listening()) start("src/serve.ts", process.env);
else stop(1);
