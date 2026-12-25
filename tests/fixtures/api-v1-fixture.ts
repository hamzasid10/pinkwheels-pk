/**
 * TEST ONLY: deterministic in-memory Auth/PostgREST/Maps/WhatsApp substitutes.
 * No environment or database access and no outbound network calls. This is not
 * a Postgres/RLS emulator: the SQL locking, defaults and permissions in here
 * are deliberately limited to supporting the mobile-contract scenarios.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { once } from "node:events";
import { createApiV1Handler } from "../../src/lib/api-v1/handler.server.ts";
import { createSupabaseBackend, type JsonObject } from "../../src/lib/api-v1/backend.server.ts";
import { createMaps } from "../../src/lib/api-v1/maps.server.ts";
import { createSosTransport } from "../../src/lib/api-v1/safety.server.ts";

export const ids = {
  rider: "11111111-1111-4111-8111-111111111111",
  driver: "22222222-2222-4222-8222-222222222222",
  stranger: "33333333-3333-4333-8333-333333333333",
  applicant: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  ride: "44444444-4444-4444-8444-444444444444",
  offer: "55555555-5555-4555-8555-555555555555",
  vehicle: "66666666-6666-4666-8666-666666666666",
  pool: "77777777-7777-4777-8777-777777777777",
  seat: "88888888-8888-4888-8888-888888888888",
  alert: "99999999-9999-4999-8999-999999999999",
  cancelRide: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  cancelOffer: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  legacyRide: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  legacyOffer: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  applicantVehicle: "ffffffff-ffff-4fff-8fff-ffffffffffff",
  session: "12121212-1212-4212-8212-121212121212",
};
export const fixtureClock = "2030-01-01T04:00:00.000Z";
export const pickup = { lat: 31.52, lng: 74.35 },
  dropoff = { lat: 31.54, lng: 74.38 };
export const token = (actor: string) => "fixture." + actor + ".only";
const actors = ["rider", "driver", "stranger", "applicant"] as const;
const profiles = actors.map((a) => ({
  id: ids[a],
  full_name: "Fixture " + a,
  phone: "+923000000000",
  city: "Lahore",
  location_sharing: a === "driver",
  suspended: false,
}));
const fakeDriver = {
  user_id: ids.driver,
  status: "approved",
  online: true,
  current_mode: "driver",
  licence_expiry: "2035-12-31",
  full_name: "Fixture Driver",
  phone: "+923000000000",
  email: "driver@example.test",
  city: "Lahore",
  home_address: "Fixture address",
  emergency_contact_name: "Fixture contact",
  emergency_contact_phone: "+923000000000",
  licence_category: "Car",
  admin_note: null,
  cnic: "0000000000000",
  licence_no: "TEST-LICENCE",
  date_of_birth: "1990-01-01",
  gender: "female",
  guardian_name: null,
  terms_accepted_at: null,
};
const fakeVehicle = {
  id: ids.vehicle,
  driver_id: ids.driver,
  kind: "car",
  make: "Example",
  model: "Car",
  make_model: "Example Car",
  model_year: 2025,
  color: "Pink",
  reg_no: "TEST-123",
};
function encodePath(points: { lat: number; lng: number }[]) {
  let a = 0,
    b = 0,
    out = "";
  for (const p of points) {
    const x = Math.round(p.lat * 1e5),
      y = Math.round(p.lng * 1e5);
    for (let n of [x - a, y - b]) {
      n = n < 0 ? ~(n << 1) : n << 1;
      while (n >= 32) {
        out += String.fromCharCode((32 | (n & 31)) + 63);
        n >>= 5;
      }
      out += String.fromCharCode(n + 63);
    }
    a = x;
    b = y;
  }
  return out;
}
const polyline = encodePath([pickup, dropoff]);
const response = (data: unknown, status = 200) => Response.json(data, { status });
const fakeError = (status: number) =>
  response({ message: "FIXTURE-PRIVATE-UPSTREAM-ERROR", details: "not client visible" }, status);
const expires = "2030-01-01T04:10:00.000Z";
const seedRide = (over: JsonObject = {}) => ({
  id: ids.legacyRide,
  booking_code: "PW-FIXTURE",
  rider_id: ids.stranger,
  driver_id: null,
  pickup: "Fixture start",
  destination: "Fixture finish",
  pickup_lat: pickup.lat,
  pickup_lng: pickup.lng,
  dest_lat: dropoff.lat,
  dest_lng: dropoff.lng,
  vehicle: "car",
  ride_date: "2030-01-01",
  ride_time: "09:00:00",
  status: "offered",
  fare: 750,
  recommended_fare: 750,
  proposed_fare: null,
  negotiated: false,
  distance_km: 10,
  duration_min: 10,
  route_polyline: polyline,
  driver_name: null,
  driver_phone: null,
  driver_vehicle: null,
  driver_plate: null,
  driver_rating: null,
  rider_name: "Fixture rider",
  rider_phone: "+923000000000",
  created_at: fixtureClock,
  updated_at: fixtureClock,
  trip_pin: "0123",
  emergency_contact: "fixture-private",
  ...over,
});
const seedOffer = (id: string, rideId: string) => ({
  id,
  ride_request_id: rideId,
  driver_id: ids.driver,
  status: "pending",
  offered_at: fixtureClock,
  expires_at: expires,
  pickup_distance_km: 1,
  quote_fare: null,
  counter_fare: null,
  negotiation_state: "awaiting_driver",
});
function matches(row: JsonObject, p: URLSearchParams) {
  for (const [k, v] of p) {
    if (["select", "order", "limit", "offset", "on_conflict"].includes(k)) continue;
    const x = String(row[k]);
    if (v.startsWith("eq.")) {
      if (x !== v.slice(3)) return false;
    } else if (v.startsWith("in.(")) {
      if (!v.slice(4, -1).split(",").includes(x)) return false;
    } else if (v.startsWith("gte.")) {
      if (x < v.slice(4)) return false;
    } else if (v.startsWith("gt.")) {
      if (x <= v.slice(3)) return false;
    } else throw Error("Unsupported fixture filter");
  }
  return true;
}
const project = (r: JsonObject, p: URLSearchParams) =>
  Object.fromEntries(
    (p.get("select") ?? "")
      .split(",")
      .filter(Boolean)
      .map((k) => [k, r[k]]),
  );
function sortRows(rs: JsonObject[], p: URLSearchParams) {
  const order = p.get("order")?.split(",") ?? [];
  return [...rs].sort((a, b) => {
    for (const s of order) {
      const [k, dir] = s.split(".");
      if (!k) continue;
      const n = String(a[k] ?? "").localeCompare(String(b[k] ?? ""));
      if (n) return dir === "desc" ? -n : n;
    }
    return 0;
  });
}

export function createFixture() {
  const table: Record<string, JsonObject[]> = {
    profiles: structuredClone(profiles),
    user_roles: actors.map((a) => ({ user_id: ids[a], role: a === "driver" ? "driver" : "rider" })),
    drivers: [structuredClone(fakeDriver)],
    vehicles: [structuredClone(fakeVehicle)],
    driver_documents: [
      "cnic_front",
      "cnic_back",
      "selfie",
      "licence_front",
      "registration",
      "vehicle_front",
      "vehicle_back",
    ].map((doc_type) => ({
      id: crypto.randomUUID(),
      driver_id: ids.applicant,
      doc_type,
      verified: false,
    })),
    fare_settings: [{ vehicle: "car", base_fare: 300, per_km: 40, per_min: 5, min_fare: 200 }],
    app_settings: [{ id: 1, dispatch_radius_km: 10 }],
    emergency_contacts: [],
    ride_requests: [seedRide()],
    ride_offers: [seedOffer(ids.legacyOffer, ids.legacyRide)],
    driver_locations: [],
    pool_routes: [],
    pool_seat_requests: [],
    ratings: [],
    pool_ratings: [],
    complaints: [],
  };
  const sessions = new Map(actors.map((a) => [token(a), ids[a]]));
  const calls: { kind: string; path: string; method: string }[] = [];
  const sends: { saved: boolean }[] = [];
  const now = () => new Date(fixtureClock);
  const rows = (t: string) => {
    const r = table[t];
    if (!r) throw Error("Unknown fixture table");
    return r;
  };
  const lookup = (t: string, id: unknown) => rows(t).find((x) => x["id"] === id);
  // Model participant visibility. Actual RLS must be tested in an isolated real DB.
  function visible(t: string, r: JsonObject, user: string) {
    if (t === "profiles") return r["id"] === user;
    if (t === "user_roles" || t === "drivers" || t === "emergency_contacts" || t === "complaints")
      return r["user_id"] === user;
    if (t === "vehicles" || t === "driver_documents" || t === "ride_offers")
      return r["driver_id"] === user;
    if (t === "ride_requests") return r["rider_id"] === user || r["driver_id"] === user;
    if (t === "driver_locations")
      return (
        r["driver_id"] === user ||
        rows("ride_requests").some(
          (x) =>
            x["rider_id"] === user &&
            x["driver_id"] === r["driver_id"] &&
            [
              "accepted",
              "driver_assigned",
              "driver_arriving",
              "arrived",
              "ride_started",
              "in_progress",
            ].includes(String(x["status"])),
        )
      );
    if (t === "pool_routes") return r["status"] !== "suspended" || r["driver_id"] === user;
    if (t === "pool_seat_requests")
      return (
        r["rider_id"] === user || lookup("pool_routes", r["pool_route_id"])?.["driver_id"] === user
      );
    if (t === "ratings" || t === "pool_ratings")
      return r["rater_id"] === user || r["driver_id"] === user;
    return t === "fare_settings" || t === "app_settings";
  }
  function ownDriver(user: string) {
    return rows("drivers").find((x) => x["user_id"] === user);
  }
  function updatePool(r: JsonObject) {
    const accepted = rows("pool_seat_requests")
      .filter(
        (s) =>
          s["pool_route_id"] === r["id"] &&
          ["accepted", "completed"].includes(String(s["request_status"])),
      )
      .reduce((n, s) => n + Number(s["seats_requested"]), 0);
    r["available_seats"] = Math.max(0, Number(r["total_seats"]) - accepted);
    if (["open", "almost_full", "full"].includes(String(r["status"])))
      r["status"] =
        r["available_seats"] === 0
          ? "full"
          : r["available_seats"] === 1 && Number(r["total_seats"]) > 1
            ? "almost_full"
            : "open";
  }
  function rpc(name: string, user: string, b: JsonObject): Response {
    const offered = () =>
      rows("ride_offers").filter(
        (o) =>
          o["driver_id"] === user &&
          o["status"] === "pending" &&
          lookup("ride_requests", o["ride_request_id"])?.["status"] === "offered",
      );
    if (name === "nearby_drivers") return response([{ lat: 31.52, lng: 74.35, vehicle: "car" }]);
    if (name === "dispatch_tick") return new Response(null, { status: 204 });
    if (name === "driver_negotiation_offers")
      return response(
        offered().map((o) => ({ ...lookup("ride_requests", o["ride_request_id"]), ...o })),
      );
    if (name === "driver_offer_fare_limits")
      return response(
        offered().map((o) => ({
          offer_id: o["id"],
          recommended_fare: 750,
          minimum_fare: 600,
          maximum_fare: 900,
        })),
      );
    if (name === "rider_driver_quotes") {
      const r = lookup("ride_requests", b["_ride"]);
      if (!r || r["rider_id"] !== user) return fakeError(403);
      return response(
        rows("ride_offers")
          .filter(
            (o) =>
              o["ride_request_id"] === r["id"] &&
              o["status"] === "pending" &&
              o["negotiation_state"] !== "awaiting_driver",
          )
          .map((o) => ({
            ...o,
            driver_name: "Fixture driver",
            driver_rating: 4.5,
            vehicle_name: "Fixture car",
          })),
      );
    }
    if (name === "negotiate_ride_offer" || name === "respond_ride_offer") {
      const o = lookup("ride_offers", b["_offer"]);
      if (!o || o["status"] !== "pending") return fakeError(409);
      const r = lookup("ride_requests", o["ride_request_id"]);
      if (!r || r["status"] !== "offered") return fakeError(409);
      const a = b["_action"],
        fare = b["_fare"];
      if (name === "respond_ride_offer") {
        if (o["driver_id"] !== user || r["negotiated"] !== false || b["_accept"] !== false)
          return fakeError(403);
        o["status"] = "declined";
      } else if (a === "driver_quote") {
        if (o["driver_id"] !== user) return fakeError(403);
        o["quote_fare"] = fare;
        o["negotiation_state"] = "driver_quoted";
      } else if (a === "rider_counter") {
        if (r["rider_id"] !== user) return fakeError(403);
        o["counter_fare"] = fare;
        o["negotiation_state"] = "rider_countered";
      } else if (a === "driver_accept_counter" || a === "rider_accept") {
        if (
          a === "driver_accept_counter"
            ? o["driver_id"] !== user || o["counter_fare"] !== fare
            : r["rider_id"] !== user || o["quote_fare"] !== fare
        )
          return fakeError(409);
        o["status"] = "accepted";
        Object.assign(r, {
          driver_id: ids.driver,
          driver_name: "Fixture driver",
          driver_phone: "+923000000000",
          driver_vehicle: "Fixture car",
          driver_plate: "TEST-123",
          driver_rating: 4.5,
          status: "accepted",
          fare,
        });
      } else if (a === "decline") {
        if (r["rider_id"] !== user && o["driver_id"] !== user) return fakeError(403);
        o["status"] = "declined";
      } else return fakeError(400);
      return response(r["id"]);
    }
    if (name === "start_assigned_ride") {
      const r = lookup("ride_requests", b["_ride"]);
      if (!r || r["driver_id"] !== user || r["status"] !== "arrived" || r["trip_pin"] !== b["_pin"])
        return fakeError(409);
      r["status"] = "in_progress";
      return new Response(null, { status: 204 });
    }
    return fakeError(404);
  }
  const supabaseFetch: typeof fetch = async (input, init) => {
    const u = new URL(String(input));
    if (u.origin !== "https://fixture.invalid") throw Error("External network forbidden");
    const method = init?.method ?? "GET",
      headers = new Headers(init?.headers),
      bearer = headers.get("Authorization")?.slice(7) ?? "",
      user = sessions.get(bearer);
    if (headers.get("apikey") !== "sb_publishable_fixture_only" || init?.redirect !== "error")
      throw Error("Unexpected fixture transport");
    calls.push({ kind: "backend", path: u.pathname, method });
    const b: JsonObject = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const session = (actor: string) => {
      const key = actor as keyof typeof ids;
      if (!actors.includes(actor as (typeof actors)[number])) return fakeError(400);
      const t = token(actor);
      sessions.set(t, ids[key]);
      return response({
        access_token: t,
        refresh_token: "fixture-refresh-" + actor,
        expires_in: 3600,
        user: { id: ids[key], user_metadata: { role: "admin" } },
        provider_token: "fixture-private",
      });
    };
    if (u.pathname === "/auth/v1/token") {
      if (u.searchParams.get("grant_type") === "refresh_token")
        return session(String(b["refresh_token"]).replace(/^fixture-refresh-/, ""));
      if (b["password"] !== "fixture-password-only") return fakeError(400);
      return session(String(b["email"]).split("@")[0]!);
    }
    if (u.pathname === "/auth/v1/verify")
      return b["token"] === "123456" ? session(String(b["email"]).split("@")[0]!) : fakeError(400);
    if (["/auth/v1/signup", "/auth/v1/otp", "/auth/v1/resend"].includes(u.pathname))
      return response({}, 200);
    if (!user) return fakeError(401);
    if (u.pathname === "/auth/v1/user")
      return response({ id: user, user_metadata: { role: "admin" } });
    if (u.pathname === "/auth/v1/logout") {
      sessions.delete(bearer);
      return new Response(null, { status: 204 });
    }
    if (u.pathname.startsWith("/rest/v1/rpc/")) return rpc(u.pathname.split("/").at(-1)!, user, b);
    const t = u.pathname.split("/").at(-1)!;
    if (!u.pathname.startsWith("/rest/v1/") || !table[t]) return fakeError(404);
    const p = u.searchParams,
      rs = rows(t);
    const selected = () =>
      sortRows(
        rs.filter((r) => visible(t, r, user) && matches(r, p)),
        p,
      );
    if (method === "GET") {
      const offset = Number(p.get("offset") ?? 0),
        limit = Number(p.get("limit") ?? 1000);
      return response(
        selected()
          .slice(offset, offset + limit)
          .map((r) => project(r, p)),
      );
    }
    if (method === "PATCH") {
      const found = selected();
      if (!found.length) return response([]);
      for (const r of found) {
        if (t === "pool_routes") {
          if (r["driver_id"] !== user) return fakeError(403);
          Object.assign(r, b);
          updatePool(r);
          if (b["status"] === "completed")
            for (const s of rows("pool_seat_requests"))
              if (s["pool_route_id"] === r["id"]) {
                if (s["request_status"] === "accepted") s["request_status"] = "completed";
                else if (s["request_status"] === "pending") s["request_status"] = "declined";
              }
        } else if (t === "pool_seat_requests") {
          Object.assign(r, b);
          const rt = lookup("pool_routes", r["pool_route_id"]);
          if (rt) updatePool(rt);
        } else if (t === "ride_requests" || t === "profiles" || t === "drivers" || t === "vehicles")
          Object.assign(r, b);
        else return fakeError(403);
      }
      return response(found.map((r) => project(r, p)));
    }
    if (method !== "POST") return fakeError(400);
    let r: JsonObject;
    if (t === "ride_requests") {
      if (b["rider_id"] !== user) return fakeError(403);
      if (lookup(t, b["id"])) return fakeError(409);
      r = seedRide({ ...b, status: "offered", recommended_fare: 750, driver_id: null });
      rows("ride_offers").push(
        seedOffer(
          b["id"] === ids.ride
            ? ids.offer
            : b["id"] === ids.cancelRide
              ? ids.cancelOffer
              : crypto.randomUUID(),
          String(b["id"]),
        ),
      );
    } else if (t === "drivers") {
      if (b["user_id"] !== user || ownDriver(user)) return fakeError(403);
      r = { ...fakeDriver, ...b, admin_note: null, terms_accepted_at: null };
    } else if (t === "vehicles") {
      if (b["driver_id"] !== user || lookup(t, b["id"])) return fakeError(403);
      r = { ...b };
    } else if (t === "driver_locations") {
      if (b["driver_id"] !== user) return fakeError(403);
      const existing = rs.find((x) => x["driver_id"] === user);
      if (existing) {
        Object.assign(existing, b);
        return response([project(existing, p)], 201);
      }
      r = { ...b };
    } else if (t === "pool_routes") {
      if (b["driver_id"] !== user || ownDriver(user)?.["status"] !== "approved")
        return fakeError(403);
      if (lookup(t, b["id"])) return fakeError(409);
      r = {
        ...b,
        driver_first_name: "Fixture",
        driver_rating: 4.5,
        status: "open",
        available_seats: b["total_seats"],
        created_at: fixtureClock,
        updated_at: fixtureClock,
        departure_time: String(b["departure_time"]) + ":00",
      };
    } else if (t === "pool_seat_requests") {
      const rt = lookup("pool_routes", b["pool_route_id"]);
      if (b["rider_id"] !== user || !rt || rt["driver_id"] === user) return fakeError(403);
      if (lookup(t, b["id"])) return fakeError(409);
      r = {
        ...b,
        request_status: "pending",
        fare: Number(rt["price_per_seat"]) * Number(b["seats_requested"]),
        trip_pin: "1234",
        created_at: fixtureClock,
        updated_at: fixtureClock,
      };
    } else if (t === "ratings" || t === "pool_ratings") {
      const trip =
        t === "ratings"
          ? lookup("ride_requests", b["ride_id"])
          : lookup("pool_seat_requests", b["pool_seat_id"]);
      if (
        !trip ||
        trip["rider_id"] !== user ||
        (t === "ratings" ? trip["status"] : trip["request_status"]) !== "completed"
      )
        return fakeError(403);
      r = {
        ...b,
        id: crypto.randomUUID(),
        rater_id: user,
        driver_id:
          t === "ratings"
            ? trip["driver_id"]
            : lookup("pool_routes", trip["pool_route_id"])?.["driver_id"],
        created_at: fixtureClock,
      };
    } else if (t === "complaints") {
      if (b["user_id"] !== user || b["kind"] !== "emergency") return fakeError(403);
      if (lookup(t, b["id"])) return fakeError(409);
      r = { ...b, resolved: false, created_at: fixtureClock };
    } else return fakeError(403);
    rs.push(r);
    return response([project(r, p)], 201);
  };
  const mapFetch: typeof fetch = async (input, init) => {
    const u = new URL(String(input));
    if (
      u.origin !== "https://connector-gateway.lovable.dev" ||
      !u.pathname.startsWith("/google_maps/") ||
      new Headers(init?.headers).get("X-Connection-Api-Key") !== "fixture-maps-key" ||
      init?.redirect !== "error"
    )
      throw Error("External network forbidden");
    calls.push({ kind: "maps", path: u.pathname, method: init?.method ?? "GET" });
    if (u.pathname.endsWith(":autocomplete"))
      return response({
        suggestions: [
          { placePrediction: { placeId: "fixture-place", text: { text: "Fixture pickup" } } },
          { placePrediction: { placeId: "fixture-dropoff", text: { text: "Fixture drop-off" } } },
        ],
      });
    if (u.pathname.includes("/places/v1/places/")) {
      const id = u.pathname.split("/").at(-1);
      if (id !== "fixture-place" && id !== "fixture-dropoff") return fakeError(404);
      const p = id === "fixture-place" ? pickup : dropoff;
      return response({
        id,
        displayName: { text: id === "fixture-place" ? "Fixture pickup" : "Fixture drop-off" },
        formattedAddress: "Fixture Lahore",
        location: { latitude: p.lat, longitude: p.lng },
      });
    }
    if (u.pathname.endsWith("/geocode/json")) {
      const destination = u.searchParams.get("latlng") === `${dropoff.lat},${dropoff.lng}`;
      return response({
        status: "OK",
        results: [
          {
            formatted_address: destination ? "Fixture drop-off, Lahore" : "Fixture pickup, Lahore",
            place_id: destination ? "fixture-dropoff" : "fixture-place",
          },
        ],
      });
    }
    if (u.pathname.endsWith(":computeRoutes"))
      return response({
        routes: [
          { distanceMeters: 10000, duration: "600s", polyline: { encodedPolyline: polyline } },
        ],
      });
    return fakeError(404);
  };
  const sosFetch: typeof fetch = async (input, init) => {
    if (
      String(input) !== "https://connector-gateway.lovable.dev/twilio/Messages.json" ||
      init?.redirect !== "error" ||
      new Headers(init?.headers).get("X-Connection-Api-Key") !== "fixture-twilio-key"
    )
      throw Error("External network forbidden");
    calls.push({ kind: "sos", path: "/twilio/Messages.json", method: init?.method ?? "POST" });
    const message = new URLSearchParams(String(init?.body ?? "")).get("Body") ?? "";
    const alertID = message.match(/\nAlert ID: ([0-9a-f-]{36})$/i)?.[1];
    sends.push({ saved: !!alertID && rows("complaints").some((r) => r["id"] === alertID) });
    return response({ sid: "fixture" });
  };
  const handler = createApiV1Handler({
    backend: createSupabaseBackend(
      () => ({ url: "https://fixture.invalid", key: "sb_publishable_fixture_only" }),
      supabaseFetch,
    ),
    maps: createMaps(() => ({ lovableKey: "fixture-only", mapsKey: "fixture-maps-key" }), mapFetch),
    sos: createSosTransport(
      () => ({
        lovableKey: "fixture-only",
        twilioKey: "fixture-twilio-key",
        to: "+15555550101",
        from: "+15555550102",
      }),
      sosFetch,
    ),
    now,
  });
  return { handler, table, calls, sends };
}

/** Loopback-only HTTP bridge: no production server entry, no redirects, no env vars. */
export async function startFixture(port = 0) {
  const fixture = createFixture();
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const address = server.address();
      if (
        !address ||
        typeof address === "string" ||
        req.headers.host !== "127.0.0.1:" + address.port ||
        !req.url?.startsWith("/") ||
        req.url.startsWith("//")
      ) {
        res.writeHead(400, { "Content-Type": "text/plain" }).end("Fixture host required");
        return;
      }
      const method = req.method ?? "GET",
        headers = new Headers();
      for (const [k, v] of Object.entries(req.headers))
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
      const init: RequestInit & { duplex?: "half" } = { method, headers };
      if (method !== "GET" && method !== "HEAD") {
        init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
        init.duplex = "half";
      }
      const result = await fixture.handler(
        new Request("http://127.0.0.1:" + address.port + req.url, init),
      );
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("Fixture bridge error");
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Fixture binding failed");
  return {
    ...fixture,
    baseUrl: "http://127.0.0.1:" + address.port + "/api/v1",
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    },
  };
}
