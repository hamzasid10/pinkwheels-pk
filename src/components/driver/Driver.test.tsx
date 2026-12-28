import { describe, it, expect, vi } from "vitest";
import { render, fireEvent, screen, renderHook } from "@testing-library/react";
import { Requests } from "./Requests";
import { periodStart } from "./period";
import { useDriverPwa } from "./useDriverPwa";
vi.mock("@/lib/pink", () => ({ pkr: (v: number) => "Rs " + v }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const offer = {
  id: "1",
  ride_request_id: "2",
  pickup: "Lake City",
  destination: "NETSOL",
  pickup_distance_km: 1,
  distance_km: 31,
  duration_min: 44,
  vehicle: "car" as const,
  negotiated: true,
  negotiation_state: "pending",
  fare: 850,
  quote_fare: 0,
  counter_fare: 0,
  expires_at: new Date(Date.now() + 60000).toISOString(),
  limits: { offer_id: "1", recommended_fare: 850, minimum_fare: 680, maximum_fare: 1020 },
};
const props = {
  busy: false,
  dispatchError: false,
  waiting: "Waiting",
  map: "Driver position",
  now: Date.now(),
  items: [offer],
};
describe("Driver PWA", () => {
  it("enables the Home Screen app while keeping browser mode unchanged", () => {
    const standalone = vi
      .spyOn(window, "matchMedia")
      .mockImplementation((q) => ({ matches: q.includes("standalone") }) as MediaQueryList);
    try {
      expect(renderHook(useDriverPwa).result.current).toBe(true);
      standalone.mockImplementation(() => ({ matches: false }) as MediaQueryList);
      expect(renderHook(useDriverPwa).result.current).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      standalone.mockRestore();
    }
  });
  it.each([
    ["ios", true],
    ["android", false],
    ["unknown", false],
  ] as const)("selects the correct driver UI in the %s shell", (platform, expected) => {
    try {
      vi.stubGlobal("Capacitor", {
        isNativePlatform: () => true,
        getPlatform: () => platform,
      });
      expect(renderHook(useDriverPwa).result.current).toBe(expected);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("enforces server limits before quoting", () => {
    const send = vi.fn();
    render(<Requests {...props} send={send} />);
    fireEvent.click(screen.getByText("Make offer"));
    const input = screen.getByLabelText("Your fare in Rs");
    fireEvent.change(input, { target: { value: "2000" } });
    expect(screen.getByText("Send quote")).toBeDisabled();
    fireEvent.change(input, { target: { value: "900" } });
    fireEvent.click(screen.getByLabelText("Increase fare"));
    fireEvent.click(screen.getByText("Send quote"));
    expect(send).toHaveBeenCalledWith(offer, "driver_quote", 910);
  });
  it("accepts counteroffers at the rider price", () => {
    const send = vi.fn();
    const item = {
      ...offer,
      negotiation_state: "rider_countered",
      counter_fare: 870,
      quote_fare: 900,
    };
    render(<Requests {...props} items={[item]} send={send} />);
    fireEvent.click(screen.getByText("Accept Rs 870"));
    expect(send).toHaveBeenCalledWith(item, "driver_accept_counter", 870);
  });
  it("closes removed requests and shows an interrupted refresh", () => {
    const send = vi.fn();
    const ui = render(<Requests {...props} send={send} />);
    fireEvent.click(screen.getByText("Make offer"));
    ui.rerender(<Requests {...props} items={[]} dispatchError send={send} />);
    expect(screen.queryByText("Send quote")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("Retrying");
    expect(send).not.toHaveBeenCalled();
  });
  it("uses Pakistan dates and Monday as the week boundary", () => {
    const date = new Date("2026-12-27T19:05:00Z");
    expect(periodStart("Today", date)).toBe("2026-12-28");
    expect(periodStart("This week", date)).toBe("2026-12-28");
    expect(periodStart("This month", date)).toBe("2026-12-01");
  });
});
