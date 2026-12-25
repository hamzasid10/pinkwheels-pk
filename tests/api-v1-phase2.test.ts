import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createApiV1Handler } from "../src/lib/api-v1/handler.server.ts";
import { createSupabaseBackend, type JsonObject } from "../src/lib/api-v1/backend.server.ts";
import { createMaps } from "../src/lib/api-v1/maps.server.ts";
import { phase2Paths, matchPhase2 } from "../src/lib/api-v1/phase2.server.ts";
import { RateLimiter } from "../src/lib/api-v1/rate-limit.ts";

const rider = "11111111-1111-4111-8111-111111111111",
  driver = "22222222-2222-4222-8222-222222222222",
  stranger = "33333333-3333-4333-8333-333333333333";
const rideId = "44444444-4444-4444-8444-444444444444",
  offerId = "55555555-5555-4555-8555-555555555555",
  vehicleId = "66666666-6666-4666-8666-666666666666";
const token = "fake.payload.signature",
  headers = { Authorization: "Bearer " + token };
const time = new Date("2026-12-25T04:00:00Z");
const pickup = { lat: 31.52, lng: 74.35 },
  dropoff = { lat: 31.54, lng: 74.38 };
const estimateInput = { pickup, dropoff, vehicle: "car" };
const booking = { ...estimateInput, rideId, expectedRecommendedFare: 750, proposedFare: 700 };
const goodFare = { vehicle: "car", base_fare: 300, per_km: 40, per_min: 5, min_fare: 200 };
const profile = (id: string) => ({
  id,
  full_name: "Test Account",
  phone: "+923001234567",
  city: "Lahore",
  location_sharing: true,
  suspended: false,
});
const approvedDriver = {
  user_id: driver,
  status: "approved",
  online: true,
  current_mode: "driver",
  licence_expiry: "2030-12-31",
  full_name: "Example Driver",
  phone: "+923001234568",
  email: "driver@example.test",
  city: "Lahore",
  home_address: "Example Address",
  emergency_contact_name: "Contact",
  emergency_contact_phone: "+923001234569",
  licence_category: "Car",
  admin_note: null,
  cnic: "1234512345671",
  licence_no: "ABC123",
  date_of_birth: "1990-01-01",
  gender: "female",
  guardian_name: null,
  terms_accepted_at: null,
};
const registeredVehicle = {
  id: vehicleId,
  driver_id: driver,
  kind: "car",
  make: "Example",
  model: "Model",
  make_model: "Example Model",
  model_year: 2020,
  color: "Pink",
  reg_no: "ABC-123",
};
const ride = (over: JsonObject = {}) => ({
  id: rideId,
  booking_code: "PW-TEST",
  rider_id: rider,
  driver_id: driver,
  pickup: "A",
  destination: "B",
  pickup_lat: pickup.lat,
  pickup_lng: pickup.lng,
  dest_lat: dropoff.lat,
  dest_lng: dropoff.lng,
  vehicle: "car",
  ride_date: "2026-12-25",
  ride_time: "09:00:00",
  status: "accepted",
  fare: 700,
  recommended_fare: 750,
  proposed_fare: 700,
  negotiated: true,
  distance_km: 10,
  duration_min: 10,
  route_polyline: "encoded",
  driver_name: "Driver",
  driver_phone: "+923001234568",
  driver_vehicle: "Example Model",
  driver_plate: "ABC-123",
  driver_rating: null,
  rider_name: "Rider",
  rider_phone: "+923001234567",
  created_at: time.toISOString(),
  updated_at: time.toISOString(),
  trip_pin: "0123",
  emergency_contact: "PRIVATE",
  ...over,
});
const offer = {
  id: offerId,
  ride_request_id: rideId,
  expires_at: "2026-12-25T04:01:00Z",
  pickup: "A",
  destination: "B",
  pickup_distance_km: 1,
  distance_km: 10,
  duration_min: 10,
  fare: 700,
  vehicle: "car",
  negotiated: true,
  quote_fare: 750,
  counter_fare: 700,
  negotiation_state: "rider_countered",
};
const quote = {
  id: offerId,
  driver_id: driver,
  driver_name: "Driver",
  driver_rating: null,
  vehicle_name: "Example Model",
  pickup_distance_km: 1,
  quote_fare: 750,
  counter_fare: null,
  negotiation_state: "driver_quoted",
  expires_at: offer.expires_at,
};
const limit = { offer_id: offerId, recommended_fare: 750, minimum_fare: 600, maximum_fare: 900 };
type Call = {
  path: string;
  params: URLSearchParams;
  method: string;
  body: JsonObject | null;
  headers: Headers;
};
type Behavior = (call: Call) => Response | undefined;
function setup(
  actor = rider,
  opts: {
    tables?: Record<string, JsonObject[]>;
    behavior?: Behavior;
    mapsBehavior?: Behavior;
    consent?: boolean;
    suspended?: boolean;
    now?: Date;
  } = {},
) {
  const calls: Call[] = [],
    mapCalls: Call[] = [];
  const tables: Record<string, JsonObject[]> = {
    profiles: [
      {
        ...profile(actor),
        location_sharing: opts.consent ?? true,
        suspended: opts.suspended ?? false,
      },
    ],
    user_roles: [{ user_id: actor, role: "rider" }], // existing rider accounts can become approved drivers
    drivers: actor === driver ? [{ ...approvedDriver }] : [],
    vehicles: [{ ...registeredVehicle }],
    driver_documents: [],
    fare_settings: [{ ...goodFare }],
    app_settings: [],
    ride_requests: [],
    driver_locations: [],
    emergency_contacts: [],
    pool_routes: [],
    ...opts.tables,
  };
  const seen = (input: URL | RequestInfo, init?: RequestInit): Call => {
    const u = new URL(String(input));
    return {
      path: u.pathname,
      params: u.searchParams,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
      headers: new Headers(init?.headers),
    };
  };
  const reply = (data: unknown, status = 200) => Response.json(data, { status });
  function matches(row: JsonObject, params: URLSearchParams) {
    for (const [k, v] of params) {
      if (v.startsWith("eq.") && String(row[k]) !== v.slice(3)) return false;
      if (v.startsWith("in.(") && !v.slice(4, -1).split(",").includes(String(row[k]))) return false;
    }
    return true;
  }
  function project(row: JsonObject, q: URLSearchParams) {
    const fields = q.get("select")?.split(",") ?? Object.keys(row);
    return Object.fromEntries(fields.map((k) => [k, row[k]]));
  }
  const fakeFetch: typeof fetch = async (input, init) => {
    const call = seen(input, init);
    calls.push(call);
    assert.equal(new URL(String(input)).origin, "https://db.test");
    assert.equal(call.headers.get("apikey"), "sb_publishable_fake");
    assert.equal(call.headers.get("Authorization"), "Bearer " + token);
    assert.equal(init?.redirect, "error");
    const custom = opts.behavior?.(call);
    if (custom) return custom;
    if (call.path === "/auth/v1/user")
      return reply({ id: actor, user_metadata: { role: "admin" } });
    if (call.path.includes("/rpc/")) {
      const name = call.path.split("/").at(-1);
      if (name === "nearby_drivers")
        return reply([{ lat: 31.52, lng: 74.35, vehicle: "car", driver_id: driver }]);
      if (name === "driver_negotiation_offers") return reply([offer]);
      if (name === "driver_offer_fare_limits") return reply([limit]);
      if (name === "rider_driver_quotes") return reply([quote]);
      if (name === "negotiate_ride_offer" || name === "respond_ride_offer") return reply(rideId);
      if (name === "dispatch_tick") return reply(null);
      if (name === "start_assigned_ride") {
        const r = tables["ride_requests"]?.find(
          (x) => x["id"] === call.body?.["_ride"] && x["driver_id"] === actor,
        );
        if (!r || r["trip_pin"] !== call.body?.["_pin"])
          return reply({ msg: "secret rejection" }, 400);
        r["status"] = "in_progress";
        return reply(null);
      }
      throw Error("Unexpected RPC " + name);
    }
    const table = call.path.split("/").at(-1) ?? "";
    assert.ok(tables[table] !== undefined, table);
    const data = tables[table]!;
    if (call.method === "GET") {
      const found = data
        .filter((r) => matches(r, call.params))
        .slice(0, Number(call.params.get("limit") ?? 1000));
      return reply(found.map((r) => project(r, call.params)));
    }
    if (call.method === "PATCH") {
      assert.ok(call.headers.get("prefer")?.includes("return=representation"));
      const found = data.filter((r) => matches(r, call.params));
      for (const r of found) Object.assign(r, call.body);
      return reply(found.map((r) => project(r, call.params)));
    }
    if (call.method === "POST") {
      assert.ok(call.headers.get("prefer")?.includes("return=representation"));
      let r: JsonObject = { ...call.body };
      if (table === "ride_requests") {
        // Simulate only the known response shape of the existing insert + dispatch triggers;
        // these tests do not execute PostgreSQL or prove its concurrency behavior.
        if (data.some((x) => x["id"] === r["id"])) return reply({ message: "duplicate" }, 409);
        r = ride({
          ...r,
          status: "searching",
          driver_id: null,
          driver_name: null,
          driver_phone: null,
          driver_vehicle: null,
          driver_plate: null,
          driver_rating: null,
          recommended_fare: r["fare"],
          trip_pin: "0123",
        });
      } else if (table === "drivers") r = { ...approvedDriver, ...r };
      else if (table === "driver_locations") {
        const current = data.find((x) => x["driver_id"] === r["driver_id"]);
        if (current) {
          Object.assign(current, r);
          return reply([project(current, call.params)]);
        }
      }
      data.push(r);
      return reply([project(r, call.params)], 201);
    }
    throw Error("Unexpected method " + call.method);
  };
  const fakeMaps: typeof fetch = async (input, init) => {
    const c = seen(input, init);
    mapCalls.push(c);
    assert.equal(new URL(String(input)).origin, "https://connector-gateway.lovable.dev");
    assert.equal(c.headers.get("Authorization"), "Bearer fake-lovable");
    assert.equal(c.headers.get("X-Connection-Api-Key"), "fake-map-key");
    assert.equal(init?.redirect, "error");
    const custom = opts.mapsBehavior?.(c);
    if (custom) return custom;
    if (c.path.endsWith(":computeRoutes"))
      return reply({
        routes: [
          { distanceMeters: 10000, duration: "600s", polyline: { encodedPolyline: "encoded" } },
        ],
      });
    if (c.path.endsWith("/geocode/json"))
      return reply({
        status: "OK",
        results: [{ formatted_address: "Trusted Address", place_id: "place12345" }],
      });
    if (c.path.endsWith(":autocomplete"))
      return reply({
        suggestions: [
          {
            placePrediction: {
              placeId: "place12345",
              text: { text: "Lahore" },
              structuredFormat: {
                mainText: { text: "Lahore" },
                secondaryText: { text: "Pakistan" },
              },
            },
          },
        ],
      });
    if (c.path.includes("/places/"))
      return reply({
        id: "place12345",
        displayName: { text: "Example" },
        formattedAddress: "Lahore",
        location: { latitude: pickup.lat, longitude: pickup.lng },
      });
    throw Error("Unexpected map route");
  };
  const handle = createApiV1Handler({
    backend: createSupabaseBackend(
      () => ({ url: "https://db.test", key: "sb_publishable_fake" }),
      fakeFetch,
    ),
    maps: createMaps(() => ({ lovableKey: "fake-lovable", mapsKey: "fake-map-key" }), fakeMaps),
    limiter: new RateLimiter(() => time.getTime()),
    now: () => opts.now ?? time,
  });
  async function req(path: string, method = "GET", body?: unknown, auth = true) {
    const r = await handle(
      new Request("https://pinkwheel.test/api/v1" + path, {
        method,
        headers: {
          ...(auth ? headers : {}),
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: r.status, body: await r.json(), headers: r.headers };
  }
  return { req, calls, mapCalls, tables };
}
const post = (s: ReturnType<typeof setup>, p: string, b?: unknown) => s.req(p, "POST", b);

test("all phase 2 paths require a validated bearer before backend or map work", async () => {
  const s = setup();
  for (const [path, methods] of Object.entries(phase2Paths))
    for (const method of methods.split(", ")) {
      const r = await s.req(path.replace("{id}", rideId), method, undefined, false);
      assert.equal(r.status, 401, path + method);
    }
  assert.equal(s.calls.length, 0);
  assert.equal(s.mapCalls.length, 0);
});
test("dynamic matching refuses malformed IDs and method mismatch lists both ride methods", async () => {
  assert.equal(matchPhase2("/rides/not-a-uuid"), null);
  assert.equal(matchPhase2("/rides/" + rideId + "/pin/extra"), null);
  assert.equal(matchPhase2("/rides/" + rideId + "/pin")?.id, rideId);
  const s = setup();
  const r = await s.req("/rides", "DELETE");
  assert.equal(r.status, 405);
  assert.equal(r.headers.get("allow"), "GET, POST");
});
test("map endpoints use existing gateway and scoped field masks, no key in response", async () => {
  const s = setup();
  const a = await post(s, "/maps/autocomplete", {
    input: "Lahore",
    sessionToken: rideId,
    near: pickup,
  });
  assert.equal(a.status, 200);
  assert.equal(a.body.data.suggestions[0].placeId, "place12345");
  assert.deepEqual(s.mapCalls[0]?.body?.["includedRegionCodes"], ["pk"]);
  assert.ok(s.mapCalls[0]?.headers.get("X-Goog-FieldMask")?.includes("placeId"));
  assert.equal(
    (await post(s, "/maps/place-details", { placeId: "place12345", sessionToken: null })).status,
    200,
  );
  assert.equal(
    (await post(s, "/maps/reverse-geocode", pickup)).body.data.address,
    "Trusted Address",
  );
  assert.equal(JSON.stringify(a.body).includes("fake-map-key"), false);
});
test("unsafe map inputs and out-of-area booking points never reach map gateway", async () => {
  const s = setup();
  assert.equal(
    (await post(s, "/maps/place-details", { placeId: "../../secret", sessionToken: null })).status,
    400,
  );
  assert.equal(
    (await post(s, "/maps/route", { ...estimateInput, pickup: { lat: 0, lng: 0 } })).status,
    400,
  );
  assert.equal((await post(s, "/maps/route", { ...estimateInput, dropoff: pickup })).status, 400);
  assert.equal(s.mapCalls.length, 0);
});
test("scooty routes explicitly disclose driving fallback; outages do not silently fallback", async () => {
  const s = setup(rider, {
    mapsBehavior: (c) =>
      c.body?.["travelMode"] === "TWO_WHEELER" ? Response.json({ routes: [] }) : undefined,
  });
  const r = await post(s, "/maps/route", { ...estimateInput, vehicle: "scooty" });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.routingMode, "DRIVE");
  assert.deepEqual(
    s.mapCalls.map((c) => c.body?.["travelMode"]),
    ["TWO_WHEELER", "DRIVE"],
  );
  const down = setup(rider, {
    mapsBehavior: () => Response.json({ msg: "private provider details" }, { status: 503 }),
  });
  const e = await post(down, "/maps/route", { ...estimateInput, vehicle: "scooty" });
  assert.equal(e.status, 503);
  assert.equal(down.mapCalls.length, 1);
  assert.doesNotMatch(JSON.stringify(e.body), /private provider/);
});
test("server computes recommended fare and ±20% range from admin fares and route", async () => {
  const s = setup();
  const r = await post(s, "/fares/estimate", estimateInput);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.recommendedFare, 750);
  assert.equal(r.body.data.minimumFare, 600);
  assert.equal(r.body.data.maximumFare, 900);
  assert.equal(r.body.data.route.distanceKm, 10);
  assert.equal((await s.req("/fares")).body.data.currency, "PKR");
  const empty = setup(rider, { tables: { fare_settings: [] } });
  assert.equal((await post(empty, "/fares/estimate", estimateInput)).status, 409);
});
test("client cannot supply distance, fare, identity, status or PIN", async () => {
  const s = setup();
  for (const field of ["distanceKm", "fare", "riderId", "status", "tripPin", "driverId"]) {
    const r = await post(s, "/rides", { ...booking, [field]: 123 });
    assert.equal(r.status, 400, field);
  }
  assert.equal(s.mapCalls.length, 0);
  assert.equal(s.tables["ride_requests"]?.length, 0);
});
test("booking validates expected and proposed fare then persists trusted route and server identity", async () => {
  const s = setup();
  assert.equal((await post(s, "/rides", { ...booking, expectedRecommendedFare: 700 })).status, 409);
  assert.equal((await post(s, "/rides", { ...booking, proposedFare: 901 })).status, 409);
  const result = await post(s, "/rides", booking);
  assert.equal(result.status, 201);
  assert.equal(result.body.data.status, "searching");
  const insert = s.calls.find((c) => c.path.endsWith("/ride_requests") && c.method === "POST");
  assert.ok(insert);
  assert.equal(insert.body?.["rider_id"], rider);
  assert.equal(insert.body?.["fare"], 750);
  assert.equal(insert.body?.["distance_km"], 10);
  assert.equal(insert.body?.["pickup"], "Trusted Address");
  assert.equal(insert.body?.["ride_time"], "09:00");
  assert.equal(insert.body?.["negotiated"], true);
  assert.equal(Object.hasOwn(insert.body ?? {}, "trip_pin"), false);
  assert.equal(JSON.stringify(result.body).includes("trip_pin"), false);
  assert.equal(result.body.data.driver, null);
});
test("booking retries reuse the same UUID and reject changed input; active ride blocks a new UUID", async () => {
  const s = setup();
  assert.equal((await post(s, "/rides", booking)).status, 201);
  const maps = s.mapCalls.length;
  assert.equal((await post(s, "/rides", booking)).status, 200);
  assert.equal(s.mapCalls.length, maps);
  assert.equal((await post(s, "/rides", { ...booking, proposedFare: 701 })).status, 409);
  assert.equal((await post(s, "/rides", { ...booking, rideId: offerId })).status, 409);
  assert.equal(s.tables["ride_requests"]?.length, 1);
});
test("rider cannot book in driver mode; suspended actors cannot use any map or ride API", async () => {
  const d = setup(driver);
  assert.equal((await post(d, "/rides", booking)).status, 409);
  assert.equal(d.mapCalls.length, 0);
  const s = setup(rider, { suspended: true });
  assert.equal((await post(s, "/fares/estimate", estimateInput)).status, 403);
  assert.equal(s.mapCalls.length, 0);
});
test("nearby drivers disclose only anonymous rounded coordinates and vehicle, never IDs", async () => {
  const s = setup();
  const r = await post(s, "/maps/nearby-drivers", pickup);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.data.drivers, [{ lat: 31.52, lng: 74.35, vehicle: "car" }]);
  assert.equal(s.calls.find((c) => c.path.endsWith("/nearby_drivers"))?.body?.["_radius_km"], 10);
});
test("ride detail and histories are participant-scoped; general responses never expose PIN or emergency contact", async () => {
  for (const id of [rider, driver]) {
    const s = setup(id, { tables: { ride_requests: [ride()] } });
    const r = await s.req("/rides/" + rideId);
    assert.equal(r.status, 200);
    assert.doesNotMatch(JSON.stringify(r.body), /"0123"|PRIVATE|trip_pin/);
    const qs = s.calls.filter((c) => c.path.endsWith("/ride_requests"));
    assert.ok(qs.every((c) => !c.params.get("select")?.includes("trip_pin")));
    if (id === driver) assert.equal((await s.req("/drivers/rides")).body.data.rides.length, 1);
    else assert.equal((await s.req("/rides")).body.data.rides.length, 1);
  }
  const x = setup(stranger, { tables: { ride_requests: [ride()] } });
  assert.equal((await x.req("/rides/" + rideId)).status, 404);
});
test("only assigned active rider can retrieve four-digit PIN; drivers never query the PIN column", async () => {
  const r = setup(rider, { tables: { ride_requests: [ride()] } });
  assert.equal((await r.req("/rides/" + rideId + "/pin")).body.data.pin, "0123");
  const d = setup(driver, { tables: { ride_requests: [ride()] } });
  assert.equal((await d.req("/rides/" + rideId + "/pin")).status, 404);
  assert.ok(d.calls.every((c) => !c.params.get("select")?.includes("trip_pin")));
  const finished = setup(rider, { tables: { ride_requests: [ride({ status: "completed" })] } });
  assert.equal((await finished.req("/rides/" + rideId + "/pin")).status, 409);
});
test("status transitions require assigned driver and PIN-start RPC, never direct start update", async () => {
  const s = setup(driver, { tables: { ride_requests: [ride()] } });
  assert.equal((await post(s, "/rides/" + rideId + "/status", { action: "complete" })).status, 409);
  assert.equal(
    (await post(s, "/rides/" + rideId + "/status", { action: "in_progress" })).status,
    400,
  );
  assert.equal(
    (await post(s, "/rides/" + rideId + "/status", { action: "arriving" })).body.data.status,
    "driver_arriving",
  );
  assert.equal(
    (await post(s, "/rides/" + rideId + "/status", { action: "arrived" })).body.data.status,
    "arrived",
  );
  assert.equal((await post(s, "/rides/" + rideId + "/start", { pin: "9999" })).status, 409);
  assert.equal(
    (await post(s, "/rides/" + rideId + "/start", { pin: "0123" })).body.data.status,
    "in_progress",
  );
  assert.equal(
    (await post(s, "/rides/" + rideId + "/status", { action: "complete" })).body.data.status,
    "completed",
  );
  assert.ok(
    s.calls.filter((c) => c.method === "PATCH").every((c) => c.body?.["status"] !== "in_progress"),
  );
  const r = setup(rider, { tables: { ride_requests: [ride()] } });
  assert.equal((await post(r, "/rides/" + rideId + "/status", { action: "arriving" })).status, 404);
});
test("PIN guessing has a five-attempt actor-and-ride quota", async () => {
  const s = setup(driver, { tables: { ride_requests: [ride({ status: "arrived" })] } });
  for (let i = 0; i < 5; i++)
    assert.equal((await post(s, "/rides/" + rideId + "/start", { pin: "9999" })).status, 409);
  assert.equal((await post(s, "/rides/" + rideId + "/start", { pin: "9999" })).status, 429);
  assert.equal(s.calls.filter((c) => c.path.endsWith("/start_assigned_ride")).length, 5);
});
test("cancellation and dispatch obey rider ownership and state", async () => {
  const r = setup(rider, {
    tables: { ride_requests: [ride({ status: "searching", driver_id: null })] },
  });
  assert.equal((await post(r, "/rides/" + rideId + "/dispatch")).status, 200);
  assert.deepEqual(r.calls.find((c) => c.path.endsWith("/dispatch_tick"))?.body, { _ride: rideId });
  assert.equal((await post(r, "/rides/" + rideId + "/cancel")).body.data.status, "cancelled");
  const d = setup(driver, { tables: { ride_requests: [ride()] } });
  assert.equal((await post(d, "/rides/" + rideId + "/cancel")).status, 404);
});
test("tracking returns fresh location for assigned rider but no stale, completed or foreign location", async () => {
  const loc = {
    driver_id: driver,
    lat: 31.52,
    lng: 74.35,
    heading: null,
    updated_at: time.toISOString(),
  };
  const s = setup(rider, { tables: { ride_requests: [ride()], driver_locations: [loc] } });
  assert.equal((await s.req("/rides/" + rideId + "/tracking")).body.data.location.lat, 31.52);
  const stale = setup(rider, {
    tables: {
      ride_requests: [ride()],
      driver_locations: [{ ...loc, updated_at: "2026-12-25T03:59:00Z" }],
    },
  });
  assert.equal((await stale.req("/rides/" + rideId + "/tracking")).body.data.location, null);
  const done = setup(rider, {
    tables: { ride_requests: [ride({ status: "completed" })], driver_locations: [loc] },
  });
  assert.equal((await done.req("/rides/" + rideId + "/tracking")).body.data.location, null);
  assert.ok(done.calls.every((c) => !c.path.endsWith("/driver_locations")));
  const x = setup(stranger, { tables: { ride_requests: [ride()], driver_locations: [loc] } });
  assert.equal((await x.req("/rides/" + rideId + "/tracking")).status, 404);
  assert.ok(x.calls.every((c) => !c.path.endsWith("/driver_locations")));
});
test("driver location is own-only, server timestamped, and upsert uses caller RLS and eligibility", async () => {
  const d = setup(driver);
  const r = await post(d, "/drivers/location", { ...pickup, heading: null });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.updatedAt, time.toISOString());
  const call = d.calls.find((c) => c.path.endsWith("/driver_locations") && c.method === "POST");
  assert.equal(call?.body?.["driver_id"], driver);
  assert.ok(call?.headers.get("prefer")?.includes("resolution=merge-duplicates"));
  const no = setup(driver, { consent: false });
  assert.equal((await post(no, "/drivers/location", { ...pickup, heading: 0 })).status, 403);
  assert.equal(
    (await post(d, "/drivers/location", { ...pickup, heading: 0, driverId: stranger })).status,
    400,
  );
  const unapproved = setup(driver, {
    tables: { drivers: [{ ...approvedDriver, status: "pending" }] },
  });
  assert.equal(
    (await post(unapproved, "/drivers/location", { ...pickup, heading: 0 })).status,
    403,
  );
});
test("driver availability and mode honor approval, consent, vehicle and active trips", async () => {
  const d = setup(driver);
  assert.equal((await post(d, "/drivers/availability", { online: false })).body.data.online, false);
  assert.equal((await post(d, "/drivers/availability", { online: true })).body.data.online, true);
  const no = setup(driver, { consent: false });
  assert.equal((await post(no, "/drivers/availability", { online: true })).status, 409);
  const active = setup(driver, { tables: { ride_requests: [ride()] } });
  assert.equal((await post(active, "/drivers/mode", { mode: "passenger" })).status, 409);
  const pending = setup(driver, {
    tables: {
      drivers: [{ ...approvedDriver, status: "pending", online: false, current_mode: "passenger" }],
    },
  });
  assert.equal((await post(pending, "/drivers/mode", { mode: "driver" })).status, 403);
});
test("disabling location consent precedes going offline", async () => {
  const s = setup(driver);
  assert.equal((await post(s, "/drivers/location-consent", { enabled: false })).status, 200);
  const changes = s.calls.filter((c) => c.method === "PATCH");
  assert.deepEqual(
    changes.map((c) => c.path),
    ["/rest/v1/profiles", "/rest/v1/drivers"],
  );
  assert.deepEqual(changes[0]?.body, { location_sharing: false });
  assert.deepEqual(changes[1]?.body, { online: false });
});
test("rider quotes and driver offers expose DB-provided negotiated limits and use atomic RPC", async () => {
  const r = setup(rider, {
    tables: { ride_requests: [ride({ status: "offered", driver_id: null })] },
  });
  assert.equal((await r.req("/rides/" + rideId + "/offers")).body.data.offers[0].id, offerId);
  assert.equal(
    (
      await post(r, "/offers/" + offerId + "/negotiate", {
        rideId,
        action: "rider_accept",
        fare: 750,
      })
    ).status,
    200,
  );
  assert.deepEqual(r.calls.find((c) => c.path.endsWith("/negotiate_ride_offer"))?.body, {
    _offer: offerId,
    _action: "rider_accept",
    _fare: 750,
  });
  const d = setup(driver);
  assert.equal((await d.req("/drivers/offers")).body.data.offers[0].limits.minimumFare, 600);
  assert.equal(
    (
      await post(d, "/offers/" + offerId + "/negotiate", {
        rideId,
        action: "driver_accept_counter",
        fare: 700,
      })
    ).status,
    200,
  );
  assert.equal(
    (await post(d, "/offers/" + offerId + "/respond", { rideId, accept: true })).status,
    409,
  );
  assert.ok(d.calls.every((c) => !c.path.endsWith("/ride_offers") || c.method === "GET"));
});
test("unowned offer and unauthorized counter cannot reach negotiation RPC", async () => {
  const s = setup(stranger, {
    tables: { ride_requests: [ride({ status: "offered", driver_id: null })] },
  });
  assert.equal(
    (
      await post(s, "/offers/" + offerId + "/negotiate", {
        rideId,
        action: "rider_counter",
        fare: 700,
      })
    ).status,
    404,
  );
  assert.ok(s.calls.every((c) => !c.path.endsWith("/negotiate_ride_offer")));
  const d = setup(driver, {
    behavior: (c) =>
      c.path.endsWith("/driver_negotiation_offers") ? Response.json([]) : undefined,
  });
  assert.equal(
    (
      await post(d, "/offers/" + offerId + "/negotiate", {
        rideId,
        action: "driver_quote",
        fare: 700,
      })
    ).status,
    404,
  );
});
test("backend conflict errors are sanitized and legacy offers use existing respond RPC", async () => {
  const d = setup(driver, {
    behavior: (c) =>
      c.path.endsWith("/driver_negotiation_offers")
        ? Response.json([{ ...offer, negotiated: false }])
        : undefined,
  });
  assert.equal(
    (await post(d, "/offers/" + offerId + "/respond", { rideId, accept: true })).status,
    200,
  );
  assert.deepEqual(d.calls.find((c) => c.path.endsWith("/respond_ride_offer"))?.body, {
    _offer: offerId,
    _accept: true,
  });
  const r = setup(rider, {
    tables: { ride_requests: [ride({ status: "offered", driver_id: null })] },
    behavior: (c) =>
      c.path.endsWith("/negotiate_ride_offer")
        ? Response.json({ message: "secret raw DB error" }, { status: 400 })
        : undefined,
  });
  const err = await post(r, "/offers/" + offerId + "/negotiate", {
    rideId,
    action: "rider_accept",
    fare: 750,
  });
  assert.equal(err.status, 409);
  assert.doesNotMatch(JSON.stringify(err.body), /secret raw/);
});
const app = {
  fullName: "Example Woman",
  guardianName: null,
  dateOfBirth: "1990-01-01",
  gender: "female",
  phone: "+923001234567",
  email: "test@example.test",
  homeAddress: "Example Address",
  city: "Lahore",
  emergencyContactName: "Example Contact",
  emergencyContactPhone: "+923001234569",
  cnic: "12345-1234567-1",
  licenceNo: "ABC123",
  licenceExpiry: "2030-01-01",
  licenceCategory: "Car",
};
test("driver application cannot self-approve or edit locked identity; document IDs do not leak paths", async () => {
  const s = setup(rider);
  assert.equal((await post(s, "/drivers/register", { ...app, status: "approved" })).status, 400);
  assert.equal((await post(s, "/drivers/register", app)).status, 200);
  const insert = s.calls.find((c) => c.path.endsWith("/drivers") && c.method === "POST");
  assert.equal(insert?.body?.["user_id"], rider);
  assert.equal(insert?.body?.["status"], "incomplete");
  assert.equal(insert?.body?.["online"], false);
  const d = setup(driver);
  assert.equal((await post(d, "/drivers/register", app)).status, 409);
  const overview = await d.req("/drivers/me");
  assert.equal(overview.status, 200);
  assert.doesNotMatch(JSON.stringify(overview.body), /1234512345671|ABC123/);
});
test("driver vehicle draft and review submit require owned editable application and existing documents", async () => {
  const s = setup(rider, { tables: { vehicles: [] } });
  assert.equal((await post(s, "/drivers/register", app)).status, 200);
  const v = await post(s, "/drivers/vehicles", {
    vehicleId,
    kind: "car",
    make: "Toyota",
    model: "Corolla",
    modelYear: 2020,
    color: "White",
    registration: "LEA-1234",
  });
  assert.equal(v.status, 200);
  const agree = { correct: true, terms: true, background: true, guidelines: true };
  assert.equal((await post(s, "/drivers/submit", agree)).status, 409);
  s.tables["driver_documents"] = [
    "cnic_front",
    "cnic_back",
    "selfie",
    "licence_front",
    "registration",
    "vehicle_front",
    "vehicle_back",
  ].map((doc_type, i) => ({
    id: `77777777-7777-4777-8777-77777777777${i}`,
    driver_id: rider,
    doc_type,
    verified: false,
  }));
  assert.equal((await post(s, "/drivers/submit", agree)).body.data.status, "pending");
});
test("OpenAPI paths match all phase 2 methods and require bearer auth", () => {
  const spec = JSON.parse(
    readFileSync(new URL("../docs/api-v1.openapi.json", import.meta.url), "utf8"),
  );
  for (const [path, methods] of Object.entries(phase2Paths))
    for (const method of methods.split(", ")) {
      assert.ok(spec.paths[path]?.[method.toLowerCase()], path + " " + method);
      assert.deepEqual(spec.paths[path][method.toLowerCase()].security, [{ bearerAuth: [] }]);
    }
});
test("stale or out-of-range rider and driver offers are blocked before mutation", async () => {
  const r = setup(rider, {
    tables: { ride_requests: [ride({ status: "offered", driver_id: null })] },
  });
  assert.equal(
    (
      await post(r, "/offers/" + offerId + "/negotiate", {
        rideId,
        action: "rider_accept",
        fare: 749,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await post(r, "/offers/" + offerId + "/negotiate", {
        rideId,
        action: "rider_counter",
        fare: 901,
      })
    ).status,
    409,
  );
  assert.ok(r.calls.every((c) => !c.path.endsWith("/negotiate_ride_offer")));
  const d = setup(driver);
  assert.equal(
    (
      await post(d, "/offers/" + offerId + "/negotiate", {
        rideId,
        action: "driver_accept_counter",
        fare: 701,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await post(d, "/offers/" + offerId + "/negotiate", {
        rideId,
        action: "driver_quote",
        fare: 599,
      })
    ).status,
    409,
  );
  assert.ok(d.calls.every((c) => !c.path.endsWith("/negotiate_ride_offer")));
});
test("PIN retrieval ends when the trip starts", async () => {
  const s = setup(rider, { tables: { ride_requests: [ride({ status: "in_progress" })] } });
  assert.equal((await s.req("/rides/" + rideId + "/pin")).status, 409);
  assert.ok(s.calls.every((c) => !c.params.get("select")?.includes("trip_pin")));
});
test("location limiter blocks high-frequency updates without further writes", async () => {
  const s = setup(driver);
  for (let i = 0; i < 12; i++)
    assert.equal((await post(s, "/drivers/location", { ...pickup, heading: null })).status, 200);
  assert.equal((await post(s, "/drivers/location", { ...pickup, heading: null })).status, 429);
  assert.equal(
    s.calls.filter((c) => c.path.endsWith("/driver_locations") && c.method === "POST").length,
    12,
  );
});
test("backend adapter rejects unrestricted tables, RPCs and unscoped patches", async () => {
  let called = false;
  const backend = createSupabaseBackend(
    () => ({ url: "https://db.test", key: "sb_publishable_fake" }),
    async () => {
      called = true;
      return Response.json([]);
    },
  );
  await assert.rejects(async () =>
    backend.read("auth.users" as never, new URLSearchParams(), token),
  );
  await assert.rejects(async () => backend.rpc("assign_quoted_ride_internal" as never, {}, token));
  await assert.rejects(async () =>
    backend.write(
      "drivers",
      "PATCH",
      new URLSearchParams({ select: "user_id" }),
      { online: true },
      token,
    ),
  );
  assert.equal(called, false);
});
