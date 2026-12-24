import { describe, expect, it } from "vitest";
import { adjustOfferFare, canAcceptQuote, fareBounds, validOfferFare } from "../lib/ride-negotiation";

describe("rider fare offers", () => {
  it("limits rider reduction and driver increase to 20% of recommended fare", () => {
    const { minimum, maximum } = fareBounds(1000, 200);
    expect(minimum).toBe(800);
    expect(maximum).toBe(1200);
    expect(validOfferFare(799, minimum, maximum)).toBe(false);
    expect(validOfferFare(800, minimum, maximum)).toBe(true);
    expect(validOfferFare(1200, minimum, maximum)).toBe(true);
    expect(validOfferFare(1201, minimum, maximum)).toBe(false);
    expect(adjustOfferFare(805, 1000, -10, minimum, maximum)).toBe(800);
    expect(adjustOfferFare(1195, 1000, 10, minimum, maximum)).toBe(1200);
  });
  it("rounds bounds inward to whole PKR and preserves the configured minimum", () => {
    expect(fareBounds(101, 1)).toEqual({ minimum: 81, maximum: 121 });
    expect(fareBounds(1000, 950)).toEqual({ minimum: 950, maximum: 1200 });
  });
  it("adjusts quick fares and preserves the configured minimum", () => {
    expect(adjustOfferFare(500, 500, -50, 100)).toBe(450);
    expect(adjustOfferFare(500, 500, 20, 100)).toBe(520);
    expect(adjustOfferFare(500, 500, 50, 100)).toBe(550);
    expect(adjustOfferFare(500, 500, 100, 100)).toBe(600);
    expect(adjustOfferFare(120, 500, -50, 100)).toBe(100);
    expect(adjustOfferFare(NaN, 500, 20, 100)).toBe(520);
  });
  it("uses the configured minimum and integer PKR fares", () => {
    expect(validOfferFare(199, 200)).toBe(false);
    expect(validOfferFare(200, 200)).toBe(true);
    expect(validOfferFare(850.5, 200)).toBe(false);
    expect(validOfferFare(0, 0)).toBe(false);
  });
  it("allows selection only of a current driver quote, not an unanswered counter", () => {
    const now = Date.parse("2026-12-24T14:00:00Z");
    const expires = "2026-12-24T14:01:00Z";
    expect(canAcceptQuote("driver_quoted", expires, now)).toBe(true);
    expect(canAcceptQuote("rider_countered", expires, now)).toBe(false);
    expect(canAcceptQuote("awaiting_driver", expires, now)).toBe(false);
    expect(canAcceptQuote("driver_quoted", expires, now + 60000)).toBe(false);
  });
});