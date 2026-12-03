import { expect, it, vi } from "vitest";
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
