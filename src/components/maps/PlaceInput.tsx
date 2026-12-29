import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MapPin, LocateFixed, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { placeAutocomplete, placeDetails, reverseGeocode } from "@/lib/maps/maps.functions";
import type { LatLng } from "@/lib/maps/cities";
import { cn } from "@/lib/utils";

export type Place = { address: string; lat: number; lng: number; placeId: string | null };

type Sug = { placeId: string; main: string; secondary: string; text: string };

export function PlaceInput({
  value, onChange, placeholder, near, allowGps, dot = "pickup",
}: {
  value: Place | null;
  onChange: (p: Place | null) => void;
  placeholder: string;
  near?: LatLng | undefined;
  allowGps?: boolean | undefined;
  dot?: "pickup" | "dropoff" | undefined;
}) {
  const auto = useServerFn(placeAutocomplete);
  const details = useServerFn(placeDetails);
  const rev = useServerFn(reverseGeocode);
  const [text, setText] = useState(value?.address ?? "");
  const [sugs, setSugs] = useState<Sug[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);
  const token = useRef<string>(crypto.randomUUID());
  const reqId = useRef(0);
  const dirty = useRef(false);
  const editing = useRef(false);
  const focused = useRef(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!dirty.current) setText(value?.address ?? "");
  }, [value?.address]);
  useEffect(() => () => {
    ++reqId.current;
    if (blurTimer.current) clearTimeout(blurTimer.current);
  }, []);

  function invalidate() {
    const id = ++reqId.current;
    setSugs([]);
    setOpen(false);
    setLoading(false);
    setGettingLocation(false);
    return id;
  }

  useEffect(() => {
    if (!editing.current) return;
    const q = text.trim();
    if (q.length < 2) return;
    const id = reqId.current;
    let live = true;
    const t = setTimeout(async () => {
      try {
        if (!live || id !== reqId.current) return;
        setLoading(true);
        const res = await auto({ data: { input: q, sessionToken: token.current, near } });
        if (live && id === reqId.current) { setSugs(res); setOpen(focused.current && res.length > 0); }
      } catch (e) {
        if (live && id === reqId.current) toast.error((e as Error).message);
      } finally { if (live && id === reqId.current) setLoading(false); }
    }, 300);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  async function pick(s: Sug) {
    const id = invalidate();
    const sessionToken = token.current;
    token.current = crypto.randomUUID();
    editing.current = false;
    dirty.current = true;
    onChange(null);
    setText(s.text);
    setLoading(true);
    try {
      const d = await details({ data: { placeId: s.placeId, sessionToken } });
      if (id !== reqId.current) return;
      const p = { address: d.address || s.text, lat: d.lat, lng: d.lng, placeId: d.placeId };
      dirty.current = false;
      setText(p.address);
      onChange(p);
    } catch (e) {
      if (id === reqId.current) toast.error((e as Error).message);
    } finally { if (id === reqId.current) setLoading(false); }
  }

  function locate() {
    if (!("geolocation" in navigator)) return toast.error("Your device can't share location.");
    const id = invalidate();
    editing.current = false;
    dirty.current = true;
    onChange(null);
    setGettingLocation(true);
    navigator.geolocation.getCurrentPosition(async (pos) => {
      if (id !== reqId.current) return;
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      try {
        const r = await rev({ data: p });
        if (id !== reqId.current) return;
        dirty.current = false;
        setText(r.address);
        onChange({ ...p, address: r.address, placeId: r.placeId });
      } catch (e) {
        if (id === reqId.current) toast.error((e as Error).message);
      } finally { if (id === reqId.current) setGettingLocation(false); }
    }, (e) => {
      if (id !== reqId.current) return;
      setGettingLocation(false);
      toast.error(e.code === 1 ? "Location is off for Pink Wheel. Type your address instead, or allow location in your browser settings." : "Couldn't get your location.");
    }, { enableHighAccuracy: true, timeout: 12000 });
  }

  return (
    <div className="relative">
      {dot === "pickup" ? (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute left-2.5 top-6 h-5 w-5 -translate-y-1/2 text-primary">
          <circle cx="6.5" cy="17.5" r="2.3" />
          <circle cx="18" cy="17.5" r="2.3" />
          <path d="M5 14.5c.7-1.8 2-2.5 4.2-2.5h2v5.5H8.8" />
          <path d="M11.2 17.5h2.5l2.2-7.5c.3-1 .9-1.5 1.7-1.5H19" />
          <path d="M14.8 7h2.4" />
          <path d="M16.2 14.5c1.1-.2 2.2.3 2.8 1.1" />
        </svg>
      ) : (
        <span className="absolute left-3 top-6 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-primary-foreground ring-2 ring-primary" />
      )}
      <Input
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => { invalidate(); dirty.current = true; editing.current = true; setText(e.target.value); onChange(null); }}
        onFocus={() => { focused.current = true; if (blurTimer.current) clearTimeout(blurTimer.current); if (sugs.length) setOpen(true); }}
        onBlur={() => { focused.current = false; blurTimer.current = setTimeout(() => setOpen(false), 150); }}
        className={cn("h-12 rounded-2xl", dot === "pickup" ? "pl-9" : "pl-8", allowGps ? "pr-20" : loading ? "pr-10" : "")}
      />
      {loading && <Loader2 className={cn("absolute top-6 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground", allowGps ? "right-12" : "right-3")} />}
      {allowGps && <button type="button" onClick={locate} disabled={gettingLocation} aria-label="Use my current location"
        className="absolute right-2 top-6 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-accent text-primary">
        {gettingLocation ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}
      </button>}
      {!value && text.trim().length > 1 && !open && !loading && !gettingLocation && (
        <p className="mt-1 text-xs text-destructive">Choose an address from the list so we can find it on the map.</p>
      )}
      {open && sugs.length > 0 && (
        <ul className="absolute z-30 mt-1 w-full overflow-hidden rounded-2xl border border-border bg-card shadow-card">
          {sugs.map((s) => (
            <li key={s.placeId}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)}
                className="flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-accent">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span><span className="block text-sm font-medium">{s.main}</span><span className="block text-xs text-muted-foreground">{s.secondary}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
