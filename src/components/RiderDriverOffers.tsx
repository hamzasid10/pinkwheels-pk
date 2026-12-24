import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Clock, User } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { riderQuotes, negotiateOffer } from "@/lib/ride-negotiation.functions";
import { canAcceptQuote, fareBounds, validOfferFare } from "@/lib/ride-negotiation";
import { offerSeconds } from "@/lib/ride-dispatch";
import { pkr } from "@/lib/pink";
import { supabase } from "@/integrations/supabase/client";

export function RiderDriverOffers({ rideId, pickup, destination, proposedFare, recommendedFare, minimum, onChanged }: {
  rideId: string; pickup: string; destination: string; proposedFare: number; recommendedFare: number; minimum: number; onChanged: () => void;
}) {
  const bounds = fareBounds(recommendedFare, minimum);
  const read = useServerFn(riderQuotes);
  const act = useServerFn(negotiateOffer);
  const qc = useQueryClient();
  const actionLock = useRef(false);
  const [now, setNow] = useState(Date.now());
  const [editing, setEditing] = useState<string | null>(null);
  const [amount, setAmount] = useState(String(proposedFare));
  const quotes = useQuery({ queryKey: ["rider-quotes", rideId], queryFn: () => read({ data: { rideId } }), refetchInterval: 3000 });
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  useEffect(() => {
    const channel = supabase.channel(`rider-quotes-${rideId}-${Math.random().toString(36).slice(2)}`).on("postgres_changes", { event: "UPDATE", schema: "public", table: "ride_requests", filter: `id=eq.${rideId}` }, () => { void qc.invalidateQueries({ queryKey: ["rider-quotes", rideId] }); }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [rideId, qc]);
  const mutation = useMutation({
    mutationFn: (input: { data: { offerId: string; action: "rider_accept" | "rider_counter"; fare: number } }) => act(input),
    onSuccess: (_, variables) => {
      setEditing(null);
      toast.success(variables.data.action === "rider_accept" ? "Driver selected" : "Counter sent to driver");
      void qc.invalidateQueries({ queryKey: ["rider-quotes", rideId] });
      void qc.invalidateQueries({ queryKey: ["my-rides"] });
      onChanged();
    },
    onError: (error) => { toast.error(error.message); void quotes.refetch(); },
    onSettled: () => { actionLock.current = false; },
  });
  const available = (quotes.data ?? []).filter((q) => offerSeconds(q.expires_at, now) > 0);
  function respond(q: (typeof available)[number], action: "rider_accept" | "rider_counter", fare: number) {
    if (actionLock.current || quotes.isError || !canAcceptQuote(q.negotiation_state, q.expires_at, Date.now())) return;
    if (action === "rider_counter" && !validOfferFare(fare, bounds.minimum, bounds.maximum)) return;
    actionLock.current = true;
    mutation.mutate({ data: { offerId: q.id, action, fare } });
  }
  return <section aria-label="Driver offers" className="space-y-4">
    <div className="flex items-center justify-between gap-3"><h2 className="font-sans text-2xl font-semibold">Driver offers</h2><Clock className="size-5 text-primary" /></div>
    <p className="text-sm text-muted-foreground">{pickup} → {destination}</p>
    <p className="border-b border-primary/20 pb-4 text-sm">Your offer <strong className="ml-2 text-lg">{pkr(proposedFare)}</strong></p>
    {quotes.isError ? <p role="alert" className="text-sm text-destructive">Offers couldn't load. <Button variant="outline" onClick={() => quotes.refetch()}>Try again</Button></p> : quotes.isPending ? <p role="status" className="py-4 text-center text-sm text-muted-foreground">Loading driver offers…</p> : !available.length && <p role="status" className="py-4 text-center text-sm text-muted-foreground">Waiting for nearby verified drivers to send their fares…</p>}
    {available.map((q) => <article key={q.id} className="border-b border-primary/20 pb-4">
      <div className="flex items-center gap-3">
        <span className="grid size-14 shrink-0 place-items-center rounded-full bg-accent text-primary"><User className="size-7" /></span>
        <div className="min-w-0 flex-1"><h3 className="font-sans text-lg font-semibold">{q.driver_name} <span className="text-sm font-normal">{q.driver_rating != null ? `★ ${q.driver_rating}` : "Unrated"}</span></h3><p className="text-xs text-muted-foreground">{q.pickup_distance_km} km to pickup · {q.vehicle_name}</p><p className="mt-1 text-xs text-primary">Verified driver · {offerSeconds(q.expires_at, now)}s</p></div>
        <strong className="shrink-0 text-lg">{pkr(q.quote_fare)}</strong>
      </div>
      {q.negotiation_state === "rider_countered" ? <p className="mt-3 rounded-2xl bg-accent p-3 text-sm text-primary">Your counter {pkr(q.counter_fare)} · waiting for driver</p> : <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="secondary" className="rounded-full" disabled={mutation.isPending || quotes.isError || !canAcceptQuote(q.negotiation_state, q.expires_at, now)} onClick={() => { setEditing(q.id); setAmount(String(proposedFare)); }}>Counter</Button>
        <Button className="rounded-full" disabled={mutation.isPending || quotes.isError || !canAcceptQuote(q.negotiation_state, q.expires_at, now)} onClick={() => respond(q, "rider_accept", q.quote_fare)}>Accept</Button>
      </div>}
      {editing === q.id && canAcceptQuote(q.negotiation_state, q.expires_at, now) && <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); respond(q, "rider_counter", Number(amount)); }}>
        <label className="w-full text-xs text-muted-foreground" htmlFor={`counter-${q.id}`}>Your counter in Rs · 20% limit {pkr(bounds.minimum)}–{pkr(bounds.maximum)}</label>
        <Input id={`counter-${q.id}`} type="number" inputMode="numeric" min={bounds.minimum} max={bounds.maximum} step="1" value={amount} onChange={(e) => setAmount(e.target.value)} className="min-w-0 flex-1 text-base" />
        <Button type="submit" disabled={mutation.isPending || quotes.isError || !validOfferFare(Number(amount), bounds.minimum, bounds.maximum)}>Send counter</Button>
      </form>}
    </article>)}
  </section>;
}