// A stand-in for Google in the session journey (#2305): the account page, the token exchange and the public keys, with keys made for one run.
// It is strict where Google is: client, secret, return address, PKCE, and one use per code. The people are fictional.
import { createHash, randomBytes } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** `accounts`: { name: { sub, email } }. */
export async function googleStandIn({ clientId, secret, callback, accounts }) {
  const { publicKey, privateKey } = await generateKeyPair("RS256"), kid = randomBytes(8).toString("hex");
  const jwks = { keys: [{ ...await exportJWK(publicKey), kid, alg: "RS256", use: "sig" }] };
  const codes = new Map(), refusals = [];
  const refuse = (response, why) => { refusals.push(why); response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: why })); };

  async function handle(request, response) {
    const url = new URL(request.url, `https://${request.headers.host}`), query = url.searchParams, where = `${request.method} ${url.hostname}${url.pathname}`;
    if (where === "GET www.googleapis.com/oauth2/v3/certs") return void response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(jwks));
    if (where === "GET accounts.google.com/o/oauth2/v2/auth") {
      if (query.get("client_id") !== clientId || query.get("redirect_uri") !== callback || query.get("response_type") !== "code" || query.get("code_challenge_method") !== "S256"
          || !query.get("code_challenge") || !query.get("nonce") || !query.get("state")) return refuse(response, "invalid_request");
      const kept = ["state", "nonce", "code_challenge"].map((name) => `<input type="hidden" name="${name}" value="${escape(query.get(name))}">`).join("");
      const choices = Object.entries(accounts).map(([name, { email }]) => `<p><button name="account" value="${escape(name)}">${escape(email)}</button></p>`).join("");
      return void response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><html lang="en"><title>Stand-in for Google</title><h1>Stand-in for Google (test only)</h1><form action="/choose">${kept}${choices}</form></html>`);
    }
    if (where === "GET accounts.google.com/choose") {
      const account = accounts[query.get("account")], code = randomBytes(16).toString("hex"), back = new URL(callback);
      if (!account) return refuse(response, "unknown_account");
      codes.set(code, { account, nonce: query.get("nonce"), challenge: query.get("code_challenge") });
      back.search = new URLSearchParams({ state: query.get("state"), code }).toString();
      return void response.writeHead(303, { location: back.href }).end();
    }
    if (where === "POST oauth2.googleapis.com/token") {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString()), issued = codes.get(form.get("code"));
      codes.delete(form.get("code"));
      if (!issued) return refuse(response, "invalid_grant");
      if (form.get("client_id") !== clientId || form.get("client_secret") !== secret || form.get("redirect_uri") !== callback || form.get("grant_type") !== "authorization_code") return refuse(response, "invalid_client");
      if (createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url") !== issued.challenge) return refuse(response, "invalid_pkce");
      const token = await new SignJWT({ email: issued.account.email, email_verified: true, nonce: issued.nonce, azp: clientId })
        .setProtectedHeader({ alg: "RS256", kid }).setIssuer("https://accounts.google.com").setAudience(clientId).setSubject(issued.account.sub).setIssuedAt().setExpirationTime("1h").sign(privateKey);
      return void response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id_token: token, token_type: "Bearer", expires_in: 3600 }));
    }
    if (url.pathname === "/favicon.ico") return void response.writeHead(204).end();
    refuse(response, `unexpected ${where}`);
  }
  return { handle, jwks, refusals };
}
