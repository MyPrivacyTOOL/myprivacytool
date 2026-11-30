import { test, expect, type Page } from "./fixtures";
import fs from "node:fs";
import path from "node:path";

// MPC-7471-F1 follow-up: with the honest tiles on (?hex_v2=1) the scan-complete dialog still opens once, with the counts-only risk profile.
// Hermetic: fixtures.ts aborts every non-local request, so nothing is sent or saved. Screenshot timing: T0 = the dialog first visible.
const SHOTS = process.env.MPC_7471_SHOTS_DIR || path.join("test-results", "mpc-7471-f1-tiles");

// MPC-11738: the real browser's WebRTC answer depends on the machine (a CI runner with a routable address and UDP egress reports a "leak",
// a laptop behind mDNS does not), which made this spec pass or fail with the runner. Pin it: the page always sees one private and one public
// candidate, the worst case for the DNS-leak path, so any dialog it opens during the scan opens every run.
async function pinLeakingWebRtc(page: Page) {
  await page.addInitScript(() => {
    class LeakingRTC {
      onicecandidate: ((e: { candidate: { candidate: string } | null }) => void) | null = null;
      createDataChannel() { return {}; }
      async createOffer() { return {}; }
      async setLocalDescription() {
        setTimeout(() => {
          this.onicecandidate?.({ candidate: { candidate: "candidate:1 1 udp 1 192.168.1.20 5000 typ host" } });
          this.onicecandidate?.({ candidate: { candidate: "candidate:2 1 udp 1 203.0.113.7 5000 typ srflx" } });
          this.onicecandidate?.({ candidate: null });
        }, 0);
      }
      close() {}
    }
    (window as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = LeakingRTC;
  });
}

// Drives the scan until the completion dialog is up. Never relies on tile order or count: it waits for the completion test id, and while
// waiting it closes anything else that opened (by that dialog's own accessible name, not by index) and records it, so the test can fail
// loudly if a dialog that should not open during a scan did. role=alertdialog is the "is this a guess" prompt that belongs to the scan.
async function finishScan(page: Page): Promise<string[]> {
  await page.goto("/?hex_v2=1&view=grid");
  await expect(page.getByTestId("risk-profile")).toBeVisible({ timeout: 30_000 });
  const tiles = page.locator('[role="list"][aria-label="Detected data points"] [role="button"]');
  const complete = page.getByTestId("scan-complete-dialog");
  const guess = page.getByRole("alertdialog");
  const stray: string[] = [];
  for (let i = 0, n = 0; i < 1500; i++) {
    if (await complete.count()) return stray;
    if (await guess.count()) { await guess.getByRole("button").first().click({ force: true }).catch(() => {}); continue; }
    const others = page.locator('[role="dialog"]:not([data-testid="scan-complete-dialog"])');
    if (await others.count()) {
      const name = (await others.first().getAttribute("aria-label").catch(() => null)) ?? ((await others.first().locator("h1,h2,[id]").first().textContent().catch(() => "")) ?? "").trim();
      stray.push(name || "(unnamed dialog)");
      await page.keyboard.press("Escape");
      await expect(others).toHaveCount(0, { timeout: 5000 });
      continue;
    }
    const count = await tiles.count();
    if (count) {
      const tile = tiles.nth(n % count);
      // force:true skips Playwright's hit test, so on mobile a tile under the fixed header would click the Help button instead (it opens
      // a dialog by itself in the test's eyes). Scroll the tile to the middle and only click it if it is the element at its own centre.
      const open = await tile.evaluate((el) => {
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && el.contains(hit);
      }).catch(() => false);
      if (open) await tile.click({ force: true }).catch(() => {});
      n++;
    }
    else await page.waitForTimeout(300);
    if (n % 12 === 0) await page.waitForTimeout(150); // let the next reveal wave animate in
  }
  return stray;
}

test("honest tiles: completion opens exactly one counts-only dialog that stays open", async ({ page }, testInfo) => {
  test.setTimeout(420_000);
  fs.mkdirSync(SHOTS, { recursive: true });
  const kind = testInfo.project.name;
  await pinLeakingWebRtc(page);
  const stray = await finishScan(page);
  // With the honest tiles on, the DNS-leak guide opens only from the visitor pressing "See how to fix"; it must not open by itself over the scan (MPC-11738).
  expect(stray, "dialogs that opened by themselves during the scan").toEqual([]);

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const t0 = await page.evaluate(() => performance.now());
  await expect(dialog).toHaveCount(1);
  await expect(dialog).toHaveAccessibleName("You finished your scan");

  // counts only: no score, percentage, ratio or band label inside the dialog
  const result = page.getByTestId("scan-complete-result");
  await expect(result).toContainText("Your risk profile");
  await expect(result).toContainText(/\d+ clear/);
  await expect(result).toContainText(/not checked yet/);
  const text = (await dialog.textContent()) ?? "";
  expect(text).not.toMatch(/\/100|exposure score|coverage|\bHigh\b|\bMedium\b|\bLow\b|\d+%|\d+ of \d+/);

  // same form and consent as the classic dialog
  await expect(page.getByRole("button", { name: /no thanks/i })).toBeVisible();
  for (const box of await page.getByRole("checkbox").all()) await expect(box).not.toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const profile = ((await result.textContent()) ?? "").trim();

  const shotAt = async (ms: number) => {
    await page.waitForFunction(([start, wait]) => performance.now() - (start as number) >= (wait as number), [t0, ms] as const);
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(result).toHaveText(profile);
    await page.screenshot({ path: path.join(SHOTS, `${kind}-t${String(ms / 1000).padStart(2, "0")}s.png`) });
  };
  await shotAt(0);
  await shotAt(2000);
  await shotAt(10_000);

  for (let i = 0; i < 10; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForTimeout(3000);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
