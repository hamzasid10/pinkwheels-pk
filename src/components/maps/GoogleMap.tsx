import { useEffect, useRef, useState } from "react";
import { CITIES, decodePolyline, type LatLng } from "@/lib/maps/cities";
import { cn } from "@/lib/utils";
import { ChevronRight, LocateFixed, Minus, Navigation, Plus, ShieldCheck } from "lucide-react";

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window { __pwMapsInit?: () => void; google?: any }
}

let loader: Promise<any> | null = null;
export function loadGoogleMaps(): Promise<any> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.google?.maps?.Map) return Promise.resolve(window.google);
  if (loader) return loader;
  const env = import.meta.env as Record<string, string | undefined>;
  const channel = env["VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_TRACKING_ID"] ?? "";
  // The managed Google Maps connection serves its own browser key on the Lovable
  // preview hosts and on the published custom domain, so one key covers every origin.
  const key = env["VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY"];
  loader = new Promise((resolve, reject) => {
    if (!key) { loader = null; reject(new Error("Map key missing")); return; }
    window.__pwMapsInit = () => resolve(window.google);
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${key}&loading=async&callback=__pwMapsInit&channel=${channel}&region=PK&language=en`;
    s.async = true;
    s.onerror = () => { loader = null; reject(new Error("Map failed to load")); };
    document.head.appendChild(s);
  });
  return loader;
}

export type MapPin = { id: string; pos: LatLng; kind: "pickup" | "dropoff" | "driver" | "car" | "scooty" | "bike" | "me"; draggable?: boolean; label?: string };

const GLYPH: Record<string, string> = {
  car: '<path d="M9 21h14l-1.6-4.6A2 2 0 0 0 19.5 15h-7a2 2 0 0 0-1.9 1.4Z M8 21v3h2v-1.5h12V24h2v-3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>',
  scooty: '<g fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="22" r="2.2"/><circle cx="21.5" cy="22" r="2.2"/><path d="M13 22h6l2-6h-2.5M18 16l-3 6"/></g>',
  bike: '<g fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><circle cx="10.5" cy="21.5" r="2.6"/><circle cx="21.5" cy="21.5" r="2.6"/><path d="M10.5 21.5l4-5h4l3 5M14 14h3"/></g>',
};

function svgIcon(g: any, kind: MapPin["kind"], dim: boolean) {
  let svg = "", size = 32;
  let anchorY = 16;
  if (kind === "pickup") {
    size = 44; anchorY = 40;
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><circle cx="22" cy="20" r="18" fill="#d9668f" fill-opacity=".22"/><path d="M22 40l-5-7h10Z" fill="#c6658a"/><circle cx="22" cy="20" r="14.5" fill="#c6658a" stroke="#fff" stroke-width="2.5"/><g transform="translate(11 9) scale(.92)" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="17.5" r="2.3"/><circle cx="18" cy="17.5" r="2.3"/><path d="M5 14.5c.7-1.8 2-2.5 4.2-2.5h2v5.5H8.8"/><path d="M11.2 17.5h2.5l2.2-7.5c.3-1 .9-1.5 1.7-1.5H19"/><path d="M14.8 7h2.4"/><path d="M16.2 14.5c1.1-.2 2.2.3 2.8 1.1"/></g></svg>`;
  } else if (kind === "dropoff") {
    size = 40; anchorY = 36;
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><path d="M20 36l-4.5-6h9Z" fill="#18181b"/><rect x="6" y="4" width="28" height="27" rx="8" fill="#18181b" stroke="#fff" stroke-width="2.5"/><path d="M15.5 11.5v13M15.5 12h9.5l-2 3.5 2 3.5h-9.5" fill="#fff" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  } else if (kind === "me") {
    size = 40; anchorY = 20;
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="#3b82f6" fill-opacity=".22"/><circle cx="20" cy="20" r="8.5" fill="#2563eb" stroke="#fff" stroke-width="3.5"/></svg>`;
  } else {
    const v = kind === "driver" ? "car" : kind;
    svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" opacity="${dim ? 0.35 : 1}"><circle cx="16" cy="16" r="15" fill="#d9668f" fill-opacity=".22"/><circle cx="16" cy="16" r="11.5" fill="#c6658a" stroke="#fff" stroke-width="2"/><g transform="translate(16 16) scale(.62) translate(-16 -19)">${GLYPH[v]}</g></svg>`;
  }
  return { url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg), scaledSize: new g.maps.Size(size, size), anchor: new g.maps.Point(size / 2, anchorY) };
}

const DARK_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#1d222c" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#cbd5e1" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#181d26" }] },
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#1c3329" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#162a45" }] },
  { featureType: "road", elementType: "geometry.fill", stylers: [{ color: "#2b3342" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#1f2633" }] },
  { featureType: "road.highway", elementType: "geometry.fill", stylers: [{ color: "#3b4f73" }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#2c3d5c" }] },
];

const mapStyles = () => (document.documentElement.classList.contains("dark") ? DARK_STYLES : []);

function isCredentialedPreview() {
  return /-devserver-/.test(window.location.hostname);
}

export type CenterPicker = {
  label?: string | undefined;
  address?: string | undefined;
  loading?: boolean | undefined;
  onPick: (pos: LatLng) => void;
};

export function GoogleMap({
  pins = [], polyline, onPinDrag, onMapClick, className, fitKey, center, emphasize, controls, onLocate, centerPicker, children,
}: {
  /** Fade vehicle markers that aren't this kind. */
  emphasize?: string | undefined;
  /** Show floating zoom + locate controls. */
  controls?: boolean | undefined;
  onLocate?: ((pos: LatLng) => void) | undefined;
  /** Show inDrive-style centered pickup pin + floating address bubble. */
  centerPicker?: CenterPicker | undefined;
  children?: React.ReactNode;
  pins?: MapPin[] | undefined;
  polyline?: string | null | undefined;
  onPinDrag?: ((id: string, pos: LatLng) => void) | undefined;
  onMapClick?: ((pos: LatLng) => void) | undefined;
  className?: string | undefined;
  /** Changing this re-fits the map to all pins + route. */
  fitKey?: string | undefined;
  center?: LatLng | undefined;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const markers = useRef<Map<string, any>>(new Map());
  const line = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dragRef = useRef(onPinDrag); dragRef.current = onPinDrag;
  const clickRef = useRef(onMapClick); clickRef.current = onMapClick;
  const pickerRef = useRef(centerPicker); pickerRef.current = centerPicker;
  const userDragged = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [me, setMe] = useState<LatLng | null>(null);
  const [picked, setPicked] = useState<MapPin | null>(null);
  const pinsRef = useRef(pins); pinsRef.current = pins;

  function locate() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((p) => {
      const pos = { lat: p.coords.latitude, lng: p.coords.longitude };
      setMe(pos);
      map.current?.panTo(pos); map.current?.setZoom(17);
      onLocate?.(pos);
    }, () => {}, { enableHighAccuracy: true, timeout: 10000 });
  }
  const zoom = (d: number) => map.current?.setZoom((map.current.getZoom() ?? 12) + d);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (p) => setMe({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => {},
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  useEffect(() => {
    if (isCredentialedPreview()) { setErr("Map preview isn't available on this link. Open the app preview or published site to see the live map."); return; }
    let cancelled = false;
    loadGoogleMaps().then((g) => {
      if (cancelled || !el.current) return;
      const c = center ?? { lat: CITIES[0].lat, lng: CITIES[0].lng };
      map.current = new g.maps.Map(el.current, {
        center: c, zoom: 17, disableDefaultUI: true, zoomControl: false, clickableIcons: false,
        gestureHandling: "greedy", styles: mapStyles(),
        restriction: { latLngBounds: { north: 37.2, south: 23.5, west: 60.8, east: 77.9 }, strictBounds: false },
      });
      map.current.addListener("click", (e: any) => clickRef.current?.({ lat: e.latLng.lat(), lng: e.latLng.lng() }));
      map.current.addListener("dragstart", () => {
        if (pickerRef.current) { userDragged.current = true; setDragging(true); }
      });
      map.current.addListener("idle", () => {
        if (!userDragged.current) return;
        userDragged.current = false;
        setDragging(false);
        const c2 = map.current?.getCenter();
        if (c2 && pickerRef.current) pickerRef.current.onPick({ lat: c2.lat(), lng: c2.lng() });
      });
      setReady(true);
    }).catch((e) => setErr(e.message));
    const observer = new MutationObserver(() => map.current?.setOptions({ styles: mapStyles() }));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => { cancelled = true; observer.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // reconcile markers
  useEffect(() => {
    if (!ready) return;
    const g = window.google;
    const seen = new Set<string>();
    const all: MapPin[] = me ? [...pins, { id: "__me", pos: me, kind: "me", label: "You are here" }] : pins;
    for (const p of all) {
      const dim = !!emphasize && ["car", "scooty", "bike"].includes(p.kind) && p.kind !== emphasize;
      seen.add(p.id);
      let m = markers.current.get(p.id);
      if (!m) {
        m = new g.maps.Marker({ map: map.current, position: p.pos, draggable: !!p.draggable, icon: svgIcon(g, p.kind, dim), title: p.label, zIndex: p.kind === "me" ? 12 : p.kind === "pickup" || p.kind === "dropoff" ? 10 : 1, ...(["car", "scooty", "bike"].includes(p.kind) ? { animation: g.maps.Animation.DROP } : {}) });
        m.addListener("click", () => { const cur = pinsRef.current.find((x) => x.id === p.id); if (cur && ["car", "scooty", "bike", "driver"].includes(cur.kind)) setPicked(cur); });
        m.addListener("dragend", (e: any) => dragRef.current?.(p.id, { lat: e.latLng.lat(), lng: e.latLng.lng() }));
        markers.current.set(p.id, m);
      } else {
        m.setPosition(p.pos);
        m.setDraggable(!!p.draggable);
        m.setIcon(svgIcon(g, p.kind, dim));
      }
    }
    for (const [id, m] of markers.current) if (!seen.has(id)) { m.setMap(null); markers.current.delete(id); }
  }, [ready, pins, me, emphasize]);

  useEffect(() => {
    if (!ready) return;
    const g = window.google;
    (line.current as any[] | null)?.forEach((l) => l.setMap(null));
    line.current = null;
    if (polyline) {
      const path = decodePolyline(polyline);
      line.current = [
        new g.maps.Polyline({ map: map.current, path, strokeColor: "#f472b6", strokeOpacity: 0.25, strokeWeight: 18, zIndex: 1 }),
        new g.maps.Polyline({ map: map.current, path, strokeColor: "#ec4899", strokeOpacity: 0.42, strokeWeight: 11, zIndex: 2 }),
        new g.maps.Polyline({ map: map.current, path, strokeColor: "#db2777", strokeOpacity: 1, strokeWeight: 5, zIndex: 3 }),
        new g.maps.Polyline({ map: map.current, path, strokeColor: "#fbcfe8", strokeOpacity: 0.7, strokeWeight: 1.5, zIndex: 4 }),
      ];
    }
  }, [ready, polyline]);

  useEffect(() => {
    if (!ready) return;
    const g = window.google;
    const pts: LatLng[] = [...pins.filter((p) => p.kind === "pickup" || p.kind === "dropoff" || p.kind === "driver").map((p) => p.pos), ...(polyline ? decodePolyline(polyline) : [])];
    if (pts.length === 1) { map.current.panTo(pts[0]); map.current.setZoom(17); }
    else if (pts.length > 1) {
      const b = new g.maps.LatLngBounds();
      pts.forEach((p) => b.extend(p));
      map.current.fitBounds(b, { top: 60, bottom: 60, left: 40, right: 40 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey]);

  useEffect(() => {
    if (!ready || !center) return;
    map.current.panTo(center);
    if (centerPicker && (map.current.getZoom() ?? 14) < 16) map.current.setZoom(17);
  }, [ready, center?.lat, center?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={cn("relative overflow-hidden rounded-3xl bg-gradient-blush", className)}>
      <div ref={el} className="absolute inset-0" />
      {ready && centerPicker && (
        <>
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div className="relative flex flex-col items-center">
              <div className="absolute top-0 h-14 w-14 -translate-y-1/2 rounded-full bg-primary/15" />
              <div className={cn("flex -translate-y-full flex-col items-center transition-transform duration-150", dragging && "-translate-y-[calc(100%+6px)]")}>
                <div className="mb-2 max-w-[260px] rounded-2xl bg-card px-4 py-2 text-left text-card-foreground shadow-card">
                  <span className="block text-[11px] font-medium text-muted-foreground">{centerPicker.label ?? "Pickup point"}</span>
                  <span className="flex items-center gap-1 text-sm font-semibold leading-snug">
                    <span className="truncate">{centerPicker.loading ? "Locating…" : centerPicker.address || "Move map to set pickup"}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  </span>
                </div>
                <div className="grid h-11 w-11 place-items-center rounded-2xl border-2 border-card bg-primary text-primary-foreground shadow-card">
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6">
                    <circle cx="6.5" cy="17.5" r="2.3" />
                    <circle cx="18" cy="17.5" r="2.3" />
                    <path d="M5 14.5c.7-1.8 2-2.5 4.2-2.5h2v5.5H8.8" />
                    <path d="M11.2 17.5h2.5l2.2-7.5c.3-1 .9-1.5 1.7-1.5H19" />
                    <path d="M14.8 7h2.4" />
                    <path d="M16.2 14.5c1.1-.2 2.2.3 2.8 1.1" />
                  </svg>
                </div>
                <span className="h-3.5 w-0.5 rounded-full bg-foreground" />
              </div>
            </div>
          </div>
          <button type="button" aria-label="My location" onClick={locate}
            className="absolute bottom-3 right-3 z-10 grid h-11 w-11 place-items-center rounded-full bg-card text-foreground shadow-card transition-transform active:scale-95">
            <Navigation className="h-5 w-5" />
          </button>
        </>
      )}
      {ready && controls && (
        <div className="map-controls absolute right-3 z-10 flex flex-col gap-2">
          <button type="button" aria-label="My location" onClick={locate} className="map-fab"><LocateFixed className="h-4 w-4 text-primary" /></button>
          <button type="button" aria-label="Zoom in" onClick={() => zoom(1)} className="map-fab"><Plus className="h-4 w-4" /></button>
          <button type="button" aria-label="Zoom out" onClick={() => zoom(-1)} className="map-fab"><Minus className="h-4 w-4" /></button>
        </div>
      )}
      {picked && (
        <button type="button" onClick={() => setPicked(null)} className="animate-fade-in absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-2xl bg-card px-4 py-2.5 text-left text-xs shadow-card">
          <span className="flex items-center gap-1 font-semibold text-foreground"><ShieldCheck className="h-3.5 w-3.5 text-success" /> Verified female driver</span>
          <span className="mt-0.5 block capitalize text-muted-foreground">{picked.kind === "driver" ? "Your driver" : picked.kind} · available nearby</span>
        </button>
      )}
      {children}
      {!ready && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">
          {err ?? "Loading map…"}
        </div>
      )}
    </div>
  );
}
