import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Clock3, Map as MapIcon, Minus, Plus, Flag, Radio } from "lucide-react";
import type { driverNegotiationOffers } from "@/lib/ride-negotiation.functions";
import { pkr } from "@/lib/pink";
import { offerSeconds } from "@/lib/ride-dispatch";
import { validOfferFare, adjustOfferFare } from "@/lib/ride-negotiation";
import { toast } from "sonner";

type Offer = Awaited<ReturnType<typeof driverNegotiationOffers>>[number];
export type Action = "driver_accept_counter" | "driver_quote" | "decline";
export function Stops({ from, to }: { from: string; to: string }) {
  return (
    <div className="pw-stops">
      <div>
        <i />
        {from}
      </div>
      <div>
        <Flag size={14} />
        {to}
      </div>
    </div>
  );
}

export function Requests({
  items,
  now,
  busy,
  map,
  send,
  waiting,
  dispatchError,
}: {
  items: Offer[];
  now: number;
  busy: boolean;
  map: ReactNode;
  waiting: ReactNode;
  dispatchError: boolean;
  send: (item: Offer, action: Action, fare: number | null) => void;
}) {
  const [view, setView] = useState<{ id: string; edit: boolean } | null>(null);
  const [amount, setAmount] = useState("");
  const [showMap, setShowMap] = useState(false);
  const seen = useRef(new Map<string, string>());
  const current = items.find((o) => o.id === view?.id);
  useEffect(() => {
    const next = new Map(items.map((o) => [o.id, o.negotiation_state + ":" + o.counter_fare]));
    const changed = items.find(
      (o) => o.negotiation_state === "rider_countered" && seen.current.get(o.id) !== next.get(o.id),
    );
    if (changed) toast.info("Rider counteroffer · " + pkr(changed.counter_fare));
    else if (items.some((o) => !seen.current.has(o.id))) toast.info("New ride request");
    seen.current = next;
    if (view && !current) {
      setView(null);
      toast.info("Request no longer available");
    }
  }, [items, current, view]);
  function open(o: Offer, edit: boolean) {
    setAmount(String(o.quote_fare || o.fare));
    setView({ id: o.id, edit });
    window.scrollTo(0, 0);
  }
  function submit(o: Offer, action: Action, fare: number | null) {
    if (busy || !offerSeconds(o.expires_at)) return;
    send(o, action, fare);
    setView(null);
  }
  return (
    <>
      {dispatchError && (
        <p className="pw-note" role="alert">
          Request refresh interrupted. Retrying automatically…
        </p>
      )}
      {!items.length ? (
        <>
          {map}
          {waiting}
        </>
      ) : (
        <>
          <div className="pw-row">
            {current ? (
              <button onClick={() => setView(null)}>
                <ArrowLeft size={18} /> All requests
              </button>
            ) : (
              <h1>Ride requests</h1>
            )}
            <button className="pw-chip" aria-pressed={showMap} onClick={() => setShowMap(!showMap)}>
              <MapIcon size={15} />
              {showMap ? "Hide map" : "Map"}
            </button>
          </div>
          {showMap && map}
          {!current && (
            <small role="status">
              {items.length} nearby {items.length === 1 ? "request" : "requests"}
            </small>
          )}
          {(current ? [current] : items).map((o) => {
            const seconds = offerSeconds(o.expires_at, now);
            const counter = o.negotiation_state === "rider_countered";
            const sent = o.negotiation_state === "driver_quoted";
            const price = counter ? o.counter_fare : o.fare;
            const limits = o.limits;
            const valid = (n: number) =>
              !!limits && validOfferFare(n, limits.minimum_fare, limits.maximum_fare);
            const adjust = (n: number) =>
              limits &&
              setAmount(
                String(
                  adjustOfferFare(
                    Number(amount),
                    o.fare,
                    n,
                    limits.minimum_fare,
                    limits.maximum_fare,
                  ),
                ),
              );
            return (
              <article className="pw-card" key={o.id}>
                <div className="pw-row">
                  <button
                    className="pw-price"
                    onClick={() => open(o, false)}
                    aria-label={"View request from " + o.pickup}
                  >
                    {pkr(price)}
                  </button>
                  <span className="pw-chip">
                    <Clock3 size={14} />
                    {String(Math.floor(seconds / 60)).padStart(2, "0")}:
                    {String(seconds % 60).padStart(2, "0")}
                  </span>
                </div>
                <small className="capitalize">Cash · {o.vehicle}</small>
                {(sent || counter) && (
                  <div className="pw-note">
                    <Radio size={16} />
                    {counter ? "Rider counteroffer" : "Waiting for rider"} · Your quote{" "}
                    {pkr(o.quote_fare)}
                  </div>
                )}
                <button className="block w-full text-left" onClick={() => open(o, false)}>
                  <Stops from={o.pickup} to={o.destination} />
                </button>
                <small>
                  {o.pickup_distance_km} km to pickup
                  {o.distance_km != null && " · " + o.distance_km + " km trip"}
                  {o.duration_min != null && " · " + o.duration_min + " min"}
                </small>
                {current && view?.edit && limits ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (valid(Number(amount))) submit(o, "driver_quote", Number(amount));
                    }}
                  >
                    <small>Recommended fare · {pkr(limits.recommended_fare)}</small>
                    <label htmlFor="pw-quote" className="mt-4 block">
                      Your fare in Rs
                    </label>
                    <div className="pw-row my-2">
                      <button type="button" aria-label="Reduce fare" onClick={() => adjust(-10)}>
                        <Minus />
                      </button>
                      <input
                        className="min-w-0 w-full text-center border rounded-xl p-3 text-xl"
                        id="pw-quote"
                        inputMode="numeric"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 10))}
                      />
                      <button type="button" aria-label="Increase fare" onClick={() => adjust(10)}>
                        <Plus />
                      </button>
                    </div>
                    <small>
                      Allowed range · {pkr(limits.minimum_fare)} – {pkr(limits.maximum_fare)}
                    </small>
                    <button className="pw-primary" disabled={busy || !valid(Number(amount))}>
                      Send quote
                    </button>
                    <button type="button" className="w-full" onClick={() => open(o, false)}>
                      Back to request
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="pw-actions">
                      {!sent && (
                        <button
                          className="pw-primary"
                          disabled={busy || (o.negotiated && !valid(price))}
                          onClick={() =>
                            submit(o, counter ? "driver_accept_counter" : "driver_quote", price)
                          }
                        >
                          {o.negotiated && !counter ? "Offer" : "Accept"} {pkr(price)}
                        </button>
                      )}
                      {o.negotiated && (
                        <button
                          className="pw-outline"
                          disabled={busy || !limits}
                          onClick={() => open(o, true)}
                        >
                          {sent || counter ? "New offer" : "Make offer"}
                        </button>
                      )}
                      {!o.negotiated && (
                        <button
                          className="pw-outline"
                          disabled={busy}
                          onClick={() => submit(o, "decline", null)}
                        >
                          Decline
                        </button>
                      )}
                    </div>
                    {o.negotiated && !limits && <small>Waiting for fare limits…</small>}
                    {o.negotiated &&
                      (current ? (
                        <button
                          className="w-full text-destructive"
                          disabled={busy}
                          onClick={() => submit(o, "decline", null)}
                        >
                          Decline request
                        </button>
                      ) : (
                        <button
                          className="w-full text-muted-foreground"
                          onClick={() => open(o, false)}
                        >
                          View details
                        </button>
                      ))}
                  </>
                )}
              </article>
            );
          })}
        </>
      )}
    </>
  );
}
