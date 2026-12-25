import { ApiError, upstreamInvalid, unavailable, invalidInput } from "./errors.ts";
import type { JsonObject } from "./backend.server.ts";
import { isObject } from "./validation.ts";
import { SERVICE_BOUNDS, type LatLng } from "../maps/cities.ts";
import { dbNumber, dbString, dbId, point, textValue, type Vehicle } from "./ride-types.ts";

export interface RouteInfo {
  distanceKm: number;
  durationMin: number;
  polyline: string;
  routingMode: "DRIVE" | "TWO_WHEELER";
}
export interface Maps {
  autocomplete(input: string, sessionToken: string, near: LatLng | null): Promise<unknown>;
  details(placeId: string, sessionToken: string | null): Promise<unknown>;
  reverse(p: LatLng): Promise<{ address: string; placeId: string | null }>;
  route(pickup: LatLng, dropoff: LatLng, vehicle: Vehicle): Promise<RouteInfo>;
}
const GATEWAY = "https://connector-gateway.lovable.dev/google_maps";
const fields = "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline";
const obj = (v: unknown): JsonObject => {
  if (!isObject(v)) throw upstreamInvalid();
  return v;
};
const str = (v: unknown) => (typeof v === "string" ? v : "");
function resultList(v: unknown): unknown[] {
  if (!Array.isArray(v)) throw upstreamInvalid();
  return v;
}
export function placeIdValue(value: unknown) {
  const v = textValue(value, 5, 300);
  if (!/^[A-Za-z0-9_-]+$/.test(v)) throw invalidInput();
  return v;
}
function providerPoint(location: unknown) {
  const loc = obj(location);
  return { lat: dbNumber(loc["latitude"], -90, 90), lng: dbNumber(loc["longitude"], -180, 180) };
}
export function createMaps(
  getConfig = () => ({
    lovableKey: process.env["LOVABLE_API_KEY"],
    mapsKey: process.env["GOOGLE_MAPS_API_KEY"],
  }),
  fetcher: typeof fetch = fetch,
): Maps {
  async function call(path: string, body?: JsonObject, fieldMask?: string): Promise<JsonObject> {
    const { lovableKey, mapsKey } = getConfig();
    if (!lovableKey || !mapsKey) throw unavailable();
    const headers = new Headers({
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": mapsKey,
      Accept: "application/json",
    });
    if (body) headers.set("Content-Type", "application/json");
    if (fieldMask) headers.set("X-Goog-FieldMask", fieldMask);
    let r: Response;
    try {
      r = await fetcher(GATEWAY + path, {
        method: body ? "POST" : "GET",
        headers,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw unavailable();
    }
    if (!r.ok) {
      try {
        await r.body?.cancel();
      } catch {
        /* never log provider details */
      }
      if (r.status === 429)
        throw new ApiError(429, "RATE_LIMITED", "Map service limit reached. Try again later.", 60);
      // A mode unavailable on Routes can be retried with DRIVE, never a provider/key error.
      if (r.status === 400 && path === "/routes/directions/v2:computeRoutes")
        throw new ApiError(422, "NO_ROUTE", "No route was found for this travel mode.");
      throw unavailable();
    }
    try {
      return obj(await r.json());
    } catch {
      throw upstreamInvalid();
    }
  }
  async function routeFor(
    pickup: LatLng,
    dropoff: LatLng,
    mode: "DRIVE" | "TWO_WHEELER",
  ): Promise<RouteInfo> {
    const j = await call(
      "/routes/directions/v2:computeRoutes",
      {
        origin: { location: { latLng: { latitude: pickup.lat, longitude: pickup.lng } } },
        destination: { location: { latLng: { latitude: dropoff.lat, longitude: dropoff.lng } } },
        travelMode: mode,
        ...(mode === "DRIVE" ? { routingPreference: "TRAFFIC_AWARE" } : {}),
        regionCode: "pk",
        units: "METRIC",
      },
      fields,
    );
    if (j["routes"] === undefined || (Array.isArray(j["routes"]) && !j["routes"].length))
      throw new ApiError(422, "NO_ROUTE", "No driving route was found between these points.");
    const r = obj(resultList(j["routes"])[0]),
      poly = obj(r["polyline"]);
    const duration = dbString(r["duration"]);
    if (!/^\d+(?:\.\d+)?s$/.test(duration)) throw upstreamInvalid();
    const distanceKm = Math.round(dbNumber(r["distanceMeters"], 1, 3_000_000) / 100) / 10;
    const secs = Number(duration.slice(0, -1));
    const encoded = dbString(poly["encodedPolyline"]);
    if (
      !Number.isFinite(secs) ||
      secs <= 0 ||
      secs > 172800 ||
      !encoded.length ||
      encoded.length > 200_000
    )
      throw upstreamInvalid();
    if (distanceKm <= 0)
      throw new ApiError(422, "NO_ROUTE", "Choose different pickup and drop-off points.");
    return {
      distanceKm,
      durationMin: Math.max(1, Math.round(secs / 60)),
      polyline: encoded,
      routingMode: mode,
    };
  }
  return {
    async autocomplete(input, sessionToken, near) {
      dbId(sessionToken);
      const j = await call(
        "/places/v1/places:autocomplete",
        {
          input,
          sessionToken,
          includedRegionCodes: ["pk"],
          languageCode: "en",
          locationBias: near
            ? { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 30000 } }
            : { rectangle: SERVICE_BOUNDS },
        },
        "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat",
      );
      const suggestions = j["suggestions"] === undefined ? [] : resultList(j["suggestions"]);
      return suggestions
        .flatMap((s) => {
          const v = obj(s);
          if (!isObject(v["placePrediction"])) return [];
          const p = v["placePrediction"],
            st = isObject(p["structuredFormat"]) ? p["structuredFormat"] : {};
          const getText = (x: unknown) => (isObject(x) ? str(x["text"]) : "");
          const id = str(p["placeId"]);
          if (!/^[A-Za-z0-9_-]{5,300}$/.test(id)) return [];
          return [
            {
              placeId: id,
              main: getText(st["mainText"]) || getText(p["text"]),
              secondary: getText(st["secondaryText"]),
              text: getText(p["text"]),
            },
          ];
        })
        .slice(0, 6);
    },
    async details(id, sessionToken) {
      const valid = placeIdValue(id);
      const j = await call(
        `/places/v1/places/${valid}${sessionToken ? `?sessionToken=${encodeURIComponent(sessionToken)}` : ""}`,
        undefined,
        "id,displayName,formattedAddress,location",
      );
      if (j["id"] !== valid) throw upstreamInvalid();
      const loc = providerPoint(j["location"]),
        name = isObject(j["displayName"]) ? str(j["displayName"]["text"]) : "";
      return {
        placeId: valid,
        address: [name, str(j["formattedAddress"])].filter(Boolean).join(", "),
        ...loc,
      };
    },
    async reverse(p) {
      const location = point(p);
      const j = await call(
        `/maps/api/geocode/json?latlng=${location.lat},${location.lng}&region=pk&language=en`,
      );
      if (j["status"] !== "OK" && j["status"] !== "ZERO_RESULTS") throw unavailable();
      const list = resultList(j["results"]);
      const r = list.length ? obj(list[0]) : {};
      const address =
        str(r["formatted_address"]).trim() || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
      const id = str(r["place_id"]);
      return {
        address: address.slice(0, 300),
        placeId: /^[A-Za-z0-9_-]{5,300}$/.test(id) ? id : null,
      };
    },
    async route(p, d, v) {
      const mode = v === "car" ? "DRIVE" : "TWO_WHEELER";
      try {
        return await routeFor(p, d, mode);
      } catch (e) {
        if (mode === "TWO_WHEELER" && e instanceof ApiError && e.code === "NO_ROUTE")
          return routeFor(p, d, "DRIVE");
        throw e;
      }
    },
  };
}
