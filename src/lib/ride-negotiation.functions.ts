import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const riderQuotes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ rideId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase.rpc("rider_driver_quotes", { _ride: data.rideId });
    if (error) throw new Error("Driver offers couldn't load. Please try again.");
    return rows ?? [];
  });

export const driverNegotiationOffers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("driver_negotiation_offers");
    if (error) throw new Error("Incoming offers couldn't load. Please try again.");
    const { data: limits, error: limitsError } = await context.supabase.rpc("driver_offer_fare_limits");
    if (limitsError) throw new Error("Fare limits couldn't load. Please try again.");
    return (data ?? []).map((offer) => ({ ...offer, limits: limits?.find((limit) => limit.offer_id === offer.id) ?? null }));
  });

export const negotiateOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    offerId: z.string().uuid(),
    action: z.enum(["driver_quote", "rider_counter", "rider_accept", "driver_accept_counter", "decline"]),
    fare: z.number().int().positive().max(2147483647).nullable(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rideId, error } = await context.supabase.rpc("negotiate_ride_offer", {
      _offer: data.offerId, _action: data.action, ... (data.fare !== null ? { _fare: data.fare } : {}),
    });
    if (error) throw new Error(error.message);
    return rideId;
  });