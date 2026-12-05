import { describe, expect, it, vi } from "vitest";
import { createStripeCheckoutAdapter, type StripeCheckoutBinding } from "./stripe-checkout.js";

const binding: StripeCheckoutBinding = {
  organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", operationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  customerId: "cus_member", accountId: "acct_fixture", priceId: "price_model", providerProductId: "prod_model",
  currency: "USD", unitAmount: 2900, createdAt: 1_790_000_000,
};
const key = `billing:${binding.operationId}`;
const price = { id: binding.priceId, product: binding.providerProductId, currency: "usd", unit_amount: binding.unitAmount,
  livemode: false, type: "recurring", billing_scheme: "per_unit", active: true };
const session = { id: "cs_test_session", customer: binding.customerId, livemode: false, mode: "subscription",
  url: "https://checkout.stripe.com/c/pay/cs_test_session", client_reference_id: key,
  metadata: { gefi_operation_id: binding.operationId, gefi_organization_id: binding.organizationId } };
const opts = { testKey: "sk_test_fixture", successUrl: "https://example.test/paid", cancelUrl: "https://example.test/cancel",
  resolveBinding: async (candidate: string) => candidate === key ? binding : undefined };
const lineItems = (value = price) => ({ has_more: false, data: [{ quantity: 1, price: value }] });

it("routes a frozen canonical checkout through the account, customer, price, operation and provider idempotency key", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(price)).mockResolvedValueOnce(Response.json(session)).mockResolvedValueOnce(Response.json(lineItems()));
  const adapter = createStripeCheckoutAdapter({ ...opts, fetch: fetcher });
  expect(await adapter.createCheckout({ ...binding, mode: "test" }, key)).toEqual({ sessionId: session.id, checkoutUrl: session.url });
  const [url, init] = fetcher.mock.calls[1];
  expect(String(url)).toBe("https://api.stripe.com/v1/checkout/sessions");
  const headers = new Headers(init?.headers);
  expect(headers.get("Stripe-Account")).toBe(binding.accountId);
  expect(headers.get("Idempotency-Key")).toBe(key);
  const body = init?.body as URLSearchParams;
  expect(body.get("customer")).toBe(binding.customerId);
  expect(body.get("line_items[0][price]")).toBe(binding.priceId);
  expect(body.get("subscription_data[metadata][gefi_operation_id]")).toBe(binding.operationId);
  expect(body.get("subscription_data[metadata][gefi_organization_id]")).toBe(binding.organizationId);
  expect(String(fetcher.mock.calls[2][0])).toContain("/cs_test_session/line_items");
});

it("recovers a lost checkout acknowledgement using only bounded, customer-scoped reads", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(price)).mockRejectedValueOnce(new Error("acknowledgement lost"))
    .mockResolvedValueOnce(Response.json({ has_more: false, data: [{ ...session, customer: "cus_foreign" }, session] }))
    .mockResolvedValueOnce(Response.json(lineItems()));
  const adapter = createStripeCheckoutAdapter({ ...opts, fetch: fetcher });
  await expect(adapter.createCheckout({ ...binding, mode: "test" }, key)).rejects.toThrow("acknowledgement lost");
  expect(await adapter.reconcileCheckout(key)).toMatchObject({ sessionId: session.id });
  const [list] = fetcher.mock.calls[2];
  expect(new URL(String(list)).searchParams.get("customer")).toBe(binding.customerId);
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "POST", "GET", "GET"]);
});

it("holds ambiguous or incomplete lookups and rejects receipt or catalog price substitution", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ has_more: true, data: [session] }))
    .mockResolvedValueOnce(Response.json({ has_more: false, data: [session, { ...session, id: "cs_test_other" }] }))
    .mockResolvedValueOnce(Response.json({ has_more: false, data: [session] }))
    .mockResolvedValueOnce(Response.json(lineItems({ ...price, unit_amount: 100 })))
    .mockResolvedValueOnce(Response.json({ ...price, product: "prod_substituted" }));
  const adapter = createStripeCheckoutAdapter({ ...opts, fetch: fetcher });
  for (let i = 0; i < 3; i++) await expect(adapter.reconcileCheckout(key)).resolves.toBeUndefined();
  await expect(adapter.createCheckout({ ...binding, mode: "test" }, key)).rejects.toThrow("stripe_catalog_price_mismatch");
  await expect(adapter.createCheckout({ ...binding, currency: "EUR", mode: "test" }, key)).rejects.toThrow("stripe_catalog_binding_mismatch");
  expect(fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
});

it("requires a test credential and independently bound operation before dispatch", async () => {
  expect(() => createStripeCheckoutAdapter({ ...opts, testKey: "sk_live_fixture" })).toThrow("stripe_test_credential_required");
  const fetcher = vi.fn<typeof fetch>();
  const adapter = createStripeCheckoutAdapter({ ...opts, fetch: fetcher });
  await expect(adapter.reconcileCheckout("billing:unknown")).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});

describe("observe(): complete GET-only reads of one operation's subscription", () => {
  const request = { eventId: "evt_test_1", eventType: "invoice.paid", operationId: binding.operationId, operationKey: key,
    sessionId: "cs_test_session", subscriptionId: null, accountId: binding.accountId, mode: "test" as const };
  const subscription = { id: "sub_test_1", customer: binding.customerId, livemode: false, status: "active", latest_invoice: "in_test_2",
    metadata: { gefi_operation_id: binding.operationId, gefi_organization_id: binding.organizationId },
    items: { has_more: false, data: [{ quantity: 1, current_period_end: 1_800_000_000, price }] } };
  const invoices = [
    { id: "in_test_1", customer: binding.customerId, livemode: false, created: 1_790_000_000, status: "paid", amount_paid: 2900, currency: "usd" },
    { id: "in_test_2", customer: binding.customerId, livemode: false, created: 1_792_600_000, status: "paid", amount_paid: 2900, currency: "usd" },
  ];
  const world = (over: Partial<Record<string, unknown>> = {}) => {
    const state: Record<string, unknown> = { session: { ...session, subscription: "sub_test_1" }, subscription, invoices,
      payments: [{ id: "inpay_test_1", invoice: "in_test_1", status: "paid", payment: { type: "payment_intent", payment_intent: "pi_test_1" } }],
      refunds: [{ id: "re_test_1", amount: 1000, currency: "usd", status: "succeeded", payment_intent: "pi_test_1" },
        { id: "re_test_pending", amount: 500, currency: "usd", status: "pending", payment_intent: "pi_test_1" }], invoicesMore: false, ...over };
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      expect(init?.method).toBe("GET");
      const url = new URL(String(input));
      if (url.pathname === "/v1/checkout/sessions/cs_test_session") return Response.json(state.session);
      if (url.pathname === "/v1/subscriptions/sub_test_1") return Response.json(state.subscription);
      if (url.pathname === "/v1/invoices") return Response.json({ has_more: state.invoicesMore, data: state.invoices });
      if (url.pathname === "/v1/invoice_payments") return Response.json({ has_more: false,
        data: (state.payments as { invoice: string }[]).filter(p => p.invoice === url.searchParams.get("invoice")) });
      if (url.pathname === "/v1/refunds") return Response.json({ has_more: false, data: state.refunds });
      return new Response("{}", { status: 404 });
    });
    return { adapter: createStripeCheckoutAdapter({ ...opts, fetch: fetcher }), fetcher };
  };

  it("maps the subscription, every paid invoice and each succeeded refund reached through its payment", async () => {
    const { adapter, fetcher } = world();
    const read = await adapter.observe(request);
    expect(read).toMatchObject({ accountId: "acct_fixture", mode: "test", sessionId: "cs_test_session", subscriptionId: "sub_test_1", status: "active",
      paid: true, currentInvoiceReference: "in_test_2", latestInvoiceCreated: 1_792_600_000, periodEnd: 1_800_000_000, priceId: "price_model",
      providerProductId: "prod_model", currency: "USD", unitAmount: 2900, quantity: 1, providerRevision: null });
    expect(read.money).toEqual([
      { kind: "invoice", providerReference: "in_test_1", invoiceReference: null, amount: 2900, currency: "USD", units: 1 },
      { kind: "refund", providerReference: "re_test_1", invoiceReference: "in_test_1", amount: 1000, currency: "USD", units: 1 },
      { kind: "invoice", providerReference: "in_test_2", invoiceReference: null, amount: 2900, currency: "USD", units: 1 }]);
    expect(read.objects).toMatchObject({ invoices: ["in_test_1", "in_test_2"], refunds: ["re_test_1"], invoicePayments: ["inpay_test_1"] });
    expect(fetcher.mock.calls.every(([, init]) => new Headers(init?.headers).get("Stripe-Account") === "acct_fixture")).toBe(true);
  });

  it("maps incomplete_expired to canceled and an unpaid latest invoice to unpaid", async () => {
    const { adapter } = world({ subscription: { ...subscription, status: "incomplete_expired" },
      invoices: [invoices[0], { ...invoices[1], status: "open", amount_paid: 0 }] });
    expect(await adapter.observe(request)).toMatchObject({ status: "canceled", paid: false, currentInvoiceReference: "in_test_2" });
  });

  it.each([
    ["an incomplete invoice page", { invoicesMore: true }, "has_more"],
    ["a foreign customer", { subscription: { ...subscription, customer: "cus_other" } }, "stripe_observation_binding_mismatch"],
    ["another operation's subscription", { subscription: { ...subscription, metadata: { ...subscription.metadata, gefi_operation_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" } } }, "stripe_observation_binding_mismatch"],
    ["another operation's session", { session: { ...session, subscription: "sub_test_1", client_reference_id: "billing:other" } }, "stripe_observation_binding_mismatch"],
    ["a status with no entitlement rule", { subscription: { ...subscription, status: "trialing" } }, "stripe_subscription_status_unsupported"],
    ["a latest invoice missing from the list", { invoices: [invoices[0]] }, "stripe_observation_incomplete"],
    ["a live-mode object", { subscription: { ...subscription, livemode: true } }, "livemode"],
  ])("throws, so the reconciler holds and retries, on %s", async (_name, over, message) => {
    await expect(world(over).adapter.observe(request)).rejects.toThrow(message);
  });

  it("refuses a request for another account, mode or subscription before reading", async () => {
    const { adapter, fetcher } = world();
    await expect(adapter.observe({ ...request, accountId: "acct_other" })).rejects.toThrow("stripe_observation_binding_mismatch");
    await expect(adapter.observe({ ...request, mode: "live" })).rejects.toThrow("stripe_observation_binding_mismatch");
    expect(fetcher).not.toHaveBeenCalled();
    await expect(adapter.observe({ ...request, subscriptionId: "sub_test_other" })).rejects.toThrow("stripe_observation_binding_mismatch");
  });
});
