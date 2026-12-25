import { upstreamInvalid } from "./errors.ts";
import type { JsonObject } from "./backend.server.ts";
import type { Maps } from "./maps.server.ts";
import { placeIdValue } from "./maps.server.ts";
import { exactKeys, jsonBody } from "./validation.ts";
import {
  type Context,
  change,
  dbNumber,
  dbString,
  one,
  pair,
  phoneValue,
  point,
  read,
  rows,
  rpc,
  textValue,
  uuid,
  vehicle,
} from "./ride-types.ts";
import * as R from "./rides.server.ts";
import * as D from "./drivers.server.ts";

const routes = {
  "/maps/autocomplete": "POST",
  "/maps/place-details": "POST",
  "/maps/reverse-geocode": "POST",
  "/maps/route": "POST",
  "/maps/nearby-drivers": "POST",
  "/fares": "GET",
  "/fares/estimate": "POST",
  "/me/profile": "PATCH",
  "/rides": "GET, POST",
  "/rides/active": "GET",
  "/rides/{id}": "GET",
  "/rides/{id}/cancel": "POST",
  "/rides/{id}/dispatch": "POST",
  "/rides/{id}/pin": "GET",
  "/rides/{id}/status": "POST",
  "/rides/{id}/start": "POST",
  "/rides/{id}/tracking": "GET",
  "/rides/{id}/offers": "GET",
  "/drivers/me": "GET",
  "/drivers/register": "POST",
  "/drivers/vehicles": "POST",
  "/drivers/submit": "POST",
  "/drivers/mode": "POST",
  "/drivers/availability": "POST",
  "/drivers/location-consent": "POST",
  "/drivers/location": "POST",
  "/drivers/rides": "GET",
  "/drivers/rides/active": "GET",
  "/drivers/offers": "GET",
  "/drivers/dispatch": "POST",
  "/offers/{id}/negotiate": "POST",
  "/offers/{id}/respond": "POST",
} as const;
type Path = keyof typeof routes;
export type Match = { path: Path; methods: string; id?: string };
export const phase2Paths = routes;
export function matchPhase2(path: string): Match | null {
  if (Object.hasOwn(routes, path) && !path.includes("{")) {
    const k = path as Path;
    return { path: k, methods: routes[k] };
  }
  // Only match exact UUID-based resource paths; no suffixes, encodings, arbitrary path params or query ops.
  const m =
    /^\/(rides|offers)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/[^/]+)?$/i.exec(
      path,
    );
  if (!m) return null;
  const k = `/${m[1]}/{id}${m[3] ?? ""}` as Path;
  if (!Object.hasOwn(routes, k)) return null;
  return { path: k, methods: routes[k], id: uuid(m[2]) };
}
function idOf(m: Match) {
  if (!m.id) throw upstreamInvalid();
  return m.id;
}
async function near(c: Context, b: JsonObject) {
  exactKeys(b, ["lat", "lng"]);
  const p = point(b, true);
  // RLS hides settings from many riders; same 10 km fallback as the web map.
  const setting = one(await read(c, "app_settings", { select: "dispatch_radius_km", limit: "1" }));
  const radius = setting ? dbNumber(setting["dispatch_radius_km"], 0.01, 50) : 10;
  const result = rows(
    await rpc(c, "nearby_drivers", { _lat: p.lat, _lng: p.lng, _radius_km: radius }),
  );
  return {
    drivers: result
      .slice(0, 40)
      .map((r) => ({
        lat: Math.round(dbNumber(r["lat"], -90, 90) * 300) / 300,
        lng: Math.round(dbNumber(r["lng"], -180, 180) * 300) / 300,
        vehicle: r["vehicle"] === null ? null : dbString(r["vehicle"]),
      })),
  };
}
async function updateProfile(c: Context, b: JsonObject) {
  exactKeys(b, ["fullName", "phone", "city"]);
  const r = one(
    await change(
      c,
      "profiles",
      "PATCH",
      { select: "id,full_name,phone,city", id: `eq.${c.actor.userId}` },
      {
        full_name: textValue(b["fullName"], 2, 100),
        phone: phoneValue(b["phone"]),
        city: textValue(b["city"], 2, 60),
      },
    ),
  );
  if (!r || r["id"] !== c.actor.userId) throw upstreamInvalid();
  return {
    id: c.actor.userId,
    fullName: dbString(r["full_name"]),
    phone: dbString(r["phone"]),
    city: dbString(r["city"]),
  };
}
export async function handlePhase2(
  c: Context,
  maps: Maps,
  m: Match,
  request: Request,
): Promise<{ data: unknown; status: number }> {
  const path = m.path;
  const ok = (data: unknown, status = 200) => ({ data, status });
  const body = () => jsonBody(request);
  // Expensive provider calls share an account quota; location and PIN have tighter limits.
  if (
    path.startsWith("/maps/") ||
    path === "/fares/estimate" ||
    (path === "/rides" && request.method === "POST")
  )
    await c.limit("maps", c.actor.userId, 30, 60_000);
  if (path === "/drivers/location") await c.limit("location", c.actor.userId, 12, 60_000);
  if (path === "/rides" && request.method === "POST")
    await c.limit("booking", c.actor.userId, 6, 60_000);
  switch (path) {
    case "/maps/autocomplete": {
      const b = await body();
      exactKeys(b, ["input", "sessionToken", "near"]);
      return ok({
        suggestions: await maps.autocomplete(
          textValue(b["input"], 2, 120),
          uuid(b["sessionToken"]),
          b["near"] === null ? null : point(b["near"], true),
        ),
      });
    }
    case "/maps/place-details": {
      const b = await body();
      exactKeys(b, ["placeId", "sessionToken"]);
      return ok(
        await maps.details(
          placeIdValue(b["placeId"]),
          b["sessionToken"] === null ? null : uuid(b["sessionToken"]),
        ),
      );
    }
    case "/maps/reverse-geocode":
      return ok(await maps.reverse(point(await body(), true)));
    case "/maps/route": {
      const b = await body();
      exactKeys(b, ["pickup", "dropoff", "vehicle"]);
      const p = pair(b);
      return ok(await maps.route(p.pickup, p.dropoff, vehicle(b["vehicle"])));
    }
    case "/maps/nearby-drivers":
      return ok(await near(c, await body()));
    case "/fares":
      return ok(await R.fares(c));
    case "/fares/estimate":
      return ok(await R.getEstimate(c, maps, await body()));
    case "/me/profile":
      return ok(await updateProfile(c, await body()));
    case "/rides":
      return request.method === "POST"
        ? R.createRide(c, maps, await body())
        : ok(await R.listRides(c, "rider"));
    case "/rides/active":
      return ok(await R.listRides(c, "rider", true));
    case "/rides/{id}":
      return ok(await R.rideDetail(c, idOf(m)));
    case "/rides/{id}/cancel":
      return ok(await R.cancelRide(c, idOf(m)));
    case "/rides/{id}/dispatch":
      return ok(await R.dispatchRide(c, idOf(m)));
    case "/rides/{id}/pin":
      return ok(await R.riderPin(c, idOf(m)));
    case "/rides/{id}/status":
      return ok(await R.driverStatus(c, idOf(m), await body()));
    case "/rides/{id}/start":
      return ok(await R.startRide(c, idOf(m), await body()));
    case "/rides/{id}/tracking":
      return ok(await R.tracking(c, idOf(m)));
    case "/rides/{id}/offers":
      return ok(await R.riderOffers(c, idOf(m)));
    case "/drivers/me":
      return ok(await D.driverOverview(c));
    case "/drivers/register":
      return ok(await D.registerDriver(c, await body()));
    case "/drivers/vehicles":
      return ok(await D.saveVehicle(c, await body()));
    case "/drivers/submit":
      return ok(await D.submitDriver(c, await body()));
    case "/drivers/mode":
      return ok(await D.setMode(c, await body()));
    case "/drivers/availability":
      return ok(await D.availability(c, await body()));
    case "/drivers/location-consent":
      return ok(await D.consent(c, await body()));
    case "/drivers/location":
      return ok(await D.sendLocation(c, await body()));
    case "/drivers/rides":
      return ok(await R.listRides(c, "driver"));
    case "/drivers/rides/active":
      return ok(await R.listRides(c, "driver", true));
    case "/drivers/offers":
      return ok(await R.driverOffers(c));
    case "/drivers/dispatch":
      return ok(await R.driverDispatch(c));
    case "/offers/{id}/negotiate":
      return ok(await R.negotiate(c, idOf(m), await body()));
    case "/offers/{id}/respond":
      return ok(await R.legacyRespond(c, idOf(m), await body()));
  }
}
