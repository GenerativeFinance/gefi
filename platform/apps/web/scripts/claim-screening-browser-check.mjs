// #125 retained GF-M12 screening states: the screening-unavailable manual-review queue, a claims
// reviewer (evidence) and a workspace viewer (restricted) demo perspective, by keyboard, with Back and
// reload, at 1440, 1024 and 390 px. Synthetic development data only.
//   WEB_TEST_URL=http://127.0.0.1:3218 CHROMIUM_EXECUTABLE_PATH=... node scripts/claim-screening-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const evidencePattern = /\.jpg|payload [0-9a-f]{12}|matched DV/;
const checked = [];
try {
  for (const width of [1440, 1024, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const external = [];
    page.on("request", (request) => { if (!request.url().startsWith(base)) external.push(request.url()); });
    const main = page.locator("main");
    const claim = page.getByRole("region", { name: /^Claim DV/ });
    const state = page.getByRole("region", { name: /^Screening state/ });
    const claims = page.getByRole("list", { name: "Screened claims" }).locator("li");
    async function activate(locator) {
      await locator.focus();
      assert.ok(await locator.evaluate((el) => el === document.activeElement), `focusable at ${width}`);
      const before = page.url();
      await page.keyboard.press("Enter");
      await page.waitForURL((url) => url.href !== before);
      await page.waitForLoadState("networkidle");
    }

    // 1. Entry from the model page by keyboard; unavailable claims lead the all-claims queue.
    await page.goto(base + "/models/claim-fraud-vision");
    await activate(page.getByRole("link", { name: "Inspect retained claim screening states" }));
    await page.getByRole("heading", { name: "All claims" }).waitFor();
    assert.equal(await claims.count(), 54);
    assert.match(await main.textContent(), /6 claims could not be screened.*not cleared and need manual image review/);
    assert.deepEqual(await claims.evaluateAll(items => items.slice(0, 7).map(item => item.dataset.state)),
      [...Array(6).fill("screening_unavailable"), "referred"]);
    assert.doesNotMatch(await page.getByRole("list", { name: "Screened claims" }).textContent(), /\bCleared\b/);

    // 2. The manual-review queue holds only the six unavailable claims.
    await activate(page.getByRole("navigation", { name: "Screening queue" }).getByRole("link", { name: "Manual review: screening unavailable (6)" }));
    assert.match(page.url(), /\?queue=unavailable$/);
    await page.getByRole("heading", { name: "Manual review: screening unavailable" }).waitFor();
    assert.equal(await claims.count(), 6);
    for (const text of await claims.allTextContents()) assert.match(text, /missing_hash_copy · Screening unavailable · not cleared/);

    // 3. Reviewer opens one: no clearance, missing inputs named, manual-review recovery, evidence shown.
    await activate(page.getByRole("link", { name: "DV2.claim.missing_hash_copy" }));
    assert.match(page.url(), /\?claim=DV2\.claim\.missing_hash_copy&queue=unavailable$/);
    await claim.waitFor();
    const stateText = await state.textContent();
    assert.match(stateText, /Screening unavailable · not cleared/);
    assert.match(stateText, /Missing inputs: perceptual hash, capture metadata \(EXIF\)\./);
    assert.match(stateText, /Next step: Route to manual image review.*Draw no adverse inference/);
    assert.match(await claim.textContent(), /DV2\.missing_hash_copy\.jpg.*Perceptual hash not supplied · capture metadata absent/);

    // 4. Restricted viewer: same state and recovery, no files, digests or matches.
    await activate(page.getByRole("navigation", { name: "Demo perspective" }).getByRole("link", { name: "Workspace viewer" }));
    assert.match(page.url(), /&as=viewer$/);
    await claim.waitFor();
    await page.getByRole("note").filter({ hasText: "Image evidence is withheld for the Workspace viewer perspective" }).waitFor();
    assert.match(await state.textContent(), /not cleared.*Route to manual image review/);
    assert.doesNotMatch(await claim.textContent(), evidencePattern);
    assert.equal(await page.getByRole("link", { name: "Workspace viewer" }).getAttribute("aria-current"), "true");

    // 5. Back returns to the reviewer view; reload keeps the restricted view; return keeps the queue.
    await page.goBack();
    await page.waitForURL(/queue=unavailable$/);
    await page.getByRole("link", { name: "Claims reviewer" }).and(page.locator('[aria-current="true"]')).waitFor();
    assert.match(await claim.textContent(), /\.jpg/);
    await page.goForward();
    await page.waitForURL(/as=viewer$/);
    await page.reload();
    await claim.waitFor();
    assert.doesNotMatch(await claim.textContent(), evidencePattern);
    await activate(page.getByRole("link", { name: "Return to manual review: screening unavailable" }));
    assert.match(page.url(), /\?queue=unavailable&as=viewer$/);

    // 6. A referral reads as human review, not a finding; a no-rule claim reads as not a clearance.
    await page.goto(base + "/models/claim-fraud-vision/screening?claim=DV0.claim.authorized_device_reencode");
    await claim.waitFor();
    assert.match(await state.textContent(), /Referred for human review · not a fraud finding.*Automated denial is not supported/);
    assert.match(await claim.textContent(), /DV0\.authorized_device_reencode matched DV0\.original at hash distance 0 · files differ/);
    await page.goto(base + "/models/claim-fraud-vision/screening?claim=DV0.claim.crop_8pct&as=viewer");
    await claim.waitFor();
    assert.match(await state.textContent(), /No rule triggered · not a clearance/);
    assert.doesNotMatch(await state.textContent(), /Missing inputs|Next step/);

    // 7. A forged perspective, unknown queue or claim is unavailable and shows no evidence.
    for (const query of ["?claim=DV2.claim.missing_hash_copy&as=admin", "?queue=cleared", "?claim=DVX", "?claim=a&claim=b"]) {
      await page.goto(base + "/models/claim-fraud-vision/screening" + query);
      await page.getByText("Screening record unavailable").waitFor();
      assert.equal(await claim.count(), 0, query);
      assert.doesNotMatch(await main.textContent(), evidencePattern, query);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `no horizontal overflow at ${width} (${overflow}px)`);
    if (process.env.SCREENSHOT_DIR) {
      await page.goto(base + "/models/claim-fraud-vision/screening?claim=DV2.claim.missing_hash_copy&queue=unavailable");
      await claim.screenshot({ path: `${process.env.SCREENSHOT_DIR}/claim-screening-${width}.png` });
    }
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    checked.push(width);
    await page.close();
  }
  console.log(`claim screening check passed at ${checked.join(", ")}`);
} finally {
  await browser.close();
}
