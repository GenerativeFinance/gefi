import { z } from "zod";
import type { BillingProvider } from "./billing.js";

const stripeVersion = "2026-09-30.endive";
const identifier = (prefix: string) => z.string().regex(new RegExp(`^${prefix}_[A-Za-z0-9_]{1,120}$`));
const bindingSchema = z.object({
  organizationId: z.uuid(), operationId: z.uuid(), customerId: identifier("cus"), accountId: identifier("acct"),
  priceId: identifier("price"), providerProductId: identifier("prod"), currency: z.string().regex(/^[A-Z]{3}$/),
  unitAmount: z.number().int().positive().max(2_147_483_647),
  createdAt: z.number().int().positive(),
}).strict();
export type StripeCheckoutBinding = z.infer<typeof bindingSchema>;
type Options = {
  testKey: string;
  successUrl: string;
  cancelUrl: string;
  /** Resolve from the current canonical operation and a server-owned customer mapping. */
  resolveBinding(key: string): Promise<StripeCheckoutBinding | undefined>;
  fetch?: typeof fetch;
};

const sessionSchema = z.object({
  id: identifier("cs_test"), customer: identifier("cus"), livemode: z.literal(false),
  mode: z.literal("subscription"), url: z.string().url().nullable(),
  client_reference_id: z.string().nullable(), metadata: z.record(z.string(), z.string()),
});
const priceSchema = z.object({
  id: identifier("price"), product: identifier("prod"), currency: z.string(),
  unit_amount: z.number().int().nullable(), livemode: z.literal(false),
  type: z.literal("recurring"), billing_scheme: z.literal("per_unit"),
});
const lineItems = z.object({
  has_more: z.literal(false), data: z.array(z.object({ quantity: z.literal(1), price: priceSchema })).length(1),
});

function checkoutUrl(raw: string | null) {
  if (!raw) return;
  const url = new URL(raw);
  if (url.origin === "https://checkout.stripe.com" && !url.username && !url.password) return raw;
}

function priceMatches(price: z.infer<typeof priceSchema>, binding: StripeCheckoutBinding) {
  return price.id === binding.priceId && price.product === binding.providerProductId &&
    price.currency === binding.currency.toLowerCase() && price.unit_amount === binding.unitAmount;
}

export function createStripeCheckoutAdapter(options: Options): Pick<BillingProvider, "createCheckout" | "reconcileCheckout"> {
  if (!/^(sk|rk)_test_[A-Za-z0-9]+$/.test(options.testKey)) throw new Error("stripe_test_credential_required");
  for (const value of [options.successUrl, options.cancelUrl]) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("stripe_trusted_redirect_required");
  }
  const request = options.fetch ?? fetch;

  async function bindingFor(key: string) {
    const binding = bindingSchema.parse(await options.resolveBinding(key));
    if (key !== `billing:${binding.operationId}`) throw new Error("stripe_operation_binding_mismatch");
    return binding;
  }

  async function stripe(binding: StripeCheckoutBinding, path: string, body?: URLSearchParams, key?: string) {
    const response = await request(new URL(path, "https://api.stripe.com"), {
      method: body ? "POST" : "GET", body, redirect: "error", signal: AbortSignal.timeout(5_000),
      headers: {
        Authorization: `Bearer ${options.testKey}`, "Stripe-Version": stripeVersion, "Stripe-Account": binding.accountId,
        ...(body && key ? { "Idempotency-Key": key, "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error("stripe_checkout_observation_unavailable");
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 256 * 1024) throw new Error("stripe_checkout_response_too_large");
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  }

  function matches(session: z.infer<typeof sessionSchema>, binding: StripeCheckoutBinding, key: string) {
    return session.customer === binding.customerId && session.client_reference_id === key &&
      session.metadata.gefi_operation_id === binding.operationId && session.metadata.gefi_organization_id === binding.organizationId;
  }

  async function verifiedOutput(binding: StripeCheckoutBinding, session: z.infer<typeof sessionSchema>, key: string) {
    const url = checkoutUrl(session.url);
    if (!matches(session, binding, key) || !url) return;
    const items = lineItems.parse(await stripe(binding, `/v1/checkout/sessions/${session.id}/line_items?limit=2`));
    if (priceMatches(items.data[0].price, binding)) return { sessionId: session.id, checkoutUrl: url };
  }

  return {
    async createCheckout(snapshot, key) {
      const binding = await bindingFor(key);
      for (const name of ["organizationId", "accountId", "priceId", "providerProductId", "currency", "unitAmount"] as const) {
        if (snapshot[name] !== binding[name]) throw new Error("stripe_catalog_binding_mismatch");
      }
      if (snapshot.mode !== "test") throw new Error("stripe_test_mode_required");
      const price = priceSchema.extend({ active: z.literal(true) }).parse(await stripe(binding, `/v1/prices/${binding.priceId}`));
      if (!priceMatches(price, binding)) throw new Error("stripe_catalog_price_mismatch");
      const body = new URLSearchParams({
        mode: "subscription", customer: binding.customerId, client_reference_id: key,
        "line_items[0][price]": binding.priceId, "line_items[0][quantity]": "1",
        "metadata[gefi_operation_id]": binding.operationId, "metadata[gefi_organization_id]": binding.organizationId,
        "subscription_data[metadata][gefi_operation_id]": binding.operationId,
        "subscription_data[metadata][gefi_organization_id]": binding.organizationId,
        allow_promotion_codes: "false", success_url: options.successUrl, cancel_url: options.cancelUrl,
      });
      const created = sessionSchema.parse(await stripe(binding, "/v1/checkout/sessions", body, key));
      const resolved = await verifiedOutput(binding, created, key);
      if (!resolved) throw new Error("stripe_checkout_binding_mismatch");
      return resolved;
    },
    async reconcileCheckout(key) {
      const binding = await bindingFor(key);
      const query = new URLSearchParams({ customer: binding.customerId, "created[gte]": String(Math.max(0, binding.createdAt - 60)), limit: "25" });
      const list = z.object({ has_more: z.boolean(), data: z.array(z.unknown()).max(25) })
        .parse(await stripe(binding, `/v1/checkout/sessions?${query}`));
      if (list.has_more) return;
      const candidates = list.data.flatMap(raw => {
        const item = sessionSchema.safeParse(raw);
        return item.success && matches(item.data, binding, key) ? [item.data] : [];
      });
      if (candidates.length === 1) return verifiedOutput(binding, candidates[0], key);
    },
  };
}
