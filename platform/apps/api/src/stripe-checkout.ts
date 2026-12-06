import { z } from "zod";
import type { BillingProvider, ObservationRequest, ProviderObservation } from "./billing.js";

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
const list = <T extends z.ZodType>(item: T, max: number) => z.object({ has_more: z.literal(false), data: z.array(item).max(max) });
const checkoutSessionRead = sessionSchema.extend({ subscription: identifier("sub").nullable() });
const subscriptionSchema = z.object({
  id: identifier("sub"), customer: identifier("cus"), livemode: z.literal(false), metadata: z.record(z.string(), z.string()),
  status: z.enum(["active", "past_due", "canceled", "incomplete", "incomplete_expired", "unpaid", "trialing", "paused"]),
  latest_invoice: identifier("in").nullable(),
  items: list(z.object({ quantity: z.number().int(), current_period_end: z.number().int().nonnegative(), price: priceSchema }), 1),
});
const invoiceSchema = z.object({
  id: identifier("in"), customer: identifier("cus"), livemode: z.literal(false), created: z.number().int().nonnegative(),
  status: z.enum(["draft", "open", "paid", "uncollectible", "void"]), amount_paid: z.number().int().nonnegative(), currency: z.string(),
});
const invoicePaymentSchema = z.object({
  id: identifier("inpay"), invoice: identifier("in"), status: z.string(),
  payment: z.object({ type: z.string(), payment_intent: identifier("pi").nullable().optional() }),
});
const refundSchema = z.object({
  id: identifier("re"), amount: z.number().int().nonnegative(), currency: z.string(), status: z.string(), payment_intent: identifier("pi").nullable(),
});
/** Stripe statuses this read can state; trialing and paused have no entitlement rule yet and are not guessed. */
const statusOf = { active: "active", past_due: "past_due", canceled: "canceled", incomplete_expired: "canceled", incomplete: "incomplete", unpaid: "unpaid" } as const;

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

export function createStripeCheckoutAdapter(options: Options): BillingProvider {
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

  /**
   * One complete test-mode read of the operation's subscription, made only with GETs and never from a webhook body:
   * the checkout session bound to this operation, its subscription and price, every invoice of the subscription,
   * and every refund reached through each paid invoice's payments. An incomplete page, a foreign customer or
   * operation, an unsupported status or a substituted price throws, so the reconciler holds and retries.
   */
  async function observe(request: ObservationRequest): Promise<ProviderObservation> {
    const binding = await bindingFor(request.operationKey);
    if (request.mode !== "test" || request.accountId !== binding.accountId || request.operationId !== binding.operationId) {
      throw new Error("stripe_observation_binding_mismatch");
    }
    const session = checkoutSessionRead.parse(await stripe(binding, `/v1/checkout/sessions/${encodeURIComponent(request.sessionId)}`));
    if (session.id !== request.sessionId || !matches(session, binding, request.operationKey) || !session.subscription ||
      (request.subscriptionId !== null && request.subscriptionId !== session.subscription)) throw new Error("stripe_observation_binding_mismatch");
    const subscription = subscriptionSchema.parse(await stripe(binding, `/v1/subscriptions/${session.subscription}`));
    const item = subscription.items.data[0];
    const status = subscription.status in statusOf ? statusOf[subscription.status as keyof typeof statusOf] : undefined;
    if (!item || subscription.id !== session.subscription || subscription.customer !== binding.customerId ||
      subscription.metadata.gefi_operation_id !== binding.operationId || subscription.metadata.gefi_organization_id !== binding.organizationId) {
      throw new Error("stripe_observation_binding_mismatch");
    }
    if (!status) throw new Error("stripe_subscription_status_unsupported");
    const invoices = list(invoiceSchema, 100).parse(await stripe(binding,
      `/v1/invoices?${new URLSearchParams({ subscription: subscription.id, limit: "100" })}`)).data;
    if (invoices.some(invoice => invoice.customer !== binding.customerId)) throw new Error("stripe_observation_binding_mismatch");
    const latest = subscription.latest_invoice === null ? undefined : invoices.find(invoice => invoice.id === subscription.latest_invoice);
    if (subscription.latest_invoice !== null && !latest) throw new Error("stripe_observation_incomplete");
    const money: ProviderObservation["money"] = [];
    const refundIds: string[] = [], paymentIds: string[] = [];
    for (const invoice of invoices.filter(row => row.status === "paid").sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))) {
      money.push({ kind: "invoice", providerReference: invoice.id, invoiceReference: null, amount: invoice.amount_paid,
        currency: invoice.currency.toUpperCase(), units: 1 });
      const payments = list(invoicePaymentSchema, 10).parse(await stripe(binding,
        `/v1/invoice_payments?${new URLSearchParams({ invoice: invoice.id, limit: "10" })}`)).data;
      for (const payment of payments) {
        if (payment.invoice !== invoice.id) throw new Error("stripe_observation_binding_mismatch");
        paymentIds.push(payment.id);
        if (payment.status !== "paid" || !payment.payment.payment_intent) continue;
        const refunds = list(refundSchema, 100).parse(await stripe(binding,
          `/v1/refunds?${new URLSearchParams({ payment_intent: payment.payment.payment_intent, limit: "100" })}`)).data;
        for (const refund of refunds) {
          if (refund.payment_intent !== payment.payment.payment_intent) throw new Error("stripe_observation_binding_mismatch");
          if (refund.status !== "succeeded") continue;
          refundIds.push(refund.id);
          money.push({ kind: "refund", providerReference: refund.id, invoiceReference: invoice.id, amount: refund.amount,
            currency: refund.currency.toUpperCase(), units: 1 });
        }
      }
    }
    if (money.length > 100) throw new Error("stripe_observation_incomplete");
    return {
      accountId: binding.accountId, mode: "test", operationKey: request.operationKey, sessionId: session.id, subscriptionId: subscription.id,
      customerId: subscription.customer, providerRevision: null, latestInvoiceCreated: latest?.created ?? null,
      currentInvoiceReference: subscription.latest_invoice, status, paid: latest?.status === "paid",
      periodEnd: item.current_period_end, priceId: item.price.id, providerProductId: item.price.product,
      currency: item.price.currency.toUpperCase(), unitAmount: item.price.unit_amount ?? 0, quantity: item.quantity as 1,
      money,
      objects: { customer: subscription.customer, subscription: subscription.id, session: session.id,
        invoices: invoices.map(row => row.id).sort(), invoicePayments: paymentIds.sort(), refunds: refundIds.sort() },
    };
  }

  return {
    observe,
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
