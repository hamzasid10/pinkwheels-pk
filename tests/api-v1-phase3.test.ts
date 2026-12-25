import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createApiV1Handler } from "../src/lib/api-v1/handler.server.ts";
import { createSupabaseBackend, type JsonObject } from "../src/lib/api-v1/backend.server.ts";
import type { Maps } from "../src/lib/api-v1/maps.server.ts";
import { createSosTransport, type SosTransport } from "../src/lib/api-v1/safety.server.ts";
import { phase3Paths } from "../src/lib/api-v1/phase3.server.ts";
const rider = "11111111-1111-4111-8111-111111111111",
  driver = "22222222-2222-4222-8222-222222222222",
  other = "33333333-3333-4333-8333-333333333333";
const routeId = "44444444-4444-4444-8444-444444444444",
  seatId = "55555555-5555-4555-8555-555555555555",
  vehicleId = "66666666-6666-4666-8666-666666666666",
  rideId = "77777777-7777-4777-8777-777777777777",
  alertId = "88888888-8888-4888-8888-888888888888",
  ratingId = "99999999-9999-4999-8999-999999999999";
const now = new Date("2026-12-25T04:00:00Z"),
  time = now.toISOString();
const pickup = { lat: 31.52, lng: 74.35 },
  dropoff = { lat: 31.54, lng: 74.38 };
function encode(points: { lat: number; lng: number }[]) {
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
const line = encode([pickup, dropoff]);
const driverRow = {
  user_id: driver,
  status: "approved",
  online: true,
  current_mode: "driver",
  licence_expiry: "2030-12-31",
};
const v = {
  id: vehicleId,
  driver_id: driver,
  kind: "car",
  make_model: "Test vehicle",
  reg_no: "ABC123",
};
const route = (over: JsonObject = {}) => ({
  id: routeId,
  driver_id: driver,
  driver_first_name: "Driver",
  driver_rating: 4.5,
  vehicle_id: vehicleId,
  vehicle_kind: "car",
  vehicle_label: "Test vehicle",
  start_location: "Start",
  destination: "End",
  departure_date: "2026-12-25",
  departure_time: "13:00:00",
  flexible_minutes: 10,
  total_seats: 3,
  available_seats: 3,
  price_per_seat: 300,
  max_route_deviation: 2,
  notes: null,
  status: "open",
  start_lat: pickup.lat,
  start_lng: pickup.lng,
  dest_lat: dropoff.lat,
  dest_lng: dropoff.lng,
  start_city: "Lahore",
  distance_km: 5,
  duration_min: 15,
  route_polyline: line,
  created_at: time,
  updated_at: time,
  ...over,
});
const seat = (over: JsonObject = {}) => ({
  id: seatId,
  pool_route_id: routeId,
  rider_id: rider,
  rider_first_name: "Rider",
  pickup_location: "Start",
  dropoff_location: "End",
  seats_requested: 2,
  fare: 600,
  deviation_km: 0,
  request_status: "pending",
  pickup_lat: pickup.lat,
  pickup_lng: pickup.lng,
  dropoff_lat: dropoff.lat,
  dropoff_lng: dropoff.lng,
  trip_pin: "1234",
  emergency_contact: "+923001234567",
  created_at: time,
  updated_at: time,
  ...over,
});
const ride = (over: JsonObject = {}) => ({
  id: rideId,
  driver_id: driver,
  rider_id: rider,
  status: "completed",
  fare: 500,
  booking_code: "PW-Example",
  trip_pin: "9999",
  rider_phone: "private",
  created_at: time,
  updated_at: time,
  ...over,
});
const alert = (over: JsonObject = {}) => ({
  id: alertId,
  user_id: rider,
  ride_id: rideId,
  kind: "emergency",
  message: "private alert",
  resolved: false,
  created_at: time,
  ...over,
});
const rateRow = (over: JsonObject = {}) => ({
  id: ratingId,
  ride_id: rideId,
  pool_seat_id: seatId,
  rater_id: rider,
  driver_id: driver,
  stars: 5,
  comment: "Good",
  created_at: time,
  ...over,
});
type Call = {
  table: string;
  method: string;
  params: URLSearchParams;
  body: JsonObject | null;
};
function setup(
  actor = rider,
  opts: {
    tables?: Record<string, JsonObject[]>;
    behavior?: (c: Call) => Response | undefined;
    transport?: SosTransport;
    suspended?: boolean;
  } = {},
) {
  const calls: Call[] = [],
    mapCalls: string[] = [],
    sendCalls: string[] = [];
  const tables: Record<string, JsonObject[]> = {
    profiles: [
      {
        id: actor,
        full_name: "Example User",
        phone: "+923001234567",
        city: "Lahore",
        location_sharing: true,
        suspended: opts.suspended ?? false,
      },
    ],
    user_roles: [{ user_id: actor, role: "rider" }],
    drivers: actor === driver ? [driverRow] : [],
    vehicles: [v],
    pool_routes: [route()],
    pool_seat_requests: [],
    ride_requests: [],
    ride_offers: [],
    ratings: [],
    pool_ratings: [],
    complaints: [],
    ...opts.tables,
  };
  const response = (x: unknown, status = 200) => Response.json(x, { status });
  const matches = (r: JsonObject, params: URLSearchParams) => {
    for (const [key, val] of params) {
      if (["select", "order", "limit", "offset"].includes(key)) continue;
      const x = String(r[key]);
      if (val.startsWith("eq.") && x !== val.slice(3)) return false;
      if (val.startsWith("in.(") && !val.slice(4, -1).split(",").includes(x)) return false;
      if (val.startsWith("gte.") && x < val.slice(4)) return false;
      if (val.startsWith("gt.") && x <= val.slice(3)) return false;
    }
    return true;
  };
  const project = (r: JsonObject, params: URLSearchParams) =>
    Object.fromEntries((params.get("select") ?? "*").split(",").map((k) => [k, r[k]]));
  const fetcher: typeof fetch = async (input, init) => {
    const u = new URL(String(input));
    assert.equal(u.origin, "https://mock.test");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fake.payload.signature");
    if (u.pathname === "/auth/v1/user")
      return response({ id: actor, user_metadata: { role: "admin" } });
    const table = u.pathname.split("/").at(-1)!,
      method = init?.method ?? "GET",
      body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    const call = { table, method, params: u.searchParams, body };
    calls.push(call);
    const special = opts.behavior?.(call);
    if (special) return special;
    const rows = tables[table] ?? [];
    if (method === "GET") {
      let rs = rows.filter((r) => matches(r, u.searchParams));
      const offset = Number(u.searchParams.get("offset") ?? 0),
        limit = Number(u.searchParams.get("limit") ?? 1000);
      return response(rs.slice(offset, offset + limit).map((r) => project(r, u.searchParams)));
    }
    if (method === "POST") {
      assert.ok(body);
      let n: JsonObject;
      if (table === "pool_routes")
        n = route({
          ...body,
          driver_first_name: "Driver",
          available_seats: body["total_seats"],
        });
      else if (table === "pool_seat_requests")
        n = seat({ ...body, fare: 300 * Number(body["seats_requested"]) });
      else if (table === "complaints") n = alert(body);
      else if (table === "ratings" || table === "pool_ratings") n = rateRow(body);
      else return response({}, 400);
      if (rows.some((r) => r["id"] === n["id"])) return response({ secret: "leaked?" }, 409);
      rows.push(n);
      tables[table] = rows;
      return response([project(n, u.searchParams)], 201);
    }
    if (method === "PATCH") {
      const selected = rows.filter((r) => matches(r, u.searchParams));
      for (const r of selected) Object.assign(r, body);
      return response(selected.map((r) => project(r, u.searchParams)));
    }
    return response({}, 400);
  };
  const backend = createSupabaseBackend(
    () => ({ url: "https://mock.test", key: "sb_publishable_test_only" }),
    fetcher,
  );
  const maps: Maps = {
    autocomplete: async () => [],
    details: async () => ({}),
    reverse: async (p) => {
      mapCalls.push("reverse");
      return { address: p.lat === pickup.lat ? "Start" : "End", placeId: null };
    },
    route: async () => {
      mapCalls.push("route");
      return {
        distanceKm: 5,
        durationMin: 15,
        polyline: line,
        routingMode: "DRIVE",
      };
    },
  };
  const sos: SosTransport = async (msg) => {
    sendCalls.push(msg);
    assert.ok(
      tables["complaints"]?.some((r) => r["id"] === alertId),
      "SOS must be saved before transport",
    );
    return opts.transport ? opts.transport(msg) : "sent";
  };
  const handle = createApiV1Handler({ backend, maps, sos, now: () => now });
  const req = async (path: string, method = "GET", body?: unknown, auth = true) => {
    const res = await handle(
      new Request("https://pink.test/api/v1" + path, {
        method,
        headers: {
          ...(auth ? { Authorization: "Bearer fake.payload.signature" } : {}),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    return { status: res.status, body: await res.json(), headers: res.headers };
  };
  return { req, calls, mapCalls, sendCalls, tables };
}
const poolInput = {
  routeId,
  vehicleId,
  pickup,
  dropoff,
  departureDate: "2026-12-25",
  departureTime: "13:00",
  flexibleMinutes: 10,
  totalSeats: 3,
  pricePerSeat: 300,
  maxRouteDeviationKm: 2,
  notes: null,
};
const seatInput = {
  seatId,
  pickup,
  dropoff,
  seats: 2,
  emergencyPhone: "+923001234567",
  expectedFare: 600,
};
const sendInput = {
  alertId,
  rideId,
  location: pickup,
  note: "Need assistance",
};
const p = "/pool/routes/" + routeId,
  s = "/pool/seats/" + seatId,
  r = "/rides/" + rideId;
test("all Phase 3 routes require authentication and exact method routing", async () => {
  const h = setup();
  for (const [path, methods] of Object.entries(phase3Paths)) {
    const result = await h.req(
      path.replace("{id}", routeId),
      methods.split(", ")[0]!,
      undefined,
      false,
    );
    assert.equal(result.status, 401, path);
  }
  assert.equal(h.calls.length, 0);
});
test("pool browsing and search are deterministic, hide owner ID and private fields", async () => {
  const h = setup();
  const list = await h.req("/pool/routes");
  assert.equal(list.status, 200);
  assert.equal(list.body.data.routes.length, 1);
  assert.equal(list.body.data.routes[0].driverId, undefined);
  const found = await h.req("/pool/search", "POST", {
    pickup,
    dropoff,
    departureDate: "2026-12-25",
    seats: 2,
  });
  assert.equal(found.status, 200);
  assert.equal(found.body.data.matches.length, 1);
  assert.equal(h.mapCalls.length, 0);
});
test("search rejects reverse direction and unavailable capacity", async () => {
  const h = setup();
  for (const [a, b, n] of [
    [dropoff, pickup, 2],
    [pickup, dropoff, 6],
  ] as const) {
    const x = await h.req("/pool/search", "POST", {
      pickup: a,
      dropoff: b,
      departureDate: "2026-12-25",
      seats: n,
    });
    assert.equal(x.body.data.matches.length, 0);
  }
});
test("anonymous/other rider cannot access closed or suspended pool detail", async () => {
  const h = setup(other, {
    tables: { pool_routes: [route({ status: "started" })] },
  });
  assert.equal((await h.req(p)).status, 404);
});
test("approved driver publishes owned vehicle route with server-derived distance and addresses", async () => {
  const h = setup(driver, { tables: { pool_routes: [] } });
  const x = await h.req("/pool/routes", "POST", poolInput);
  assert.equal(x.status, 201);
  const w = h.calls.find((c) => c.method === "POST")!;
  assert.equal(w.body?.["driver_id"], driver);
  assert.equal(w.body?.["distance_km"], 5);
  assert.equal(w.body?.["vehicle_id"], vehicleId);
  assert.equal(h.mapCalls.length, 3);
  assert.equal((await h.req("/pool/routes", "POST", poolInput)).status, 200);
  assert.equal(h.mapCalls.length, 3);
});
test("driver must be approved and own registered vehicle", async () => {
  for (const tables of [
    { drivers: [{ ...driverRow, status: "pending" }], pool_routes: [] },
    { vehicles: [{ ...v, driver_id: other }], pool_routes: [] },
  ]) {
    const h = setup(driver, { tables });
    assert.equal((await h.req("/pool/routes", "POST", poolInput)).status, 403);
    assert.equal(h.mapCalls.length, 0);
  }
});
test("pool creation rejects forged driver, supplied route distance, bad date and invalid seat count", async () => {
  const h = setup(driver, { tables: { pool_routes: [] } });
  for (const x of [
    { ...poolInput, driverId: other },
    { ...poolInput, distanceKm: 1 },
    { ...poolInput, departureDate: "2026-02-30" },
    { ...poolInput, totalSeats: 7 },
  ])
    assert.equal((await h.req("/pool/routes", "POST", x)).status, 400);
  assert.equal(h.mapCalls.length, 0);
});
test("seat booking uses server fare and coordinates; retry does not duplicate or expose PIN", async () => {
  const h = setup();
  const x = await h.req(p + "/seats", "POST", seatInput);
  assert.equal(x.status, 201);
  assert.equal(x.body.data.fare, 600);
  assert.equal(x.body.data.pin, undefined);
  const w = h.calls.find((c) => c.method === "POST")!;
  assert.equal(w.body?.["fare"], undefined);
  assert.equal(w.body?.["rider_id"], rider);
  assert.equal((await h.req(p + "/seats", "POST", seatInput)).status, 200);
  assert.equal(h.calls.filter((c) => c.method === "POST").length, 1);
});
test("seat booking rejects stale price, own route, and reverse direction", async () => {
  const h = setup();
  assert.equal((await h.req(p + "/seats", "POST", { ...seatInput, expectedFare: 1 })).status, 409);
  assert.equal(
    (
      await h.req(p + "/seats", "POST", {
        ...seatInput,
        pickup: dropoff,
        dropoff: pickup,
      })
    ).status,
    409,
  );
  assert.equal((await setup(driver).req(p + "/seats", "POST", seatInput)).status, 403);
  assert.equal(h.mapCalls.length, 0);
});
test("capacity rejection from authoritative trigger is sanitized", async () => {
  const h = setup(rider, {
    behavior: (c) =>
      c.table === "pool_seat_requests" && c.method === "POST"
        ? Response.json({ message: "private SQL" }, { status: 400 })
        : undefined,
  });
  const x = await h.req(p + "/seats", "POST", seatInput);
  assert.equal(x.status, 409);
  assert.ok(!JSON.stringify(x.body).includes("private SQL"));
});
test("private seat list restricted to route owner or own rider records", async () => {
  const tables = { pool_seat_requests: [seat()] };
  const h = setup(driver, { tables });
  const x = await h.req(p + "/requests");
  assert.equal(x.status, 200);
  assert.equal(x.body.data.seats[0].trip_pin, undefined);
  assert.equal(x.body.data.seats[0].emergency_contact, undefined);
  const stranger = setup(other, { tables });
  assert.equal((await stranger.req(p + "/requests")).status, 404);
  assert.equal((await stranger.req("/pool/my-seats")).body.data.seats.length, 0);
});
test("only route owner accepts; rider may cancel their own pending seat", async () => {
  const h = setup(rider, { tables: { pool_seat_requests: [seat()] } });
  assert.equal((await h.req(s + "/respond", "POST", { action: "accept" })).status, 403);
  assert.equal(
    (await h.req(s + "/respond", "POST", { action: "cancel" })).body.data.status,
    "cancelled",
  );
  const d = setup(driver, { tables: { pool_seat_requests: [seat()] } });
  assert.equal(
    (await d.req(s + "/respond", "POST", { action: "accept" })).body.data.status,
    "accepted",
  );
});
test("only the accepted rider can read the Pool PIN", async () => {
  const tables = { pool_seat_requests: [seat({ request_status: "accepted" })] };
  assert.equal((await setup(rider, { tables }).req(s + "/pin")).body.data.pin, "1234");
  assert.equal((await setup(driver, { tables }).req(s + "/pin")).status, 404);
  assert.equal((await setup(other, { tables }).req(s + "/pin")).status, 404);
});
test("pool start requires all accepted PINs, then transitions only the owner's route", async () => {
  const h = setup(driver, {
    tables: { pool_seat_requests: [seat({ request_status: "accepted" })] },
  });
  assert.equal(
    (
      await h.req(p + "/status", "POST", {
        action: "start",
        pins: [{ seatId, pin: "9999" }],
      })
    ).status,
    409,
  );
  assert.equal(h.calls.filter((c) => c.method === "PATCH").length, 0);
  const x = await h.req(p + "/status", "POST", {
    action: "start",
    pins: [{ seatId, pin: "1234" }],
  });
  assert.equal(x.status, 200);
  assert.equal(x.body.data.status, "started");
  assert.equal(
    (await h.req(p + "/status", "POST", { action: "complete", pins: [] })).body.data.status,
    "completed",
  );
});
test("pool start rejects a driver with an assigned non-pool ride", async () => {
  const h = setup(driver, {
    tables: {
      pool_seat_requests: [seat({ request_status: "accepted" })],
      ride_requests: [ride({ status: "accepted" })],
    },
  });
  assert.equal(
    (
      await h.req(p + "/status", "POST", {
        action: "start",
        pins: [{ seatId, pin: "1234" }],
      })
    ).status,
    409,
  );
});
test("confirmed passengers prevent price edits; stranger cannot cancel route", async () => {
  const h = setup(driver, {
    tables: { pool_seat_requests: [seat({ request_status: "accepted" })] },
  });
  assert.equal(
    (
      await h.req(p, "PATCH", {
        departureDate: "2026-12-25",
        departureTime: "14:00",
        pricePerSeat: 200,
        totalSeats: 3,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await setup(other).req(p + "/status", "POST", {
        action: "cancel",
        pins: [],
      })
    ).status,
    404,
  );
});
test("completed rider creates a rating without supplying driver ID and retry is idempotent", async () => {
  const h = setup(rider, { tables: { ride_requests: [ride()] } });
  const x = await h.req(r + "/rating", "POST", { stars: 5, comment: "Good" });
  assert.equal(x.status, 201);
  assert.equal(h.calls.find((c) => c.method === "POST")?.body?.["driver_id"], undefined);
  assert.equal((await h.req(r + "/rating", "POST", { stars: 5, comment: "Good" })).status, 200);
  assert.equal((await h.req(r + "/rating", "POST", { stars: 4, comment: "Good" })).status, 409);
});
test("uncompleted, foreign, and invalid ratings cannot write", async () => {
  const h = setup(rider, {
    tables: { ride_requests: [ride({ status: "accepted" })] },
  });
  assert.equal((await h.req(r + "/rating", "POST", { stars: 5, comment: null })).status, 409);
  assert.equal((await h.req(r + "/rating", "POST", { stars: 9, comment: null })).status, 400);
  assert.equal(
    (
      await setup(other, { tables: { ride_requests: [ride()] } }).req(r + "/rating", "POST", {
        stars: 5,
        comment: null,
      })
    ).status,
    404,
  );
  assert.equal(h.calls.filter((c) => c.method === "POST").length, 0);
});
test("completed pool seats are rateable and private", async () => {
  const h = setup(rider, {
    tables: { pool_seat_requests: [seat({ request_status: "completed" })] },
  });
  const x = await h.req(s + "/rating", "POST", { stars: 5, comment: null });
  assert.equal(x.status, 201);
  assert.equal(x.body.data.kind, "pool");
  assert.equal(x.body.data.raterId, undefined);
});
test("driver reviews combine both rating sources; unrated returns null, no rider IDs", async () => {
  const h = setup(driver, {
    tables: { ratings: [rateRow()], pool_ratings: [rateRow({ stars: 3 })] },
  });
  const x = await h.req("/drivers/reviews");
  assert.equal(x.status, 200);
  assert.equal(x.body.data.ratingCount, 2);
  assert.equal(x.body.data.average, 4);
  assert.equal(x.body.data.reviews[0].raterId, undefined);
  assert.equal((await setup(driver).req("/drivers/reviews")).body.data.average, null);
});
test("driver earnings use completed ride and owned completed seat gross fares; no payout promise", async () => {
  const h = setup(driver, {
    tables: {
      ride_requests: [ride(), ride({ id: other, status: "cancelled", fare: 900 })],
      pool_routes: [route({ status: "completed" })],
      pool_seat_requests: [
        seat({ request_status: "completed" }),
        seat({ id: other, request_status: "cancelled", fare: 2000 }),
      ],
    },
  });
  const x = await h.req("/drivers/earnings");
  assert.equal(x.status, 200);
  assert.deepEqual(x.body.data, {
    currency: "PKR",
    completedRides: 2,
    rideEarnings: 500,
    poolEarnings: 600,
    totalEarnings: 1100,
    basis: "gross_completed_fares",
    isPayoutRecord: false,
  });
  assert.equal((await setup(rider).req("/drivers/earnings")).status, 403);
});
test("SOS save precedes delivery, owner status is private, retry does not resend", async () => {
  const h = setup(rider, { tables: { ride_requests: [ride()] } });
  const x = await h.req("/sos", "POST", sendInput);
  assert.equal(x.status, 201);
  assert.equal(x.body.data.whatsapp, "sent");
  assert.equal(h.sendCalls.length, 1);
  assert.equal((await h.req("/sos", "POST", sendInput)).body.data.whatsapp, "not_retried");
  assert.equal(h.sendCalls.length, 1);
  assert.equal((await h.req("/sos/" + alertId)).body.data.saved, true);
  assert.equal(
    (await setup(other, { tables: { complaints: [alert()] } }).req("/sos/" + alertId)).status,
    404,
  );
});
test("SOS is saved when provider fails; never sends on failed insert", async () => {
  const h = setup(rider, {
    tables: { ride_requests: [ride()] },
    transport: async () => {
      throw Error("private provider error");
    },
  });
  const x = await h.req("/sos", "POST", sendInput);
  assert.equal(x.status, 201);
  assert.equal(x.body.data.whatsapp, "failed");
  assert.ok(!JSON.stringify(x).includes("private provider error"));
  const fail = setup(rider, {
    tables: { ride_requests: [ride()] },
    behavior: (c) =>
      c.table === "complaints" && c.method === "POST"
        ? Response.json({ detail: "secret" }, { status: 403 })
        : undefined,
  });
  assert.equal((await fail.req("/sos", "POST", sendInput)).status, 403);
  assert.equal(fail.sendCalls.length, 0);
});
test("SOS rejects foreign trip or invalid GPS, supports unlinked emergency", async () => {
  const h = setup(other, { tables: { ride_requests: [ride()] } });
  assert.equal((await h.req("/sos", "POST", sendInput)).status, 404);
  assert.equal(
    (
      await h.req("/sos", "POST", {
        ...sendInput,
        location: { lat: 91, lng: 74 },
      })
    ).status,
    400,
  );
  assert.equal(h.sendCalls.length, 0);
  const unlinked = setup();
  assert.equal(
    (
      await unlinked.req("/sos", "POST", {
        ...sendInput,
        rideId: null,
        location: null,
      })
    ).status,
    201,
  );
});
test("SOS gateway requires explicit existing recipient/sender, uses sanitized request and no network when absent", async () => {
  let calls = 0;
  const f: typeof fetch = async (input, init) => {
    calls++;
    assert.equal(String(input), "https://connector-gateway.lovable.dev/twilio/Messages.json");
    assert.equal(init?.redirect, "error");
    return Response.json({ private: "response" });
  };
  assert.equal(
    await createSosTransport(
      () => ({
        lovableKey: "fake",
        twilioKey: "fake",
        to: undefined,
        from: undefined,
      }),
      f,
    )("Example"),
    "not_configured",
  );
  assert.equal(calls, 0);
  assert.equal(
    await createSosTransport(
      () => ({
        lovableKey: "fake",
        twilioKey: "fake",
        to: "+923001234567",
        from: "+15555550123",
      }),
      f,
    )("Example"),
    "sent",
  );
  assert.equal(calls, 1);
});
test("notifications snapshot scoped to authenticated actor and does not expose location, phone, PIN, or alert contents", async () => {
  const h = setup(rider, {
    tables: {
      ride_requests: [ride(), ride({ id: other, rider_id: other })],
      pool_seat_requests: [seat()],
      complaints: [alert()],
    },
  });
  const x = await h.req("/notifications");
  assert.equal(x.status, 200);
  assert.equal(x.body.data.items.length, 3);
  const json = JSON.stringify(x.body.data);
  for (const term of ["private", "trip_pin", "9999", other, "phone", "lat"])
    assert.ok(!json.includes(term), term);
});
test("driver notification feed includes owned route seat and pending offer but no foreign events", async () => {
  const h = setup(driver, {
    tables: {
      pool_seat_requests: [seat()],
      ride_requests: [ride()],
      ride_offers: [
        {
          id: other,
          driver_id: driver,
          status: "pending",
          negotiation_state: "rider_countered",
          offered_at: time,
          expires_at: "2026-12-25T04:01:00Z",
        },
      ],
    },
  });
  const x = await h.req("/notifications");
  assert.equal(x.status, 200);
  assert.deepEqual(
    new Set(x.body.data.items.map((i: { kind: string }) => i.kind)),
    new Set(["ride_driver", "pool_route_driver", "pool_seat_driver", "ride_offer"]),
  );
});
test("push feature explicitly unavailable; registration cannot silently persist token", async () => {
  const h = setup();
  const x = await h.req("/notifications/capabilities");
  assert.equal(x.body.data.remotePush, false);
  const y = await h.req("/notifications/devices", "POST", {
    token: "fake-device-token",
  });
  assert.equal(y.status, 503);
  assert.equal(y.body.error.code, "PUSH_NOT_CONFIGURED");
  assert.equal((await h.req("/notifications/devices/" + other, "DELETE")).status, 503);
  assert.ok(h.calls.every((c) => c.method === "GET"));
});
test("Phase 3 OpenAPI matches route methods and bearer auth", () => {
  const spec = JSON.parse(
    readFileSync(new URL("../docs/api-v1.openapi.json", import.meta.url), "utf8"),
  );
  for (const [path, methods] of Object.entries(phase3Paths))
    for (const method of methods.split(", ")) {
      const op = spec.paths[path]?.[method.toLowerCase()];
      assert.ok(op, path + " " + method);
      assert.deepEqual(op.security, [{ bearerAuth: [] }]);
    }
});
test("mobile backend rejects PATCH on append-only ratings and emergencies before network", async () => {
  const backend = createSupabaseBackend(
    () => ({ url: "https://mock.test", key: "sb_publishable_test_only" }),
    async () => {
      assert.fail("unexpected network call");
    },
  );
  for (const table of ["ratings", "pool_ratings", "complaints"] as const)
    await assert.rejects(async () =>
      backend.write(
        table,
        "PATCH",
        new URLSearchParams({ id: "eq." + ratingId }),
        { resolved: true },
        "fake.payload.signature",
      ),
    );
});
test("notification snapshots never trust an upstream mismatched participant row", async () => {
  const h = setup(rider, {
    behavior: (c) =>
      c.table === "ride_requests" && c.method === "GET"
        ? Response.json([ride({ rider_id: other })])
        : undefined,
  });
  const x = await h.req("/notifications");
  assert.equal(x.status, 502);
  assert.ok(!JSON.stringify(x.body).includes(other));
});
test("Pool PIN attempts are rate limited across repeated incorrect guesses", async () => {
  const h = setup(driver, {
    tables: { pool_seat_requests: [seat({ request_status: "accepted" })] },
  });
  for (let i = 0; i < 5; i++)
    assert.equal(
      (await h.req(p + "/status", "POST", { action: "start", pins: [{ seatId, pin: "0000" }] }))
        .status,
      409,
    );
  assert.equal(
    (await h.req(p + "/status", "POST", { action: "start", pins: [{ seatId, pin: "0000" }] }))
      .status,
    429,
  );
  assert.equal(h.calls.filter((c) => c.method === "PATCH").length, 0);
});
