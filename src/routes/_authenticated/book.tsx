import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CarFront, ChevronUp, Clock, History, Loader2, ShieldCheck, Users, X, User, Phone, MessageCircle, Minus, Plus, Wallet } from "lucide-react";
import { SafetyActions, StatusPill } from "@/components/Brand";
import { GoogleMap, type MapPin } from "@/components/maps/GoogleMap";
import { PlaceInput, type Place } from "@/components/maps/PlaceInput";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { computeRoute, nearbyDrivers, reverseGeocode } from "@/lib/maps/maps.functions";
import { inServiceArea } from "@/lib/maps/cities";
import { pkr, routeFare, useFares, useMe, VEHICLES, type Vehicle, type RideStatus } from "@/lib/pink";
import { cn } from "@/lib/utils";
import { MobileMenu } from "@/components/MobileMenu";
import rideCar from "@/assets/ride-car.png";
import rideScooty from "@/assets/ride-scooty.png";
import rideBike from "@/assets/ride-bike.png";
import { dispatchLog, SEARCHING_STATUSES, TERMINAL_RIDE_STATUSES } from "@/lib/ride-dispatch";
import { assignedDriverPhoto } from "@/lib/ride-driver.functions";
import { RiderDriverOffers } from "@/components/RiderDriverOffers";
import { Input } from "@/components/ui/input";
import { adjustOfferFare, fareBounds, validOfferFare } from "@/lib/ride-negotiation";

const vehicleImages = { car: rideCar, scooty: rideScooty, bike: rideBike };

export const Route = createFileRoute("/_authenticated/book")({
  head: () => ({
    meta: [
      { title: "Book a Ride — Pink Wheel" },
      { name: "description", content: "Pick your pickup and drop-off on the map and ride with a verified female driver." },
      { property: "og:title", content: "Book a Ride — Pink Wheel" },
      { property: "og:description", content: "Live map booking with verified female drivers in Lahore, Gujranwala, Islamabad and Rawalpindi." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }],
  }),
  component: BookPage,
});

type Booked = { id: string; booking_code: string; pickup: string; destination: string; vehicle: Vehicle; fare: number; recommended_fare?: number | null; negotiated?: boolean; proposed_fare?: number | null; status: RideStatus; trip_pin: string; route_polyline: string | null; pickup_lat: number | null; pickup_lng: number | null; dest_lat: number | null; dest_lng: number | null; driver_id?: string | null; driver_name?: string | null; driver_phone?: string | null; driver_vehicle?: string | null; driver_plate?: string | null; driver_rating?: number | null; driver_photo_url?: string | null };
const CANCELABLE_STATUSES: RideStatus[] = ["requested", "searching", "offered", "driver_assigned", "accepted", "driver_arriving", "arrived"];
const PIN_STATUSES: RideStatus[] = ["driver_assigned", "accepted", "driver_arriving", "arrived"];

function pakistanRideTime(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { ride_date: `${part("year")}-${part("month")}-${part("day")}`, ride_time: `${part("hour")}:${part("minute")}` };
}

function BookPage() {
  const me = useMe();
  const fares = useFares();
  const route = useServerFn(computeRoute);
  const rev = useServerFn(reverseGeocode);
  const nearby = useServerFn(nearbyDrivers);
  const photoFn = useServerFn(assignedDriverPhoto);
  const queryClient = useQueryClient();
  const pickupVersion = useRef(0);
  const dropVersion = useRef(0);
  const submitLock = useRef(false);
  const cancelLock = useRef(false);
  const dismissedRide = useRef<string | null>(null);
  const [vehicle, setVehicle] = useState<Vehicle>("car");
  const [pickup, setPickup] = useState<Place | null>(null);
  const [drop, setDrop] = useState<Place | null>(null);
  const [choosingRide, setChoosingRide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [booked, setBooked] = useState<Booked | null>(null);
  const [snap, setSnap] = useState<"collapsed" | "half" | "full">("half");
  const [safety, setSafety] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [locating, setLocating] = useState(false);
  const [offer, setOffer] = useState<{ key: string; value: string } | null>(null);
  function changePickup(p: Place | null) { ++pickupVersion.current; setPickup(p); setOffer(null); }
  function changeDrop(p: Place | null) { ++dropVersion.current; setDrop(p); setOffer(null); }
  function pickPickupCoords(pos: { lat: number; lng: number }) {
    const version = ++pickupVersion.current;
    setOffer(null);
    setLocating(true);
    setPickup((current) => ({ ...pos, address: current?.address || "Current location", placeId: null }));
    void rev({ data: pos }).then((address) => {
      if (version === pickupVersion.current) setPickup({ ...pos, address: address.address, placeId: address.placeId });
    }).catch(() => {}).finally(() => {
      if (version === pickupVersion.current) setLocating(false);
    });
  }
  // Automatically pick up the rider's live location as pickup when opening Book.
  useEffect(() => {
    let live = true;
    if (typeof navigator === "undefined" || !navigator.geolocation || pickupVersion.current !== 0) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition((position) => {
      if (!live || pickupVersion.current !== 0) return;
      const pos = { lat: position.coords.latitude, lng: position.coords.longitude };
      setPickup((current) => pickupVersion.current !== 0 ? current : current ?? { ...pos, address: "Current location", placeId: null });
      void rev({ data: pos }).then((address) => {
        if (live && pickupVersion.current === 0) {
          setPickup({ ...pos, address: address.address, placeId: address.placeId });
        }
      }).catch(() => {}).finally(() => { if (live) setLocating(false); });
    }, () => { if (live) setLocating(false); }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 12000 });
    return () => { live = false; };
  }, [rev]);
  const sheetTouch = useRef<number | null>(null);
  const name = me.data?.profile?.full_name || "";
  const phone = me.data?.profile?.phone || "";
  const uid = me.data?.user.id;
  const activeRide = useQuery({ queryKey: ["active-booking", uid], enabled: !!uid,
    queryFn: async () => { const { data, error } = await supabase.from("ride_requests").select("*").eq("rider_id", uid!).in("status", ["requested", "searching", "offered", "driver_assigned", "accepted", "driver_arriving", "arrived", "ride_started", "in_progress"]).order("created_at", { ascending: false }).limit(1).maybeSingle(); if (error) throw error; return data; },
    staleTime: 0,
  });
  useEffect(() => {
    if (activeRide.data && activeRide.data.id !== dismissedRide.current) {
      setBooked((current) => current ?? (activeRide.data as Booked));
    }
  }, [activeRide.data]);
  useEffect(() => {
    if (booked && TERMINAL_RIDE_STATUSES.includes(booked.status)) {
      dismissedRide.current = booked.id;
      queryClient.setQueryData(["active-booking", uid], null);
    }
  }, [booked?.id, booked?.status, queryClient, uid]);
  const ec = useQuery({
    queryKey: ["my-emergency-contact", uid],
    enabled: !!uid,
    queryFn: async () => { if (!uid) return null; return (await supabase.from("emergency_contacts").select("name, phone").eq("user_id", uid).order("created_at").limit(1)).data?.[0] ?? null; },
  });
  const mode = vehicle === "car" ? "DRIVE" : "TWO_WHEELER";
  const both = !!pickup && !!drop;
  const samePlace = !!pickup && !!drop && pickup.lat === drop.lat && pickup.lng === drop.lng;
  const validRoute = !!pickup && !!drop && !samePlace && inServiceArea(pickup) && inServiceArea(drop);
  const routeRequest = useQuery({
    queryKey: ["booking-route", pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, mode],
    enabled: validRoute && !booked,
    staleTime: 60_000,
    retry: false,
    queryFn: () => route({ data: { from: pickup!, to: drop!, mode } }),
  });
  const info = validRoute && !routeRequest.isError ? routeRequest.data ?? null : null;
  const routing = validRoute && (routeRequest.isFetching || routeRequest.isPending);
  const nearbyPosition = booked
    ? SEARCHING_STATUSES.includes(booked.status) && booked.pickup_lat != null && booked.pickup_lng != null
      ? { lat: booked.pickup_lat, lng: booked.pickup_lng } : null
    : pickup;
  const nearbyQuery = useQuery({
    queryKey: ["booking-nearby", nearbyPosition?.lat, nearbyPosition?.lng],
    enabled: !!nearbyPosition,
    staleTime: 10_000,
    refetchInterval: 10_000,
    retry: false,
    queryFn: () => nearby({ data: { lat: nearbyPosition!.lat, lng: nearbyPosition!.lng } }),
  });
  const dots = nearbyPosition && !nearbyQuery.isError
    ? (nearbyQuery.data ?? []) as { lat: number; lng: number; vehicle: Vehicle | null }[] : [];
  const assignedDetails = useQuery({
    queryKey: ["assigned-driver-details", booked?.id, booked?.driver_id],
    enabled: !!booked?.driver_id && !!booked && !TERMINAL_RIDE_STATUSES.includes(booked.status),
    staleTime: 240000,
    queryFn: async () => {
      if (!booked?.driver_id || booked.pickup_lat == null || booked.pickup_lng == null) return null;
      const photo = await photoFn({ data: { rideId: booked.id } }).catch(() => null);
      const { data: location } = await supabase.from("driver_locations").select("lat,lng").eq("driver_id", booked.driver_id).maybeSingle();
      const eta = location ? await route({ data: { from: location, to: { lat: booked.pickup_lat, lng: booked.pickup_lng }, mode: booked.vehicle === "car" ? "DRIVE" : "TWO_WHEELER" } }).then((r) => r.durationMin).catch(() => null) : null;
      return { photo, eta };
    },
  });

  useEffect(() => {
    if (!booked || TERMINAL_RIDE_STATUSES.includes(booked.status)) return;
    const id = booked.id;
    let live = true;
    let refreshing = false;
    let eventVersion = 0;
    const refresh = async () => {
      if (!live || refreshing) return;
      refreshing = true;
      try {
        const { error } = await supabase.rpc("dispatch_tick", { _ride: id });
        if (error) dispatchLog("search refresh failed", error.message);
        const version = eventVersion;
        const { data } = await supabase.from("ride_requests").select("*").eq("id", id).single();
        if (live && data && version === eventVersion) setBooked((current) => current?.id === id && !TERMINAL_RIDE_STATUSES.includes(current.status) ? data as Booked : current);
      } catch (e) { dispatchLog("ride refresh failed", e); } finally { refreshing = false; }
    };
    const channel = supabase.channel(`passenger-ride-${id}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "ride_requests", filter: `id=eq.${id}` }, (payload) => {
        dispatchLog("passenger acceptance update", payload.new);
        ++eventVersion;
        if (live) setBooked((current) => current?.id === id && !TERMINAL_RIDE_STATUSES.includes(current.status) ? payload.new as Booked : current);
      }).subscribe((status) => { dispatchLog("passenger subscription", status); if (status === "SUBSCRIBED") void refresh(); });
    void refresh();
    const t = setInterval(refresh, 3000);
    return () => { live = false; clearInterval(t); void supabase.removeChannel(channel); };
  }, [booked?.id, !!booked && TERMINAL_RIDE_STATUSES.includes(booked.status)]); // eslint-disable-line react-hooks/exhaustive-deps

  const pins = useMemo<MapPin[]>(() => [
    ...dots.map((d, i) => ({ id: `d${i}`, pos: { lat: d.lat, lng: d.lng }, kind: (d.vehicle ?? "car") as MapPin["kind"], label: "Available driver" })),
    ...(pickup && choosingRide ? [{ id: "pickup", pos: pickup, kind: "pickup" as const, draggable: true, label: "Pickup" }] : []),
    ...(drop ? [{ id: "dropoff", pos: drop, kind: "dropoff" as const, draggable: true, label: "Drop-off" }] : []),
  ], [dots, pickup, drop, choosingRide]);

  async function onDrag(id: string, pos: { lat: number; lng: number }) {
    if (submitLock.current || (id !== "pickup" && id !== "dropoff")) return;
    const versionRef = id === "pickup" ? pickupVersion : dropVersion;
    const setPlace = id === "pickup" ? setPickup : setDrop;
    const version = ++versionRef.current;
    setOffer(null);
    setPlace(null);
    setChoosingRide(false);
    try {
      const r = await rev({ data: pos });
      if (version === versionRef.current) setPlace({ ...pos, address: r.address, placeId: r.placeId });
    } catch (e) {
      if (version === versionRef.current) toast.error((e as Error).message);
    }
  }

  const fareFor = (v: Vehicle) => info && !fares.isError && (v === "car" ? "DRIVE" : "TWO_WHEELER") === mode
    ? routeFare(fares.data?.find((x) => x.vehicle === v), info.distanceKm, info.durationMin) : null;
  const fare = fareFor(vehicle);
  const configuredMinimum = Math.max(1, fares.data?.find((v) => v.vehicle === vehicle)?.min_fare ?? 1);
  const { minimum, maximum } = fareBounds(fare ?? configuredMinimum, configuredMinimum);
  const offerKey = JSON.stringify([pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, vehicle, fare, minimum, maximum]);
  const offeredFare = offer?.key === offerKey ? offer.value : null;
  const setOfferedFare = (value: string) => setOffer({ key: offerKey, value });
  const proposal = offeredFare === null ? fare : Number(offeredFare);
  const vLabel = VEHICLES.find((v) => v.id === vehicle)?.label ?? "this vehicle";
  const missing: string[] = [];
  if (!pickup) missing.push("Pickup — pick an address from the suggestions or tap the location button");
  if (!drop) missing.push("Drop-off — pick an address from the suggestions");
  if (samePlace) missing.push("Pickup and drop-off must be different places");
  if (validRoute && !routing && (!info || info.distanceKm <= 0)) missing.push("Route — we couldn't find a driving route; try moving a pin");
  if (pickup && !inServiceArea(pickup)) missing.push("Pickup must be in Lahore, Gujranwala, Islamabad or Rawalpindi");
  if (drop && !inServiceArea(drop)) missing.push("Drop-off must be in Lahore, Gujranwala, Islamabad or Rawalpindi");
  if (fares.isError) missing.push("Couldn't load fares. Please try again.");
  else if (info && !fares.isLoading && fare == null) missing.push(`Fare — prices for ${vLabel} haven't been set by Pink Wheel yet`);
  if (fare != null && (proposal === null || !validOfferFare(proposal, minimum, maximum))) missing.push(`Your offer must be a whole rupee amount between ${pkr(minimum)} and ${pkr(maximum)} (20% limit)`);
  const ready = missing.length === 0 && !routing && !!info && fare != null && !!me.data && !activeRide.isPending && !activeRide.isFetching && !activeRide.isError && !activeRide.data;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!choosingRide || !ready || !pickup || !drop || !info || fare == null || proposal === null || !me.data || submitLock.current || booked) return;
    submitLock.current = true;
    setBusy(true);
    try {
      const existing = await activeRide.refetch();
      if (existing.isError) throw existing.error;
      if (existing.data) {
        setBooked(existing.data as Booked);
        toast.info("You already have an active ride.");
        return;
      }
      const { data, error } = await supabase
        .from("ride_requests")
        .insert({
          ...pakistanRideTime(),
          rider_name: name, rider_phone: phone,
          emergency_contact: ec.data ? `${ec.data.name} — ${ec.data.phone}` : "",
          vehicle, fare, negotiated: true, proposed_fare: proposal, rider_id: me.data.user.id,
          pickup: pickup.address, destination: drop.address,
          pickup_lat: pickup.lat, pickup_lng: pickup.lng, dest_lat: drop.lat, dest_lng: drop.lng,
          pickup_place_id: pickup.placeId, dest_place_id: drop.placeId,
          distance_km: info.distanceKm, duration_min: info.durationMin, route_polyline: info.polyline,
        })
        .select("*")
        .single();
      if (error) throw error;
      setBooked(data as Booked);
      queryClient.setQueryData(["active-booking", uid], data);
      dispatchLog("request created", data.id);
    } catch (err) {
      const message = err && typeof err === "object" && "message" in err ? String(err.message) : "";
      toast.error(message.includes("Fares") ? "Fares for this vehicle aren't set yet." : "Couldn't book your ride. Please try again.");
    } finally {
      submitLock.current = false;
      setBusy(false);
    }
  }

  async function cancelBooking() {
    if (!booked || !uid || cancelLock.current || !CANCELABLE_STATUSES.includes(booked.status)) return;
    cancelLock.current = true;
    setCancelling(true);
    try {
      const { data, error } = await supabase.from("ride_requests").update({ status: "cancelled" })
        .eq("id", booked.id).eq("rider_id", uid).in("status", CANCELABLE_STATUSES).select("*").maybeSingle();
      if (error) throw error;
      if (!data) {
        await refreshBooked();
        toast.error("The ride status has changed. Check your trip.");
        return;
      }
      setBooked((current) => current?.id === booked.id ? data as Booked : current);
      toast.success("Ride cancelled");
    } catch {
      toast.error("Couldn't cancel. Please try again.");
    } finally { cancelLock.current = false; setCancelling(false); }
  }

  async function refreshBooked() {
    if (!booked) return;
    const { data } = await supabase.from("ride_requests").select("*").eq("id", booked.id).single();
    if (data) setBooked((current) => current?.id === booked.id && !TERMINAL_RIDE_STATUSES.includes(current.status) ? data as Booked : current);
  }

  function resetBooking() {
    if (!booked || !TERMINAL_RIDE_STATUSES.includes(booked.status)) return;
    dismissedRide.current = booked.id;
    queryClient.setQueryData(["active-booking", uid], null);
    setBooked(null);
    setOffer(null);
    setChoosingRide(false);
    setSafety(false);
    setSnap("half");
    void activeRide.refetch();
  }

  const bookedPins: MapPin[] = [];
  if (booked) {
    if (booked.pickup_lat != null && booked.pickup_lng != null) bookedPins.push({ id: "pickup", pos: { lat: booked.pickup_lat, lng: booked.pickup_lng }, kind: "pickup" });
    if (booked.dest_lat != null && booked.dest_lng != null) bookedPins.push({ id: "dropoff", pos: { lat: booked.dest_lat, lng: booked.dest_lng }, kind: "dropoff" });
    dots.forEach((d, i) => bookedPins.push({ id: `n${i}`, pos: { lat: d.lat, lng: d.lng }, kind: (d.vehicle ?? "car") as MapPin["kind"], label: "Nearby driver" }));
  }
  const searching = booked && SEARCHING_STATUSES.includes(booked.status);
  const terminal = booked && TERMINAL_RIDE_STATUSES.includes(booked.status);
  const cta = "Find drivers";
  const sheetNavigation = (
    <nav aria-label="Booking tools" className="rider-sheet-navigation mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-t border-primary/15 pt-2">
      <MobileMenu />
      <Button asChild type="button" variant="ghost" size="sm" className="min-h-11 justify-self-center"><Link to="/rider"><History /> My rides</Link></Button>
      <Button type="button" variant="ghost" size="sm" className="min-h-11 justify-self-end" onClick={() => setSafety((v) => !v)}><ShieldCheck /> Safety</Button>
    </nav>
  );

  return (
    <div className="rider-booking bg-background" data-route-entry={!booked && !choosingRide ? "true" : "false"}>
      {safety && (
        <div className="animate-fade-in absolute right-3 z-50 w-72 rounded-3xl bg-card p-4 shadow-card md:right-6" style={{ top: "calc(var(--safe-area-top) + 64px)" }}>
          <div className="mb-3 flex items-center justify-between"><p className="font-semibold">Safety tools</p><button type="button" aria-label="Close safety" onClick={() => setSafety(false)}><X className="h-4 w-4" /></button></div>
          <SafetyActions {...(booked ? { rideId: booked.id } : {})} shareText={booked ? `My Pink Wheel ride ${booked.booking_code}: ${booked.pickup} → ${booked.destination}` : `I'm booking a Pink Wheel ride${pickup && drop ? `: ${pickup.address} → ${drop.address}` : ""}`} />
          <p className="mt-3 text-xs text-muted-foreground">Emergency contact: {ec.data ? `${ec.data.name} · ${ec.data.phone}` : <Link to="/rider" className="text-primary">add one</Link>}</p>
          <Link to="/safety" className="mt-2 block text-xs font-semibold text-primary">Open Safety Center →</Link>
        </div>
      )}
      <main className="rider-map-main">
        <GoogleMap className="rider-live-map"
          pins={booked ? bookedPins : pins} polyline={booked ? booked.route_polyline : info?.polyline} onPinDrag={booked ? undefined : onDrag}
          center={!booked && !choosingRide && pickup ? pickup : undefined}
          centerPicker={!booked && !choosingRide ? { label: "Pickup point", address: pickup?.address, loading: locating, onPick: pickPickupCoords } : undefined}
          onLocate={!booked && !choosingRide ? pickPickupCoords : undefined}
          emphasize={both ? vehicle : undefined}
          fitKey={booked ? `booked-${booked.id}` : `${pickup?.lat},${drop?.lat},${info?.polyline?.length}`} />
        {booked ? (
          <div className="rider-booking-form">
            <section aria-live="polite" data-snap="full" className="rider-ride-sheet bg-card shadow-card">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-border" />
              {searching && booked.negotiated ? <RiderDriverOffers rideId={booked.id} pickup={booked.pickup} destination={booked.destination} proposedFare={booked.proposed_fare ?? booked.fare} recommendedFare={booked.recommended_fare ?? booked.fare} minimum={Math.max(1, fares.data?.find((v) => v.vehicle === booked.vehicle)?.min_fare ?? 1)} onChanged={() => void refreshBooked()} /> : searching ? (
                <div className="text-center">
                  <div className="relative mx-auto my-3 grid h-16 w-16 place-items-center"><span className="search-ring" /><span className="relative grid h-14 w-14 place-items-center rounded-full bg-primary text-primary-foreground"><CarFront /></span></div>
                  <h2 className="font-sans text-lg font-bold">Finding your Pink Wheel driver…</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Looking for an available verified driver · {booked.booking_code}</p>
                </div>
              ) : terminal ? (
                <div className="text-center">
                  <h2 className="font-sans text-lg font-bold">{booked.status === "cancelled" ? "Ride cancelled" : booked.status === "expired" ? "No driver accepted this time" : "Ride completed"}</h2>
                  <Button type="button" className="mt-3" onClick={resetBooking}>{booked.status === "completed" ? "Book another ride" : "Search again"}</Button>
                </div>
              ) : (
                <div className="animate-fade-in">
                  <div className="flex items-center justify-between gap-2"><h2 className="font-sans text-2xl font-semibold">{booked.status === "completed" ? "Ride completed" : ["ride_started", "in_progress"].includes(booked.status) ? "Your ride is underway" : booked.status === "arrived" ? "Your driver has arrived" : booked.status === "driver_assigned" ? "Awaiting driver" : "Driver on the way"}</h2>{assignedDetails.data?.eta != null && <span className="flex shrink-0 items-center gap-1 rounded-full bg-accent px-3 py-2 text-sm font-semibold text-primary"><Clock className="size-4" />{assignedDetails.data.eta} min</span>}</div>
                  <p className="my-3 border-b border-primary/20 pb-3 text-sm text-muted-foreground">Pickup at {booked.pickup}</p>
                  <div className="mt-1"><StatusPill status={booked.status} /></div>
                  {booked.driver_name && <div className="mt-3 flex items-center gap-3 text-sm">
                    {assignedDetails.data?.photo ? <img src={assignedDetails.data.photo} alt="Your driver" className="size-16 rounded-full object-cover" /> : <span className="grid size-16 shrink-0 place-items-center rounded-full bg-accent"><User className="h-7 w-7 text-primary" /></span>}
                    <div className="min-w-0 flex-1"><p className="font-semibold">{booked.driver_name} · Verified</p><p className="text-xs text-muted-foreground">{booked.driver_vehicle} · {booked.driver_plate}</p><p className="text-xs text-muted-foreground">{booked.driver_rating != null ? `${booked.driver_rating} ★` : "Not rated yet"}{assignedDetails.data?.eta != null && ["accepted", "driver_arriving"].includes(booked.status) ? ` · about ${assignedDetails.data.eta} min to pickup` : ""}</p></div>
                  </div>}
                  {booked.driver_phone && <div className="mt-4 grid grid-cols-2 gap-2"><Button variant="secondary" size="lg" className="rounded-2xl" asChild><a aria-label="Call driver" href={`tel:${booked.driver_phone}`}><Phone /> Call</a></Button><Button variant="secondary" size="lg" className="rounded-2xl" asChild><a aria-label="Message driver" href={`sms:${booked.driver_phone}`}><MessageCircle /> Message</a></Button></div>}
                </div>
              )}
              {PIN_STATUSES.includes(booked.status) && <><div className="mt-4 flex items-center justify-between rounded-2xl bg-accent px-4 py-3"><strong>Trip PIN</strong><span className="text-2xl font-semibold tracking-[0.3em]">{booked.trip_pin}</span></div><p className="mt-2 text-xs text-muted-foreground">Share only after checking the car and driver.</p></>}
              {!searching && <dl className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-primary/20 p-3 text-xs">
                <div><dt className="text-muted-foreground">Pickup</dt><dd className="line-clamp-2 font-medium">{booked.pickup}</dd></div>
                <div><dt className="text-muted-foreground">Drop-off</dt><dd className="line-clamp-2 font-medium">{booked.destination}</dd></div>
                <div><dt className="text-muted-foreground">{VEHICLES.find((v) => v.id === booked.vehicle)?.label} · cash</dt><dd className="font-semibold">{pkr(booked.fare)}</dd></div>
              </dl>}
              <div className="mt-4 grid gap-2">
                {!searching && !terminal && <SafetyActions rideId={booked.id} shareText={`My Pink Wheel ride ${booked.booking_code}: ${booked.pickup} → ${booked.destination}`} />}
                {CANCELABLE_STATUSES.includes(booked.status) && <Button variant="ghost" className="text-primary" disabled={cancelling} onClick={cancelBooking}>{cancelling ? "Cancelling…" : searching ? "Cancel request" : "Cancel ride"}</Button>}
              </div>
              {sheetNavigation}
            </section>
          </div>
        ) : (
        <form onSubmit={submit} className="rider-booking-form">
          <section aria-label="Choose your ride" data-snap={choosingRide ? snap : "half"} className="rider-ride-sheet bg-card shadow-card">
            <button type="button" aria-label="Resize ride sheet" onClick={() => setSnap((s) => s === "collapsed" ? "half" : s === "half" ? "full" : "collapsed")} onTouchStart={(e) => { sheetTouch.current = e.touches[0]?.clientY ?? null; }} onTouchEnd={(e) => { const end = e.changedTouches[0]?.clientY; if (end != null && sheetTouch.current != null && Math.abs(end - sheetTouch.current) > 30) setSnap(end < sheetTouch.current ? "full" : "half"); sheetTouch.current = null; }} className="mx-auto mb-2 flex min-h-8 w-full items-center justify-center"><span className="h-1 w-10 rounded-full bg-primary/25" /></button>
          <section aria-label="Your route" className="mb-3">
            {!choosingRide ? <>
              <h1 className="mb-3 font-sans text-2xl font-semibold">Enter your route</h1>
              <div className="space-y-3">
                <PlaceInput value={pickup} onChange={changePickup} placeholder="Where from?" allowGps dot="pickup" />
                <PlaceInput value={drop} onChange={changeDrop} placeholder="Where to?" near={pickup ?? undefined} dot="dropoff" />
              </div>
              <Button type="button" size="lg" className="mt-4 w-full rounded-2xl" disabled={!validRoute || busy} onClick={() => { setChoosingRide(true); setSnap("half"); }}>Continue</Button>
              {both && !validRoute && <p role="alert" className="mt-2 text-xs text-destructive">{samePlace ? "Pickup and drop-off must be different places." : "Choose pickup and drop-off within Lahore, Gujranwala, Islamabad or Rawalpindi."}</p>}
            </> : <button type="button" aria-label="Edit route" disabled={busy} onClick={() => setChoosingRide(false)} className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border border-border bg-secondary p-3 text-left">
              <span className="min-w-0 space-y-1 text-sm"><span className="block truncate"><span className="font-semibold">From · </span>{pickup?.address}</span><span className="block truncate"><span className="font-semibold">To · </span>{drop?.address}</span></span><span className="text-sm font-semibold text-primary">Edit</span>
            </button>}
          </section>
          {choosingRide && both && <>
          {(routing || info) && (
            <div className="mb-2 flex items-center justify-center gap-1.5 text-sm font-semibold text-muted-foreground" role="status">
              {routing ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Finding route…</> : info ? <><Clock className="h-3.5 w-3.5" /> {info.distanceKm} km • {info.durationMin} min</> : null}
            </div>
          )}
            <div className="sr-only mb-2 flex items-center justify-between gap-3">
              <div><h1 className="font-sans text-lg font-bold">Choose your ride</h1><p className="text-xs text-muted-foreground">{both ? `${dots.length} verified driver${dots.length === 1 ? "" : "s"} nearby` : `Where to, ${(name || "rider").split(" ")[0]}?`}</p></div>
              <ChevronUp className={cn("h-4 w-4 text-muted-foreground transition-transform", snap === "full" && "rotate-180")} />
            </div>
            <div role="group" aria-label="Vehicle options" className="ride-cards">
              {VEHICLES.map((v) => {
                const fv = fareFor(v.id);
                const near = dots.filter((d) => (d.vehicle ?? "car") === v.id).length;
                return (
                  <button type="button" key={v.id} aria-pressed={vehicle === v.id} disabled={busy} onClick={() => { if (v.id !== vehicle) { setOffer(null); setVehicle(v.id); } }} className="ride-card">
                    <img src={vehicleImages[v.id]} alt="" width={816} height={816} className="mx-auto h-14 w-20 object-contain" />
                    <span className="mt-1 flex items-center justify-between text-sm font-bold">{v.label}<span className="flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground"><Users className="h-3 w-3" />{v.id === "car" ? "4" : "1"}</span></span>
                    <span className="block text-[11px] text-muted-foreground">{v.id === "car" ? "Comfortable" : v.id === "scooty" ? "Quick & affordable" : "Fast city ride"}</span>
                    <span className="mt-1 block text-[11px] text-muted-foreground">{nearbyQuery.isError ? "Nearby unavailable" : near ? `${near} nearby` : nearbyQuery.isPending ? "Checking nearby…" : "None nearby"}</span>
                    <span className="mt-1 block text-sm font-bold">{fv != null ? pkr(fv) : (v.id === "car" ? "DRIVE" : "TWO_WHEELER") !== mode ? "Select for fare" : info && !fares.isLoading && !fares.isError ? "Fare not set" : "—"}</span>
                  </button>
                );
              })}
              <Link to="/pool" className="ride-card ride-card-pool">
                <span className="mx-auto grid h-14 w-20 place-items-center text-3xl" aria-hidden>👭</span>
                <span className="mt-1 flex items-center justify-between text-sm font-bold">Pink Pool<span className="rounded-full bg-card px-1.5 text-[10px] font-semibold text-primary">Shared</span></span>
                <span className="block text-[11px] text-muted-foreground">Share & save</span>
                <span className="mt-1 block text-[11px] text-muted-foreground">Women going your way</span>
                <span className="mt-1 block text-sm font-bold text-primary">See seats →</span>
              </Link>
            </div>
            {fare != null && <div className="mt-3 space-y-2">
              <div role="group" aria-label="Fare adjustment" className="grid grid-cols-[64px_minmax(0,1fr)_64px] items-center gap-2 rounded-3xl border border-border bg-secondary px-3 py-4">
                <Button type="button" size="icon" variant="outline" aria-label="Decrease offer" className="size-16 rounded-full border-0 bg-card [&_svg]:size-7" disabled={busy || proposal === null || proposal <= minimum} onClick={() => setOfferedFare(String(adjustOfferFare(proposal ?? fare, fare, -10, minimum, maximum)))}><Minus /></Button>
                <div className="min-w-0 text-center">
                  <label className="sr-only" htmlFor="rider-offer">Your offer in PKR</label>
                  <div className="flex items-center justify-center"><span className="text-xl font-semibold">PKR</span><Input id="rider-offer" disabled={busy} type="number" inputMode="numeric" step="1" min={minimum} max={maximum} value={offeredFare ?? fare} onChange={(e) => setOfferedFare(e.target.value)} className="h-12 min-w-0 w-24 border-0 bg-transparent px-1 text-center text-2xl font-semibold shadow-none" /></div>
                  <p className="text-xs text-muted-foreground">{proposal === fare ? "Recommended fare" : "Your offer"}</p>
                  {proposal !== fare && <p className="mt-1 text-xs text-muted-foreground">Recommended · PKR {fare}</p>}
                </div>
                <Button type="button" size="icon" variant="outline" aria-label="Increase offer" className="size-16 rounded-full border-0 bg-card [&_svg]:size-7" disabled={busy || proposal === null || proposal >= maximum} onClick={() => setOfferedFare(String(adjustOfferFare(proposal ?? fare, fare, 10, minimum, maximum)))}><Plus /></Button>
              </div>
              <p className="text-center text-xs text-muted-foreground">20% limit · PKR {minimum}–{maximum}</p>
              <div className="flex items-center gap-3 rounded-2xl border border-primary/25 px-4 py-3"><Wallet className="size-5 text-primary" /><span>Cash</span></div>
            </div>}
            <div className="rider-booking-action mt-2">
              {activeRide.isError && <p role="alert" className="mb-2 text-sm text-destructive">Your current ride couldn't load. <Button type="button" variant="outline" size="sm" onClick={() => activeRide.refetch()}>Try again</Button></p>}
              <Button type="submit" size="lg" className="w-full rounded-2xl" disabled={busy || !ready}>{busy ? <><Loader2 className="animate-spin" /> Confirming…</> : cta}</Button>
              {!ready && !busy && missing.length > 0 && <div role="status" className="mt-2 text-xs text-muted-foreground"><ul className="list-disc space-y-1 pl-4">{missing.map((m) => <li key={m}>{m}</li>)}</ul></div>}
              {!ready && !busy && missing.length === 0 && <p role="status" className="mt-2 text-xs text-muted-foreground">{routing ? "Finding your route…" : fares.isLoading ? "Loading fares…" : "Checking your ride status…"}</p>}
              {routeRequest.isError && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void routeRequest.refetch()}>Retry route</Button>}
              {fares.isError && <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void fares.refetch()}>Retry fares</Button>}
              <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5 text-primary" /> Verified female drivers · cash fare · {ec.data ? `sharing ${ec.data.name} as emergency contact` : "add an emergency contact on My rides"}</p>
            </div>
          </>}
            {sheetNavigation}
          </section>
        </form>
        )}
      </main>
    </div>
  );
}
