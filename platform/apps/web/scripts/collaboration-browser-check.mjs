// #109 collaboration drafts: field-level task errors, form isolation, invitation and remediation journeys,
// navigation/reload persistence, project change, revocation/expiry/no-access, offline recovery and cancellation.
// Run against `GEFI_MODE=demo next dev`: WEB_TEST_URL=http://127.0.0.1:3218 node scripts/collaboration-browser-check.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.WEB_TEST_URL || "http://127.0.0.1:3218";
const output = process.env.WEB_TEST_EVIDENCE || "/tmp/gefi-collaboration-109";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
const errors = [], checks = [];
const ok = (name) => checks.push(name);
try {
  for (const width of [1440, 1024, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(String(error)));
    page.on("dialog", dialog => dialog.accept());
    const activeId = () => page.evaluate(() => document.activeElement?.id);
    const shot = (name) => page.screenshot({ path: `${output}/${width}-${name}.png`, fullPage: true });
    await page.goto(base + "/collaboration");
    const region = page.getByRole("region", { name: "Connected module demo" });
    const invForm = region.getByRole("form", { name: /invitation draft$/ });
    const taskForm = region.getByRole("form", { name: /discuss an exact run and propose remediation$/ });
    const email = invForm.getByLabel("Invitee email");
    const run = taskForm.getByLabel("Source run");
    const discussion = taskForm.getByLabel("Discussion text");
    const remediation = taskForm.getByLabel("Remediation task");
    const reviewTask = taskForm.getByRole("button", { name: "Review source-linked task draft" });
    const reviewInv = invForm.getByRole("button", { name: "Review invitation draft" });
    // Typing before the page runs is lost, so the first step waits until React holds the field.
    await page.waitForFunction(() => Object.keys(document.querySelector("#inv-email") ?? {}).some((key) => key.startsWith("__react")));

    // Invitation errors stay in the invitation form.
    await email.fill("not-an-email");
    await reviewInv.click();
    assert.equal(await activeId(), "inv-email");
    assert.equal(await email.getAttribute("aria-invalid"), "true");
    assert.match(await invForm.locator("#inv-email-help").innerText(), /is not an email address/);
    assert.equal(await invForm.getByRole("alert").count(), 1);
    assert.equal(await taskForm.getByRole("alert").count(), 0);
    assert.equal(await taskForm.locator("[aria-invalid=true]").count(), 0);
    ok(`${width}: an invitation error focuses Invitee email and stays inside the invitation form`);

    // Reported defect: Discussion filled, Remediation empty.
    await run.selectOption("RUN-2292");
    await discussion.fill("Source date needs review.");
    await reviewTask.click();
    assert.equal(await activeId(), "task-remediation");
    assert.equal(await remediation.getAttribute("aria-invalid"), "true");
    assert.equal(await discussion.getAttribute("aria-invalid"), "false");
    assert.equal(await remediation.getAttribute("aria-describedby"), "task-remediation-help");
    assert.equal(await taskForm.locator("#task-remediation-help").innerText(), "Enter the remediation task: the concrete change a reviewer can check and close.");
    assert.equal(await discussion.inputValue(), "Source date needs review.");
    assert.equal(await run.inputValue(), "RUN-2292");
    assert.equal(await invForm.getByRole("alert").count(), 1, "invitation keeps its own error, untouched");
    await shot("defect-remediation-focused");
    ok(`${width}: Discussion filled + Remediation empty → Remediation is focused, aria-invalid and described; Discussion and RUN-2292 kept`);

    // Inverse: Remediation filled, Discussion empty.
    await discussion.fill("");
    await remediation.fill("Check the source date against RUN-2292.");
    await reviewTask.click();
    assert.equal(await activeId(), "task-comment");
    assert.equal(await discussion.getAttribute("aria-invalid"), "true");
    assert.equal(await remediation.getAttribute("aria-invalid"), "false");
    assert.equal(await taskForm.locator("#task-comment-help").innerText(), "Enter the discussion about RUN-2292.");
    assert.equal(await remediation.inputValue(), "Check the source date against RUN-2292.");
    ok(`${width}: inverse case focuses Discussion and keeps the Remediation text and run`);

    // Invitation journey: review shows project, role, scope, timezone and expiry; keep is session-only.
    await email.fill("demo@example.com");
    await invForm.getByLabel("Role").selectOption("reviewer");
    await invForm.getByLabel("Expiry date").fill("2026-12-08");
    await invForm.getByLabel("Expiry time").fill("17:00");
    await invForm.getByLabel("Timezone").selectOption("America/New_York");
    await reviewInv.click();
    assert.equal(await activeId(), "inv-review");
    const invReview = invForm.getByRole("region", { name: "Review invitation draft · not sent" });
    for (const text of ["PRJ-014 · Atlas Runway Plan", "demo@example.com", "Reviewer", "Review packets for selected model runs. Can comment; cannot change data, models or members.",
      "2026-12-08 17:00 America/New_York", "2026-12-08T22:00:00Z", "Local review only. Nothing has been sent, requested or confirmed by a server."])
      await invReview.getByText(text, { exact: true }).waitFor();
    await shot("invitation-review");
    await invForm.getByRole("button", { name: "Keep invitation draft · this session only" }).click();
    await region.getByRole("status").filter({ hasText: "Unsubmitted draft kept in browser memory" }).waitFor();
    ok(`${width}: invitation review shows project, recipient, role, scope, visibility, local and UTC expiry and timezone before keeping`);

    // Remediation journey.
    await discussion.fill("Source date needs review.");
    await reviewTask.click();
    assert.equal(await activeId(), "task-review");
    await taskForm.getByText("RUN-2292 (frozen for this draft)").waitFor();
    await taskForm.getByRole("button", { name: "Keep task draft · this session only" }).click();
    const kept = region.locator("details").filter({ has: page.locator("summary").filter({ hasText: "task · PRJ-014/RUN-2292" }) });
    await kept.locator("summary").click();
    await kept.getByText("Check the source date against RUN-2292.", { exact: true }).waitFor();
    await kept.getByText("MDL-0007 v1.3", { exact: false }).waitFor();
    ok(`${width}: remediation draft is kept with its exact run and version`);

    // Navigate away (client-side) and back: unsaved editor text and kept drafts are preserved.
    await email.fill("next@example.com");
    await discussion.fill("Unsaved follow-up on RUN-2292.");
    await taskForm.getByRole("link", { name: "Inspect RUN-2292 packet" }).click();
    await page.waitForURL((url) => url.pathname === "/reviews" && url.searchParams.get("run") === "RUN-2292");
    assert.equal(new URL(page.url()).searchParams.get("model"), "MDL-0007", "review link keeps the model");
    await page.goBack();
    await page.waitForURL("**/collaboration");
    await email.waitFor();
    await page.waitForFunction(() => document.querySelector("#inv-email")?.value === "next@example.com");
    assert.equal(await discussion.inputValue(), "Unsaved follow-up on RUN-2292.");
    assert.equal(await run.inputValue(), "RUN-2292");
    assert.equal(await region.locator("summary").filter({ hasText: /invitation · PRJ-014|task · PRJ-014\/RUN-2292/ }).count(), 2);
    // Full reload: editor text comes back from this tab's session storage (kept drafts are browser memory and clear).
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#inv-email")?.value === "next@example.com");
    assert.equal(await discussion.inputValue(), "Unsaved follow-up on RUN-2292.");
    await region.getByText("Unsaved text for your projects was restored from this tab.").waitFor();
    ok(`${width}: unsaved invitation and task text survive navigating away and back, and a reload`);

    // Project change: PRJ-014 text is not carried to PRJ-011, and PRJ-011 has no PRJ-014 run to attach.
    await reviewInv.click();
    await invForm.getByRole("region", { name: "Review invitation draft · not sent" }).waitFor();
    await region.locator("#collab-project").selectOption("PRJ-011");
    assert.equal(await invForm.getByRole("region", { name: "Review invitation draft · not sent" }).count(), 0);
    await region.getByRole("status").filter({ hasText: "Text written for PRJ-014 stays with PRJ-014; nothing was moved to PRJ-011." }).waitFor();
    assert.equal(await email.inputValue(), "");
    assert.equal(await run.getAttribute("aria-disabled"), "true");
    assert.equal(await taskForm.locator("#task-sourceRun-help").innerText(), "PRJ-011 has no runs in this session. A run from another project cannot be attached here.");
    await discussion.fill("Discussion for PRJ-011.");
    await remediation.fill("Remediation for PRJ-011.");
    await reviewTask.click();
    assert.equal(await activeId(), "task-sourceRun");
    await email.fill("p11@example.com");
    await region.locator("#collab-project").selectOption("PRJ-014");
    assert.equal(await email.inputValue(), "next@example.com");
    assert.equal(await run.inputValue(), "RUN-2292");
    if (width === 1440) await shot("project-switch");
    ok(`${width}: switching project closes the review, never carries recipient or run across, and restores each project's own text`);

    // Revocation, expiry and no access: open reviews close, nothing can be kept, text is kept.
    const accessSelect = region.locator("#collab-access");
    for (const [condition, pattern] of [["revoked", /was revoked/], ["expired", /has expired/], ["no_access", /do not have access/]]) {
      await reviewInv.click();
      await invForm.getByRole("region", { name: "Review invitation draft · not sent" }).waitFor();
      await accessSelect.selectOption(condition);
      assert.equal(await invForm.getByRole("region", { name: "Review invitation draft · not sent" }).count(), 0);
      await reviewInv.click();
      assert.equal(await activeId(), "inv-block");
      assert.match(await invForm.locator("#inv-block").innerText(), pattern);
      assert.equal(await email.inputValue(), "next@example.com");
      if (width === 1440 && condition === "revoked") await shot("access-revoked");
      await accessSelect.selectOption("active");
    }
    ok(`${width}: revoked, expired and no-access each close the open review and block review with the text kept`);

    // Offline recovery: a review open before going offline cannot be kept; text survives; back online it can.
    await reviewTask.click();
    await taskForm.getByRole("region", { name: "Review task draft · not sent" }).waitFor();
    await context.setOffline(true);
    await region.getByText("Offline. Your text stays in this tab.").waitFor();
    await taskForm.getByRole("button", { name: "Keep task draft · this session only" }).click();
    assert.equal(await activeId(), "task-block");
    assert.match(await taskForm.locator("#task-block").innerText(), /offline/);
    await reviewInv.click();
    assert.equal(await activeId(), "inv-block");
    assert.equal(await discussion.inputValue(), "Unsaved follow-up on RUN-2292.");
    await shot("offline-blocked");
    await context.setOffline(false);
    await region.getByRole("status").filter({ hasText: "Back online." }).waitFor();
    await reviewTask.click();
    await taskForm.getByRole("button", { name: "Keep task draft · this session only" }).click();
    await region.getByRole("status").filter({ hasText: "Unsubmitted draft kept in browser memory" }).waitFor();
    ok(`${width}: offline blocks review and keeping with the text kept; back online the same draft is reviewed and kept`);

    // Cancellation discards only this form's text for this project, and survives reload.
    await invForm.getByRole("button", { name: "Cancel invitation draft" }).click();
    assert.equal(await activeId(), "inv-email");
    assert.equal(await email.inputValue(), "");
    await region.getByRole("status").filter({ hasText: "Invitation draft for PRJ-014 cancelled" }).waitFor();
    assert.equal(await discussion.inputValue(), "Unsaved follow-up on RUN-2292.");
    await page.reload();
    await page.waitForFunction(() => document.querySelector("#task-comment")?.value === "Unsaved follow-up on RUN-2292.");
    assert.equal(await email.inputValue(), "");
    await region.locator("#collab-project").selectOption("PRJ-011");
    assert.equal(await email.inputValue(), "p11@example.com");
    ok(`${width}: cancelling the PRJ-014 invitation discards only that text; the task and PRJ-011 drafts remain after reload`);

    // Session-local labelling and layout.
    await region.getByText("What each action does · all session-local").click();
    await region.getByText("Not available. No invitation, email, permission, task or message is created.").waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no page-level horizontal scroll");
    await shot("session-local-legend");
    ok(`${width}: actions are labelled session-local; no horizontal page scroll`);
    await context.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(`${output}/checks.json`, JSON.stringify({ base, checks }, null, 2) + "\n");
  console.log(checks.map(c => `ok - ${c}`).join("\n"));
} finally {
  await browser.close();
}
