# Operator card: publish `security.txt` (blocked)

Work item OPS-02 ([#1282](https://github.com/GenerativeFinance/gefi/issues/1282)), scope items 3 and 4.

**Status: blocked.** The owner chose a shared security mailbox on 24 December 2026. They have not yet confirmed its address, that it is monitored, an acknowledgement target or a controlled encryption key on #1282. No unconfirmed address is published. If no contact is named by day 30 (13 January 2027), the `security.txt` criterion reads `blocked` with this reason.

## Inputs the owner must give on #1282

1. **Contact:** the shared mailbox's address, confirmation that it receives mail, and the two people who read it. The old root pages already name `security@gefi.io`; nobody has confirmed that it is monitored.
2. **Acknowledgement target** for reporters (for example, a number of business days).
3. **Encryption** (optional): who controls the key. Leave this out unless confirmed.
4. **Policy URL:** the runbook's disclosure section or a page the owner approves.

## Change to make once the inputs exist (one PR, writer: #1282)

1. Create `platform/apps/web/public/.well-known/security.txt`:
   ```
   Contact: <owner-named contact>
   Expires: <a date less than one year ahead, ISO 8601 with time zone>
   Policy: <owner-approved URL>
   Preferred-Languages: en
   Canonical: https://gefi.io/.well-known/security.txt
   ```
   Add `Encryption:` only if item 3 is confirmed. Do not add a `Hiring:` line.
2. Reduce the root `security.txt` and `security.md` to a pointer to the served file. The following must then print nothing:
   ```bash
   git grep -n -e 'to acknowledge your report' -e '1 business day' -e 'status.gefi.io' -- security.txt security.md platform/
   ```
3. Build the web app and show that `.well-known/security.txt` is in the built `.pages` output and that `/.well-known/*` is in `_routes.json`'s `exclude` list.
   - `package-pages.mjs` (`staticAddresses`) adds every entry of `public/` to `exclude`, dot-folders included, because `readdir` lists them.
   - Verified on 24 December 2026 with a placeholder file: `build:pages` keeps the dot-folder, `_routes.json` excludes `/.well-known/*`, and the local Pages server answers `200` with `text/plain`. The deployed site still needs step 4.
4. After the normal Pages deploy (operator action, not a session action), record:
   ```bash
   curl -i https://gefi.io/.well-known/security.txt
   ```
   Expected result: `200` and `Content-Type: text/plain`, with the owner-named contact.

## What a session must not do

- Publish a contact, key or commitment that the owner has not confirmed.
- Deploy, or run hosted probes beyond the single `curl` above, without the operator's authorization.
