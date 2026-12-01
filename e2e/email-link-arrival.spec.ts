// CK-11491: a tab opened from our email has no saved scan consent and has seen no click. It must still read the results at once, or the visitor never
// sees "Yes, this is my email". The shared fixtures seed consent for every other test (which is why they never saw this): `?cold` leaves it out here.
import { test, expect } from "./fixtures";

const KEY = "11111111-1111-4111-8111-111111111111.1799999999999.signature_value-1";

test("opened from the email: the confirm button appears with no click, and only the opening read says open=1", async ({ page }) => {
  const reads: string[] = [];
  await page.route(/mpt-scan-report\.[^/]+\/api\/scan\/live(\?.*)?$/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    expect(req.headers()["authorization"]).toBe(`Bearer ${KEY}`);
    reads.push(new URL(req.url()).search);
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ items: [], done: false, report_sent: false, verified: true, confirm_required: true, confirmed: false }) });
  });
  await page.goto(`/scan/live?cold=1#v=${KEY}`);
  await expect(page.getByRole("progressbar", { name: "Scan progress" })).toBeVisible({ timeout: 1_000 });   // CK-11643: there from the start
  expect(await page.evaluate(() => window.sessionStorage.getItem("mpt_scan_consent") ?? "")).not.toContain("consentId\":\"e");   // guard: this really is a cold arrival
  // No click, tap or key press anywhere in this test.
  await expect(page.getByRole("button", { name: "Yes, this is my email" })).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => reads.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByTestId("scan-progress-label")).toHaveText(/Waiting for you/);
  expect(reads[0]).toBe("?open=1");
  expect(reads.slice(1).every((s) => s === "")).toBe(true);
});
