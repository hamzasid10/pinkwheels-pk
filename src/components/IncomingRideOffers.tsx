import { Requests,type Action } from "./driver/Requests";
import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { dispatchLog, offerSeconds } from "@/lib/ride-dispatch";
import { pkr } from "@/lib/pink";
import { driverNegotiationOffers, negotiateOffer } from "@/lib/ride-negotiation.functions";
import { validOfferFare } from "@/lib/ride-negotiation";
import { Input } from "@/components/ui/input";

export function IncomingRideOffers({ uid, enabled, mobile }: { mobile?: {map:ReactNode; waiting:ReactNode}; uid: string | undefined; enabled: boolean }) {
  const [dispatchError,setDispatchError]=useState(false);
  const qc = useQueryClient();
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const read = useServerFn(driverNegotiationOffers);
  const negotiate = useServerFn(negotiateOffer);
  const negotiation = useMutation({ mutationFn: (input: { data: { offerId: string; action: Action; fare: number|null } }) => negotiate(input),
    onSuccess: (_, variables) => { toast.success(variables.data.action === "decline" ? "Request declined" : variables.data.action === "driver_accept_counter" ? "Ride accepted" : "Quote sent — waiting for rider"); void qc.invalidateQueries({ queryKey: ["incoming-offers", uid] }); void qc.invalidateQueries({ queryKey: ["driver-rides", uid] }); },
    onError: (error) => { toast.error(error.message); void qc.invalidateQueries({ queryKey: ["incoming-offers", uid] }); },
  });
  const offers = useQuery({
    queryKey: ["incoming-offers", uid], enabled: !!uid && enabled,
    queryFn: () => read(),
  });
  useEffect(() => {
    if (!uid || !enabled) return;
    let live = true;
    const refresh = async () => {
      const { error } = await supabase.rpc("dispatch_tick", {});
      if(live) setDispatchError(!!error);
      if (error) dispatchLog("dispatch failed", error.message);
      if (live) void qc.invalidateQueries({ queryKey: ["incoming-offers", uid] });
    };
    const channel = supabase.channel(`offers-${uid}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ride_offers", filter: `driver_id=eq.${uid}` }, (payload) => {
        dispatchLog("incoming offer", payload.new);
        void qc.invalidateQueries({ queryKey: ["incoming-offers", uid] });
        void qc.invalidateQueries({ queryKey: ["driver-rides", uid] });
      }).subscribe((status) => { dispatchLog("subscription", status); if (status === "SUBSCRIBED") void refresh(); });
    void refresh();
    const timer = setInterval(() => { setNow(Date.now()); }, 1000);
    const fallback = setInterval(refresh, 3000);
    return () => { live = false; clearInterval(timer); clearInterval(fallback); void supabase.removeChannel(channel); };
  }, [uid, enabled, qc]);

  async function respond(id: string, accept: boolean) {
    if (busy) return;
    setBusy(id);
    try {
      const { error } = await supabase.rpc("respond_ride_offer", { _offer: id, _accept: accept });
      if (error) throw error;
      dispatchLog(accept ? "driver accepted" : "driver declined", id);
      toast.success(accept ? "Ride accepted" : "Offer declined");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Couldn't respond to the offer."); }
    finally { setBusy(null); void qc.invalidateQueries({ queryKey: ["incoming-offers", uid] }); void qc.invalidateQueries({ queryKey: ["driver-rides", uid] }); }
  }
  if (!enabled) return null;
  if (offers.isError) return <p role="alert" className="text-sm text-destructive">Incoming requests couldn't load. <Button size="sm" variant="outline" onClick={() => offers.refetch()}>Try again</Button></p>;
  const pending = (offers.data ?? []).filter((offer) => offerSeconds(offer.expires_at, now) > 0);
  if (mobile) return offers.isLoading ? <p role="status">Checking for requests…</p> :
    <Requests {...mobile} items={pending} now={now} busy={!!busy||negotiation.isPending} dispatchError={dispatchError}
      send={(offer,action,fare)=>offer.negotiated ? negotiation.mutate({data:{offerId:offer.id,action,fare}}) : void respond(offer.id,action!=="decline")} />;
  return <div aria-live="polite" className="space-y-3">
    {pending.map((offer) => <article key={offer.id} className="rounded-xl border bg-muted p-3 text-sm">
      <div className="flex justify-between gap-2"><b>Incoming ride</b><span className="text-primary">{offerSeconds(offer.expires_at, now)}s</span></div>
      <p className="mt-2 font-semibold">{offer.pickup} → {offer.destination}</p>
      <p className="mt-1 text-muted-foreground">{offer.pickup_distance_km} km to pickup · {offer.distance_km ?? "—"} km trip · {offer.duration_min ?? "—"} min</p>
      <p className="mt-1"><span className="capitalize">{offer.vehicle}</span> · {pkr(offer.fare)}</p>
      {offer.negotiated && <div className="mt-3 space-y-2">
        {offer.negotiation_state === "driver_quoted" && <p className="text-primary">Your quote {pkr(offer.quote_fare)} · waiting for rider</p>}
        {offer.negotiation_state === "rider_countered" && <><p className="font-semibold text-primary">Rider counter: {pkr(offer.counter_fare)}</p><Button disabled={!!busy || negotiation.isPending} onClick={() => negotiation.mutate({ data: { offerId: offer.id, action: "driver_accept_counter", fare: offer.counter_fare } })}>Accept counter</Button></>}
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (offer.limits && validOfferFare(Number(amounts[offer.id] ?? offer.fare), offer.limits.minimum_fare, offer.limits.maximum_fare)) negotiation.mutate({ data: { offerId: offer.id, action: "driver_quote", fare: Number(amounts[offer.id] ?? offer.fare) } }); }}>
          <label className="w-full text-xs" htmlFor={`quote-${offer.id}`}>Your fare in Rs · 20% limit {offer.limits ? `${pkr(offer.limits.minimum_fare)}–${pkr(offer.limits.maximum_fare)}` : "Loading"}</label><Input id={`quote-${offer.id}`} type="number" inputMode="numeric" min={offer.limits?.minimum_fare} max={offer.limits?.maximum_fare} step="1" value={amounts[offer.id] ?? offer.fare} onChange={(e) => setAmounts((a) => ({ ...a, [offer.id]: e.target.value }))} className="min-w-0 flex-1 text-base" />
          <Button type="submit" disabled={!!busy || negotiation.isPending || !offer.limits || !validOfferFare(Number(amounts[offer.id] ?? offer.fare), offer.limits.minimum_fare, offer.limits.maximum_fare)}>Send quote</Button>
        </form>
      </div>}
      <div className="mt-3 flex gap-2">{!offer.negotiated && <Button size="sm" disabled={!!busy || negotiation.isPending} onClick={() => respond(offer.id, true)}>Accept</Button>}<Button size="sm" variant="outline" disabled={!!busy || negotiation.isPending} onClick={() => respond(offer.id, false)}>Decline</Button></div>
    </article>)}
    {!pending.length && <p className="text-sm text-muted-foreground">No incoming offers.</p>}
  </div>;
}