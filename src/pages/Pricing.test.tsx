import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderPage, jsonResponse } from "@/test/render";
import Pricing from "./Pricing";
import { resetFunnelForTests } from "@/lib/analytics";

// CK-11491: pricing_view and checkout_start check the consent gate in the app, so these tests hold both consents.
const gate = vi.hoisted(() => ({ open: true }));
vi.mock("@/lib/cookieConsent", async (orig) => ({ ...(await orig<typeof import("@/lib/cookieConsent")>()), hasConsent: () => gate.open }));
vi.mock("@/lib/scanConsent", async (orig) => ({ ...(await orig<typeof import("@/lib/scanConsent")>()), hasScanConsent: () => gate.open }));

let gtag: ReturnType<typeof vi.fn>;
const eventNames = () => gtag.mock.calls.filter((c) => c[0] === "event").map((c) => c[1]);

beforeEach(() => {
  gtag = vi.fn();
  window.gtag = gtag;
  gate.open = true;
  resetFunnelForTests();
});
afterEach(() => {
  delete window.gtag;
});

describe("Pricing analytics (MPC-7376)", () => {
  it("fires pricing_view once on load, with channel and utm_source", () => {
    renderPage(<Pricing />);
    expect(eventNames()).toEqual(["pricing_view"]);
    expect(gtag).toHaveBeenLastCalledWith("event", "pricing_view", { channel: "direct", utm_source: "(none)" });
  });

  it("CK-11491: a paid plan fires checkout_start as waitlist; the business link does not", () => {
    renderPage(<Pricing />);
    fireEvent.click(screen.getByRole("link", { name: "Talk to us about business plans" }));
    expect(eventNames()).not.toContain("checkout_start");
    fireEvent.click(screen.getAllByRole("button", { name: "Choose plan" })[1]);
    expect(gtag).toHaveBeenCalledWith("event", "checkout_start", { channel: "direct", utm_source: "(none)", plan: "pro", checkout_mode: "waitlist" });
  });

  it("CK-11491: without consent neither funnel event is handed to gtag", () => {
    gate.open = false;
    renderPage(<Pricing />);
    fireEvent.click(screen.getAllByRole("button", { name: "Choose plan" })[1]);
    expect(eventNames()).not.toContain("pricing_view");
    expect(eventNames()).not.toContain("checkout_start");
  });

  it("fires pricing_plan_click with the plan and destination", () => {
    renderPage(<Pricing />);
    fireEvent.click(screen.getAllByRole("button", { name: "Choose plan" })[1]);
    expect(gtag).toHaveBeenCalledWith("event", "pricing_plan_click", {
      plan: "pro",
      cta_location: "pricing_card",
      destination: "#waitlist",
    });
    expect(screen.getByRole("dialog", { name: "Paid plans are in design" })).toBeInTheDocument();
    expect(screen.getByLabelText("Plan")).toHaveValue("Pro");
  });

  // CK-7721 C: real plan interest, the only valid price evidence while payment is in design. No personal data in the event.
  it("fires pricing_plan_click for the business quote link", () => {
    renderPage(<Pricing />);
    fireEvent.click(screen.getByRole("link", { name: "Talk to us about business plans" }));
    expect(gtag).toHaveBeenLastCalledWith("event", "pricing_plan_click", { plan: "business", cta_location: "pricing_card", destination: "/business" });
  });

  it("sends nothing and does not throw when analytics consent was not given (no gtag)", () => {
    delete window.gtag;
    renderPage(<Pricing />);
    expect(() => fireEvent.click(screen.getByRole("link", { name: "Talk to us about business plans" }))).not.toThrow();
    expect(() => fireEvent.click(screen.getAllByRole("button", { name: "Choose plan" })[1])).not.toThrow();
    expect(gtag).not.toHaveBeenCalled();
  });
});

describe("Pricing waitlist (MPC-7626)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("submits to HubSpot with the plan in the pricing-waitlist source tag and fires pricing_waitlist_signup", async () => {
    const f = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal("fetch", f);
    const user = userEvent.setup();
    renderPage(<Pricing />);
    await user.click(screen.getAllByRole("button", { name: "Choose plan" })[2]);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.selectOptions(screen.getByLabelText("Plan"), "Executive");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Notify me" }));
    await waitFor(() => expect(eventNames()).toContain("pricing_waitlist_signup"));
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/submit/246502821/");
    const fields = Object.fromEntries(JSON.parse(init.body as string).fields.map((x: { name: string; value: string }) => [x.name, x.value]));
    expect(fields).toMatchObject({
      email: "ada@example.com", plan_interest: "executive", source_tag: "pricing-waitlist-executive", consent_source: "pricing_waitlist",
    });
    expect(gtag).toHaveBeenCalledWith("event", "pricing_waitlist_signup", expect.objectContaining({ plan: "executive" }));
  });

  it("blocks submit without consent and does not call HubSpot", async () => {
    const f = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal("fetch", f);
    const user = userEvent.setup();
    renderPage(<Pricing />);
    await user.click(screen.getAllByRole("button", { name: "Choose plan" })[2]);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.click(screen.getByRole("button", { name: "Notify me" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tick the box");
    expect(f).not.toHaveBeenCalled();
    expect(eventNames()).not.toContain("pricing_waitlist_signup");
  });

  it("shows the FAQ block", () => {
    renderPage(<Pricing />);
    expect(screen.getByText("Can I cancel anytime?")).toBeInTheDocument();
    expect(screen.getByText("What data do you keep if I sign up for notification?")).toBeInTheDocument();
  });

  it("explains what paid removal looks like and says payment is in design", () => {
    renderPage(<Pricing />);
    expect(screen.getByText("What would paid removal look like?")).toBeInTheDocument();
    expect(screen.getByText(/Payment is in design, so choosing a plan today/)).toBeInTheDocument();
  });
});

describe("Pricing A/B tests (MPC-7638)", () => {
  beforeEach(() => window.sessionStorage.clear());
  afterEach(() => window.history.replaceState({}, "", "/"));

  it("serves the control and sends no experiment events while the tests are off", () => {
    renderPage(<Pricing />);
    expect(screen.getByRole("heading", { level: 1, name: "Pricing" })).toBeTruthy();
    expect(screen.queryByText("The scan is free and needs no credit card.")).toBeNull();
    expect(eventNames()).toEqual(["pricing_view"]);
  });

  it("shows forced variants without counting them", () => {
    // The hook reads window.location.search, not the router, so set the real URL.
    window.history.replaceState({}, "", "/pricing?ab_pricing_headline=free_first&ab_pricing_cta=notify_text&ab_pricing_social_proof=above_plans");
    renderPage(<Pricing />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Know your exposure for free. Wipe your footprints with a plan.");
    expect(screen.getAllByRole("button", { name: /^Get this plan/ })).toHaveLength(3);
    expect(screen.getByText("The scan is free and needs no credit card.")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /^Get this plan/ })[0]);
    expect(eventNames()).toEqual(["pricing_view", "pricing_plan_click", "checkout_start"]);
    expect(gtag).toHaveBeenCalledWith("event", "pricing_plan_click", expect.not.objectContaining({ ab_pricing_cta: expect.anything() }));
  });
});

describe("Pricing removal billing (MPC-11660)", () => {
  it("states the billing rule in words, quotes no price in code and sells nothing that is not live", () => {
    renderPage(<Pricing />);
    const section = screen.getByTestId("pricing-removal-billing");
    expect(section.textContent).toMatch(/only for a listing that is confirmed removed/);
    expect(section.textContent).toMatch(/still listed, or that we could not confirm, is never charged/);
    expect(section.querySelector('[data-feature="F4"]')).not.toBeNull();
    expect(section.textContent).toMatch(/Removal is not open yet/);
  });

  // MPC-11660: the rule a buyer can compute, with every figure read from the plans data and none typed in the page source.
  it("states first listing, each additional listing and the per-case cap, from the plans data", () => {
    renderPage(<Pricing />);
    const rule = screen.getByTestId("pricing-removal-rule").textContent ?? "";
    expect(rule).toContain("HK$250 for the first listing");
    expect(rule).toContain("plus HK$50 for each additional listing");
    expect(rule).toContain("never more than HK$700 for one case");
    expect(rule).toContain("Not a subscription");
    expect(screen.getByTestId("pricing-removal-examples").textContent).toBe("1 confirmed listing: HK$2502 confirmed listings: HK$3003 confirmed listings: HK$350");
  });

  it("shows the per-case plan once, in its own section, not as a monthly card", () => {
    renderPage(<Pricing />);
    expect(screen.queryByRole("heading", { level: 2, name: "Removal" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Choose plan" })).toHaveLength(3);
  });

  it("no longer offers the family add-on or claims monitoring (unbuilt)", () => {
    renderPage(<Pricing />);
    expect(screen.queryByRole("heading", { name: /family members/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(/keep it off|\$5\/month/);
  });
});
