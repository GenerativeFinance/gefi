# Repository catalogue verification

The model registry opens the 92-entry repository catalogue by default. The server reads a build-local projection generated from `tasks/prompt-library.json` by `scripts/sync-catalogue.mjs`. This keeps the build compatible with the container’s platform-only source context. The browser check compares all projected identities and categories against the repository source. The browser receives catalogue rows and links. Demo graph IDs and tenant records remain separate sources.

The 92 tuples of experiment ID, definition ID, source ID, slug, name and original category matched `platform/packages/schemas/src/domain/catalogue.v1.json` at Session 02 branch head `8e74873`. Main `cc735f82` has the prompt library but lacks that schema package surface and the registry API. The new definition route uses the stable slug. The version route preserves an exact version identifier and shows service unavailability until a version reader is available. Runtime and publication states require accepted responses.

Chrome 158.0.8127.89 exercised all 92 catalogue names, IDs and links at widths 1440, 1024 and 390. It also covered keyboard search, source category filtering, the longest model name, reload, exact version recovery, missing definition HTTP 404, demo/tenant isolation and empty filter recovery. Existing financial browser checks passed at all three widths. The production build, lint, typecheck and 25 web tests passed with Node 24.22.3 and pnpm 10.33.3.

Run `node platform/apps/web/scripts/catalogue-browser-check.mjs` from the repository with `WEB_TEST_URL` set to the local production frontend. VoiceOver/NVDA speech was not exercised.
