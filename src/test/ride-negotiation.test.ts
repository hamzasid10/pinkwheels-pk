import { describe, expect, it } from "vitest";
import { adjustOfferFare, canAcceptQuote, validOfferFare } from "../lib/ride-negotiation";

describe("rider fare offers", () => {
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