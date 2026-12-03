# Same-origin cash artifact transport

The web control proxy forwards a valid SHA-256 receipt header on successful responses and preserves the matching digest ETag. Artifact bytes stream through unchanged. Responses carry `no-store`. Session authorization headers continue through the existing allowlist. An aborted browser request cancels the in-flight upstream fetch and leaves a subsequent read independent.

The four existing and expanded runtime tests passed against disposable HTTP upstreams. Production Next 15.5.29 and Chrome 158.0.8127.89 also passed the end-to-end transport check, including synthetic expired (401), revoked (403), and successful (200) responses, exact 36-byte content and SHA-256/ETag, observed upstream disconnect after browser cancellation, and a successful retry. The upstream supplied fixture statuses and served no real tenant data. User-session issuance, membership enforcement, durable cash retention and scoped approval remain with the owning service integrations.

The production build, 25 web tests and lint passed. Run `pnpm --dir platform --filter @gefi/web test:runtime` for the proxy integration checks. After building the frontend, run `node platform/apps/web/scripts/cash-transport-browser-check.mjs` to verify the same-origin Next route with a real browser and temporary local HTTP server.
