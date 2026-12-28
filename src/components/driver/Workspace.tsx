import { useEffect, useState, type ComponentProps } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CarFront,
  Clock3,
  Wallet,
  UserRound,
  ShieldCheck,
  Users,
  CheckCircle2,
  Phone,
  ChevronRight,
  MapPin,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useMe, pkr } from "@/lib/pink";
import { ACTIVE_DRIVER_STATUSES } from "@/lib/ride-dispatch";
import { OpenWheelLogo } from "@/components/home/OpenWheelLogo";
import { MobileMenu } from "@/components/MobileMenu";
import { useModeSwitch } from "@/components/ModeSwitch";
import { SafetyActions } from "@/components/Brand";
import { DriverProfile } from "@/components/DriverProfile";
import { DriverPoolSection } from "@/components/Pool";
import { IncomingRideOffers } from "@/components/IncomingRideOffers";
import { GoogleMap } from "@/components/maps/GoogleMap";
import { RideMap } from "@/components/maps/RideMap";
import { Switch } from "@/components/ui/switch";
import { DriverTrips, type Ride } from "./Trips";
import { Stops } from "./Requests";
import type { LatLng } from "@/lib/maps/cities";
import "./driver.css";

const pages = [
  ["driver-rides", "Drive", CarFront],
  ["driver-trips", "Trips", Clock3],
  ["driver-earnings", "Earnings", Wallet],
  ["driver-account", "Account", UserRound],
] as const;
type Props = ComponentProps<typeof DriverProfile> & {
  onlineBusy: boolean;
  error: string | null;
  position: LatLng | null;
  refresh: () => Promise<void>;
};

export function Workspace(props: Props) {
  const {
    driver: d,
    rides,
    sharing,
    suspended,
    onOnline,
    onlineBusy,
    error,
    position,
    refresh,
    ...rest
  } = props;
  const me = useMe(),
    mode = useModeSwitch(),
    qc = useQueryClient(),
    navigate = useNavigate();
  const hash = useLocation({ select: (l) => l.hash }) || "driver-rides";
  const go = (hash: string) => navigate({ to: "/driver", hash });
  const [receipt, setReceipt] = useState<Ride | null>(null);
  const [saving, setSaving] = useState(false);
  const [pin, setPin] = useState("");
  const active =
    rides.find(
      (r) => ACTIVE_DRIVER_STATUSES.includes(r.status) && r.status !== "driver_assigned",
    ) ?? rides.find((r) => r.status === "driver_assigned");
  const online = d.online && sharing;
  const uid = d.user_id;
  const safety = hash === "driver-safety",
    pool = hash === "driver-pool";
  const tab =
    pool || safety ? "driver-account" : (pages.find(([id]) => hash === id)?.[0] ?? "driver-rides");
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [hash, active?.status, receipt]);
  const activeId = active?.id;
  useEffect(() => {
    setPin("");
    if (activeId) setReceipt(null);
  }, [activeId]);
  async function consent(v: boolean) {
    if (saving || (v && !confirm("Share your live location while online?"))) return;
    setSaving(true);
    try {
      if (!v && d.online) {
        const r = await supabase.from("drivers").update({ online: false }).eq("user_id", uid);
        if (r.error) throw r.error;
      }
      const r = await supabase.from("profiles").update({ location_sharing: v }).eq("id", uid);
      if (r.error) throw r.error;
    } catch {
      toast.error("Couldn't update location sharing.");
    } finally {
      await Promise.all([refresh(), me.refetch()]);
      setSaving(false);
    }
  }
  async function progress(r: Ride) {
    if (saving || active?.id !== r.id) return;
    setSaving(true);
    try {
      if (r.status === "arrived") {
        if (!/^\d{4}$/.test(pin)) return;
        const result = await supabase.rpc("start_assigned_ride", { _ride: r.id, _pin: pin });
        setPin("");
        if (result.error) throw result.error;
      } else {
        const status =
          r.status === "driver_arriving"
            ? "arrived"
            : r.status === "ride_started" || r.status === "in_progress"
              ? "completed"
              : "driver_arriving";
        const result = await supabase
          .from("ride_requests")
          .update({ status })
          .eq("driver_id", uid)
          .eq("id", r.id)
          .eq("status", r.status)
          .select("id")
          .single();
        if (result.error) throw result.error;
        if (status === "completed") {
          setReceipt(r);
          void qc.invalidateQueries({ queryKey: ["driver-profile", uid] });
        }
      }
    } catch (e) {
      toast.error(
        e && typeof e === "object" && "message" in e
          ? String(e.message)
          : "Couldn't update your ride.",
      );
    } finally {
      await refresh();
      setSaving(false);
    }
  }
  const locationToggle = (
    <div className="pw-row">
      <span>
        Share live location<small>Required while online</small>
      </span>
      <Switch
        aria-label="Share live location"
        checked={sharing}
        disabled={saving || onlineBusy}
        onCheckedChange={consent}
      />
    </div>
  );
  const map = (
    <GoogleMap
      className="pw-map"
      pins={position ? [{ id: "me", kind: "me", pos: position }] : []}
      fitKey={position ? "located" : "city"}
      center={position ?? undefined}
    />
  );
  const wait = (
    <div className="pw-sheet">
      <h1>{online ? "Waiting for requests" : "You’re offline"}</h1>
      <small>
        {online ? "Nearby requests will appear here." : "Go online to receive ride requests."}
      </small>
      {!sharing && locationToggle}
      {!d.online && (
        <button
          className="pw-primary"
          disabled={!sharing || onlineBusy || saving}
          onClick={onOnline}
        >
          Go online
        </button>
      )}
    </div>
  );
  const available =
    mode.mode === "driver" && mode.gate === "approved" && !suspended && d.status === "approved";
  const started = active?.status === "ride_started" || active?.status === "in_progress";
  const arrived = active?.status === "arrived";
  return (
    <div className="pw-driver">
      <header className="sticky">
        {pool || safety ? (
          <button aria-label="Back to account" onClick={() => go("driver-account")}>
            <ArrowLeft />
          </button>
        ) : (
          <MobileMenu />
        )}
        {tab === "driver-rides" ? (
          <OpenWheelLogo className="mr-auto text-base" markClassName="size-7" />
        ) : (
          <h2>{pool ? "Pink Pool" : safety ? "Safety" : pages.find(([k]) => k === tab)?.[1]}</h2>
        )}
        <button aria-label="Safety and location" onClick={() => go("driver-safety")}>
          <ShieldCheck />
        </button>
      </header>
      {mode.ui}
      {!available ? (
        <main className="pw-body">
          <h1>
            {mode.loading
              ? "Loading…"
              : suspended || d.status === "suspended"
                ? "Account suspended"
                : d.status === "approved"
                  ? "You’re approved!"
                  : "Driver application"}
          </h1>
          {!mode.loading &&
            (suspended || d.status === "suspended" || d.status === "rejected" ? (
              <Link to="/contact">Contact support</Link>
            ) : d.status === "approved" ? (
              <button
                className="pw-primary"
                disabled={mode.busy || mode.gate !== "approved"}
                onClick={() => mode.switchTo("driver")}
              >
                Go to Driver Mode
              </button>
            ) : (
              <Link to="/driver-register">View application</Link>
            ))}
          <Link to="/book">Continue as passenger</Link>
        </main>
      ) : (
        <>
          <main className="pw-body">
            {tab !== "driver-rides" && active && (
              <button className="pw-note" onClick={() => go("driver-rides")}>
                Return to your active ride <ChevronRight />
              </button>
            )}
            <div hidden={tab !== "driver-rides"}>
              {active ? (
                <>
                  <RideMap ride={active} track={false} className="pw-trip-map" />
                  <div className="pw-sheet">
                    <h1>
                      {started
                        ? "Trip in progress"
                        : arrived
                          ? "You’ve arrived"
                          : active.status === "driver_assigned"
                            ? "Assigned ride"
                            : "Head to pickup"}
                    </h1>
                    <div className="pw-row">
                      <span>
                        {active.rider_name}
                        <small>{active.booking_code}</small>
                      </span>
                      <a aria-label="Contact rider" href={"tel:" + active.rider_phone}>
                        <Phone />
                      </a>
                    </div>
                    <Stops from={active.pickup} to={active.destination} />
                    <div className="pw-row">
                      Agreed cash fare <strong>{pkr(active.fare)}</strong>
                    </div>
                    {arrived && (
                      <label>
                        Ask the rider for their 4-digit PIN
                        <input
                          className="pw-pin"
                          type="password"
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={4}
                          value={pin}
                          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                        />
                      </label>
                    )}
                    <button
                      className="pw-primary"
                      disabled={saving || (arrived && pin.length !== 4)}
                      onClick={() => progress(active)}
                    >
                      {started
                        ? "Complete ride"
                        : arrived
                          ? "Verify PIN & start ride"
                          : active.status === "driver_arriving"
                            ? "I’ve arrived"
                            : active.status === "driver_assigned"
                              ? "Accept ride"
                              : "On my way"}
                    </button>
                    <SafetyActions
                      rideId={active.id}
                      shareText={
                        "Pink Wheel trip " +
                        active.booking_code +
                        ": " +
                        active.pickup +
                        " → " +
                        active.destination
                      }
                    />
                  </div>
                </>
              ) : receipt ? (
                <section className="pw-card text-center">
                  <CheckCircle2 className="mx-auto text-success" size={50} />
                  <h1>Ride completed</h1>
                  <small>Cash to collect</small>
                  <h1>{pkr(receipt.fare)}</h1>
                  <Stops from={receipt.pickup} to={receipt.destination} />
                  <small>This fare is not a payout record.</small>
                  <button className="pw-primary" onClick={() => setReceipt(null)}>
                    Back to drive
                  </button>
                  <button
                    onClick={() => {
                      setReceipt(null);
                      void go("driver-trips");
                    }}
                  >
                    View trip history
                  </button>
                </section>
              ) : (
                <>
                  <div className="pw-row">
                    <span className="pw-chip" data-online={online}>
                      {online ? "● Online" : "○ Offline"}
                    </span>
                    {d.online && (
                      <button
                        className="pw-chip"
                        disabled={onlineBusy || saving}
                        onClick={onOnline}
                      >
                        Go offline
                      </button>
                    )}
                  </div>
                  {d.online && error && (
                    <button role="alert" className="pw-note" onClick={() => go("driver-safety")}>
                      <MapPin />
                      {error}
                    </button>
                  )}
                  {online ? (
                    <IncomingRideOffers uid={uid} enabled mobile={{ map, waiting: wait }} />
                  ) : (
                    <>
                      {map}
                      {wait}
                    </>
                  )}
                </>
              )}
            </div>
            {(tab === "driver-trips" || tab === "driver-earnings") && (
              <DriverTrips key={tab} uid={uid} rides={rides} earn={tab === "driver-earnings"} />
            )}
            {pool ? (
              <DriverPoolSection uid={uid} approved={available} />
            ) : safety ? (
              <>
                <h1>Safety & location</h1>
                <div className="pw-card">
                  {locationToggle}
                  <small>
                    Only your assigned rider and authorized admins can see your exact position while
                    you’re online.
                  </small>
                  {d.online && error && <p role="alert">{error}</p>}
                </div>
                <Link className="pw-card" to="/account">
                  Emergency contact
                </Link>
                <Link className="pw-card" to="/safety">
                  Safety guidelines
                </Link>
                <Link className="pw-card" to="/contact">
                  Contact support
                </Link>
                <a className="pw-outline text-destructive" href="tel:15">
                  Emergency help · Call 15
                </a>
              </>
            ) : (
              tab === "driver-account" && (
                <>
                  <DriverProfile {...props} hideOnlineControl />
                  <details className="pw-card">
                    <summary>Driving documents</summary>
                    {rest.docs.map((doc) => (
                      <div className="pw-row capitalize" key={doc.id}>
                        {doc.doc_type.replaceAll("_", " ")}
                        <small>{doc.verified ? "Verified" : "Under review"}</small>
                      </div>
                    ))}
                  </details>
                  <button className="pw-card pw-row" onClick={() => go("driver-pool")}>
                    <Users />
                    Pink Pool
                    <ChevronRight />
                  </button>
                  <button className="pw-card pw-row" onClick={() => go("driver-safety")}>
                    <ShieldCheck />
                    Safety & location
                    <ChevronRight />
                  </button>
                  <button
                    className="pw-outline"
                    disabled={mode.busy || !!active}
                    onClick={() => mode.switchTo("passenger")}
                  >
                    Switch to passenger mode
                  </button>
                  <button
                    disabled={!!active || saving}
                    onClick={async () => {
                      if (!confirm("Go offline and sign out?")) return;
                      await mode.goOffline();
                      const result = await supabase.auth.signOut();
                      if (result.error) return toast.error(result.error.message);
                      qc.clear();
                      await navigate({ to: "/" });
                    }}
                  >
                    Sign out
                  </button>
                </>
              )
            )}
          </main>
          <nav aria-label="Driver tabs">
            {pages.map(([key, label, Icon]) => (
              <button
                key={key}
                aria-current={tab === key ? "page" : undefined}
                onClick={() => go(key)}
              >
                <Icon size={20} />
                {label}
              </button>
            ))}
          </nav>
        </>
      )}
    </div>
  );
}
