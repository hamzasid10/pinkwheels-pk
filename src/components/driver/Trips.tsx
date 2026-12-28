import { periodStart } from "./period";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CarFront, Users } from "lucide-react";
import type { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { pkr } from "@/lib/pink";
import { driverTotals } from "@/lib/driver-profile";
import { Stops } from "./Requests";
export type Ride = Database["public"]["Tables"]["ride_requests"]["Row"];

export function DriverTrips({ uid, rides, earn }: { uid: string; rides: Ride[]; earn: boolean }) {
  const [filter, setFilter] = useState(earn ? "Today" : "All");
  const pool = useQuery({
    queryKey: ["driver-ledger", uid],
    refetchInterval: 30000,
    queryFn: async () => {
      const routes = await supabase
        .from("pool_routes")
        .select("id,status,start_location,destination,departure_date")
        .eq("driver_id", uid);
      if (routes.error) throw routes.error;
      const seats = routes.data.length
        ? await supabase
            .from("pool_seat_requests")
            .select("pool_route_id,request_status,fare")
            .in(
              "pool_route_id",
              routes.data.map((r) => r.id),
            )
            .eq("request_status", "completed")
        : { data: [], error: null };
      if (seats.error) throw seats.error;
      return { routes: routes.data, seats: seats.data ?? [] };
    },
  });
  const days = (date: string) => date >= periodStart(filter) && date <= periodStart("Today");
  const routes = (pool.data?.routes ?? []).filter((r) => !earn || days(r.departure_date));
  const ids = new Set(routes.map((r) => r.id));
  const seats = (pool.data?.seats ?? []).filter((s) => ids.has(s.pool_route_id));
  const privateRides = rides.filter((r) => !earn || days(r.ride_date));
  const totals = driverTotals(privateRides, routes, seats);
  const trips = [
    ...privateRides.map((r) => ({
      id: r.id,
      date: r.ride_date,
      status: r.status,
      from: r.pickup,
      to: r.destination,
      fare: r.fare,
      pool: false,
    })),
    ...routes.map((r) => ({
      id: r.id,
      date: r.departure_date,
      status: r.status,
      from: r.start_location,
      to: r.destination,
      fare: seats.filter((s) => s.pool_route_id === r.id).reduce((sum, s) => sum + s.fare, 0),
      pool: true,
    })),
  ]
    .filter((t) =>
      earn ? t.status === "completed" : filter === "All" || t.status === filter.toLowerCase(),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      <h1>{earn ? "Your earnings" : "Your trips"}</h1>
      <div className="pw-tabs">
        {(earn ? ["Today", "This week", "This month"] : ["All", "Completed", "Cancelled"]).map(
          (f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f}
            </button>
          ),
        )}
      </div>
      {pool.isError ? (
        <button role="alert" onClick={() => pool.refetch()}>
          Couldn't load shared rides. Retry
        </button>
      ) : pool.isLoading ? (
        <p>Loading trips…</p>
      ) : (
        <>
          {earn && (
            <>
              <div className="pw-card pw-blush">
                <small>Total gross fares</small>
                <h1>{pkr(totals.totalEarnings)}</h1>
                <small>Completed trips by ride date · Before fees</small>
              </div>
              <div className="pw-actions">
                <div className="pw-card">
                  {pkr(totals.rideEarnings)}
                  <small>Ride fares</small>
                </div>
                <div className="pw-card">
                  {pkr(totals.poolEarnings)}
                  <small>Pink Pool fares</small>
                </div>
              </div>
              <h2>Recent trips</h2>
            </>
          )}
          {trips.map((t) => (
            <details className="pw-card" key={t.id}>
              <summary className="pw-row">
                {t.pool ? <Users /> : <CarFront />}
                <span className="flex-1">
                  {t.pool ? "Pink Pool · " : ""}
                  {t.to}
                  <small className="capitalize">
                    {t.date} · {t.status.replaceAll("_", " ")}
                  </small>
                </span>
                <span>{t.status === "completed" ? pkr(t.fare) : "—"}</span>
              </summary>
              <Stops from={t.from} to={t.to} />
            </details>
          ))}
          {!trips.length && <p className="pw-note">No trips in this view yet.</p>}
        </>
      )}
    </>
  );
}
