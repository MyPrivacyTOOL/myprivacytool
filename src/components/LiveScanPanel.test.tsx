// MPC-8452: the live results under the thank-you: items appear as the Worker finishes them, only redacted facts are shown, polling stops when done,
// when the key is refused, and while the tab is hidden; a result is never taken away.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import LiveScanPanel from "./LiveScanPanel";

const snap = (items: unknown[], done = false) => ({ ok: true, status: 200, json: async () => ({ items, done, report_sent: false }) }) as unknown as Response;
const NAME = { id: "email-name", label: "Name in your address", status: "found" };
const PROV = { id: "email-provider", label: "Mail provider and domain", status: "clear" };
const PROF = { id: "email-profile", label: "Public profile or avatar", status: "not_checked" };

let calls: string[];
beforeEach(() => { vi.useFakeTimers(); calls = []; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const stubFetch = (...responses: (Response | (() => Response))[]) => {
  let i = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(String(url)); const r = responses[Math.min(i++, responses.length - 1)]; return typeof r === "function" ? r() : r; }));
};
const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

describe("LiveScanPanel", () => {
  it("shows Alice, then each result as it lands, and stops polling once everything is in", async () => {
    stubFetch(snap([]), snap([NAME]), snap([NAME, PROV, PROF], true));
    render(<LiveScanPanel token="tok.1.sig" />);
    expect(screen.getByAltText(/Alice drawing back a curtain/)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/having a look/);
    await advance(1100);
    expect(screen.queryByText("Name in your address")).toBeNull();
    await advance(3000);
    expect(screen.getByText("Name in your address")).toBeTruthy();
    expect(screen.getByText("Looks like it contains a name")).toBeTruthy();   // MPC-9835: per-row wording
    expect(screen.getByRole("status").textContent).toMatch(/found something/i);
    await advance(3000);
    expect(screen.getByText("Nothing seen in the places we looked")).toBeTruthy();
    expect(screen.getByText("Could not check this one")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/fuller report is on its way/);
    const n = calls.length;
    await advance(30000);
    expect(calls.length).toBe(n);
    expect(calls[0]).toContain("/api/scan/live?t=tok.1.sig");
  });

  // MPC-9835: wording approved by Chris 2026-11-07. Exact strings, per row, for found and clear.
  it.each([
    ["email-name", "Looks like it contains a name", "No name spotted"],
    ["email-profile", "A public picture exists for this address", "No public picture found"],
    ["email-libravatar", "A public picture exists here too", "No public picture found"],
    ["email-domain-record", "Owner details are visible in the public record", "Owner details hidden, or a shared mail domain"],
    ["email-github-commits", "This address appears in public code changes on GitHub", "Not seen (GitHub only indexes some changes)"],
  ])("%s shows its approved text for found and for clear", async (id, foundText, clearText) => {
    stubFetch(snap([{ id, label: "Row", status: "found" }], true));
    const a = render(<LiveScanPanel token="t" />);
    await advance(1100);
    expect(screen.getByText(foundText)).toBeTruthy();
    expect(screen.queryByText("Found something")).toBeNull();
    a.unmount();
    stubFetch(snap([{ id, label: "Row", status: "clear" }], true));
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    expect(screen.getByText(clearText)).toBeTruthy();
    expect(screen.queryByText("Nothing seen in the places we looked")).toBeNull();
  });

  it("the mail-provider row reads 'Provider identified', is quiet, and never counts as a finding", async () => {
    stubFetch(snap([{ id: "email-provider", label: "Mail provider and domain", status: "found" }]), snap([{ id: "email-provider", label: "Mail provider and domain", status: "found" }], true));
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    const text = screen.getByText("Provider identified");
    expect(text.className).toContain("text-muted-foreground");
    expect(text.className).not.toContain("font-semibold");
    expect(screen.queryByText("Found something")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/having a look/);   // not "I have found something"
    expect(screen.getByRole("status").textContent).not.toMatch(/found something/i);
    await advance(3100);
    expect(screen.getByRole("status").textContent).toMatch(/fuller report is on its way/);
  });

  it("a real finding next to the provider row still raises 'I have found something'", async () => {
    stubFetch(snap([{ id: "email-provider", label: "Mail provider and domain", status: "found" }, NAME]));
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    expect(screen.getByRole("status").textContent).toMatch(/I have found something/);
  });

  it("unknown ids and 'not checked' keep the generic text", async () => {
    stubFetch(snap([{ id: "email-something-new", label: "A new row", status: "found" }, { id: "email-name", label: "Name in your address", status: "not_checked" }], true));
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    expect(screen.getByText("Found something")).toBeTruthy();
    expect(screen.getByText("Could not check this one")).toBeTruthy();
  });

  it("never takes a result away if a later read comes back shorter", async () => {
    stubFetch(snap([NAME, PROV]), snap([NAME]), snap([NAME]));
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    expect(screen.getByText("Mail provider and domain")).toBeTruthy();
    await advance(6000);
    expect(screen.getByText("Mail provider and domain")).toBeTruthy();
  });

  it("stops when the key is refused (expired or forged)", async () => {
    stubFetch({ ok: false, status: 401, json: async () => ({}) } as unknown as Response);
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    const n = calls.length;
    await advance(30000);
    expect(calls.length).toBe(n);
  });

  it("keeps trying through a network error or a busy server", async () => {
    stubFetch(() => { throw new TypeError("Failed to fetch"); }, { ok: false, status: 500, json: async () => ({}) } as unknown as Response, snap([NAME]));
    render(<LiveScanPanel token="t" />);
    await advance(1100 + 3000 + 3000);
    expect(screen.getByText("Name in your address")).toBeTruthy();
  });

  it("asks nothing while the tab is hidden", async () => {
    stubFetch(snap([NAME]));
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    render(<LiveScanPanel token="t" />);
    await advance(10000);
    expect(calls.length).toBe(0);
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    await advance(3100);
    expect(calls.length).toBeGreaterThan(0);
  });

  it("ignores malformed items and shows no values", async () => {
    stubFetch(snap([NAME, { id: 5 }, { id: "x", label: "y", status: "weird" }, { ...PROV, value: "secret@x.com", details: "private" }]));
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    expect(screen.getByText("Name in your address")).toBeTruthy();
    expect(screen.getByText("Mail provider and domain")).toBeTruthy();
    expect(screen.queryByText(/secret@x.com|private/)).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  // CK-11491: only the read made when the page is opened may count as a report view.
  it("email view: asks with open=1 only until one read succeeds, also after a failed first read", async () => {
    const busy = { ok: false, status: 429, json: async () => ({}) } as unknown as Response;
    stubFetch(busy, snap([NAME], true), snap([NAME], true), snap([NAME], true));
    render(<LiveScanPanel token="11111111-1111-4111-8111-111111111111.1799999999999.sig_value" kind="verified" />);
    await advance(1100);
    await advance(3100);
    await advance(30100);
    await advance(30100);
    expect(calls.length).toBeGreaterThanOrEqual(4);
    expect(calls[0]).toMatch(/\/api\/scan\/live\?open=1$/);   // refused by a busy server: still opening
    expect(calls[1]).toMatch(/\/api\/scan\/live\?open=1$/);   // the first read that succeeds
    for (const u of calls.slice(2)) expect(u).toMatch(/\/api\/scan\/live$/);
  });

  // CK-11643: the green progress bar.
  const answer = (items: unknown[], extra: Record<string, unknown> = {}) => ({ ok: true, status: 200, json: async () => ({ items, expected: 3, done: false, report_sent: false, ...extra }) }) as unknown as Response;
  const bar = () => screen.getByRole("progressbar", { name: "Scan progress" });
  const label = () => screen.getByTestId("scan-progress-label").textContent ?? "";

  it("progress bar: there at once, then finished out of expected, full only when the server says done", async () => {
    stubFetch(answer([NAME]), answer([NAME, PROV, PROF]), answer([NAME, PROV, PROF], { done: true }));
    render(<LiveScanPanel token="t" />);
    expect(bar().getAttribute("aria-valuenow")).toBeNull();   // nothing known yet: no number is claimed
    expect(label()).toMatch(/^Opening your results\./);
    await advance(1100);
    expect(bar().getAttribute("aria-valuenow")).toBe("33");
    expect(label()).toContain("1 of 3 checks finished");
    await advance(3000);
    expect(bar().getAttribute("aria-valuenow")).toBe("99");   // all rows in, but the server has not said done
    await advance(3000);
    expect(bar().getAttribute("aria-valuenow")).toBe("100");
    expect(label()).toBe("All checks finished. Next: your report email.");
    expect(screen.getByTestId("live-scan").textContent).not.toContain("%");
  });

  it("progress bar: time alone never moves it, and silence is said after 15 seconds", async () => {
    const down = { ok: false, status: 500, json: async () => ({}) } as unknown as Response;
    stubFetch(answer([NAME]), down);
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    await advance(12000);
    expect(bar().getAttribute("aria-valuenow")).toBe("33");
    expect(label()).not.toMatch(/No answer/);
    await advance(5000);
    expect(label()).toMatch(/^No answer for 15 seconds\. Still trying\./);
    expect(screen.getAllByText(/No answer for 15 seconds/)).toHaveLength(1);
    expect(bar().getAttribute("aria-valuenow")).toBe("33");
  });

  it("progress bar: waiting for the confirm click is named, and the bar says the page stopped after it gives up", async () => {
    stubFetch(answer([NAME], { confirm_required: true, confirmed: false }));
    const a = render(<LiveScanPanel token="11111111-1111-4111-8111-111111111111.1799999999999.sig_value" kind="verified" />);
    await advance(1100);
    expect(label()).toBe("Waiting for you: press \u201cYes, this is my email\u201d.");
    expect(screen.getByRole("button", { name: "Yes, this is my email" })).toBeTruthy();
    a.unmount();
    stubFetch({ ok: false, status: 500, json: async () => ({}) } as unknown as Response);
    render(<LiveScanPanel token="t" />);
    await advance(1000 + 100 * 3000 + 2000);
    expect(label()).toBe("This screen has stopped checking. Look for our email in your inbox.");
  });

  it("progress bar: gone when the link has expired", async () => {
    stubFetch({ ok: false, status: 401, json: async () => ({}) } as unknown as Response);
    render(<LiveScanPanel token="t" />);
    await advance(1100);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/This link has expired/);
  });
});
