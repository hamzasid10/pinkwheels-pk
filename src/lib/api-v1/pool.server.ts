import type { JsonObject } from "./backend.server.ts";
import { forbidden, invalidInput, upstreamInvalid } from "./errors.ts";
import type { Maps } from "./maps.server.ts";
import { ownDriver } from "./drivers.server.ts";
import {
  ASSIGNED,
  change,
  conflict,
  dbId,
  dbNumber,
  dbString,
  missing,
  nullableNumber,
  nullableString,
  numberValue,
  one,
  own,
  pair,
  phoneValue,
  pkDate,
  read,
  requireRow,
  textValue,
  uuid,
  vehicle,
  type Context,
} from "./ride-types.ts";
import { exactKeys, isObject } from "./validation.ts";
import { nearestCity, type LatLng } from "../maps/cities.ts";

const open = ["open", "almost_full", "full"];
const accepting = ["open", "almost_full"];
export const routeFields =
  "id,driver_id,driver_first_name,driver_rating,vehicle_id,vehicle_kind,vehicle_label,start_location,destination,departure_date,departure_time,flexible_minutes,total_seats,available_seats,price_per_seat,max_route_deviation,notes,status,start_lat,start_lng,dest_lat,dest_lng,start_city,distance_km,duration_min,route_polyline,created_at,updated_at";
export const seatFields =
  "id,pool_route_id,rider_id,rider_first_name,pickup_location,dropoff_location,seats_requested,fare,deviation_km,request_status,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,created_at,updated_at";
const routeStatus = (r: JsonObject) => dbString(r["status"]);
const seatStatus = (s: JsonObject) => dbString(s["request_status"]);
const cityTime = (r: JsonObject) =>
  dbString(r["departure_date"]) + "T" + dbString(r["departure_time"]).slice(0, 5);
const clock = (c: Context) => {
  const d = pkDate(c.now());
  return d.ride_date + "T" + d.ride_time;
};
const upcoming = (c: Context, r: JsonObject) => cityTime(r) >= clock(c);
function departure(c: Context, date: unknown, time: unknown) {
  const d = textValue(date, 10, 10),
    t = textValue(time, 5, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw invalidInput();
  const epoch = Date.parse(d + "T" + t + ":00+05:00");
  if (
    !Number.isFinite(epoch) ||
    new Date(Date.parse(d + "T00:00:00Z")).toISOString().slice(0, 10) !== d ||
    d + "T" + t < clock(c)
  )
    throw invalidInput();
  return { departure_date: d, departure_time: t };
}
function choice(v: unknown, allowed: number[]) {
  const n = numberValue(v, 0, 60, true);
  if (!allowed.includes(n)) throw invalidInput();
  return n;
}
function coords(lat: unknown, lng: unknown) {
  return lat === null || lng === null
    ? null
    : { lat: dbNumber(lat, -90, 90), lng: dbNumber(lng, -180, 180) };
}
export function routeDto(r: JsonObject) {
  return {
    id: dbId(r["id"]),
    driverFirstName: dbString(r["driver_first_name"]),
    driverRating: nullableNumber(r["driver_rating"]),
    vehicle: dbString(r["vehicle_kind"]),
    vehicleLabel: dbString(r["vehicle_label"]),
    startAddress: dbString(r["start_location"]),
    destinationAddress: dbString(r["destination"]),
    start: coords(r["start_lat"], r["start_lng"]),
    destination: coords(r["dest_lat"], r["dest_lng"]),
    startCity: nullableString(r["start_city"]),
    departureDate: dbString(r["departure_date"]),
    departureTime: dbString(r["departure_time"]),
    flexibleMinutes: dbNumber(r["flexible_minutes"], 0, 30),
    totalSeats: dbNumber(r["total_seats"], 1, 6),
    availableSeats: dbNumber(r["available_seats"], 0, 6),
    pricePerSeat: dbNumber(r["price_per_seat"], 1),
    maxRouteDeviationKm: dbNumber(r["max_route_deviation"], 1, 3),
    notes: nullableString(r["notes"]),
    status: routeStatus(r),
    distanceKm: nullableNumber(r["distance_km"]),
    durationMin: nullableNumber(r["duration_min"]),
    polyline: nullableString(r["route_polyline"]),
    updatedAt: dbString(r["updated_at"]),
  };
}
export function seatDto(s: JsonObject) {
  return {
    id: dbId(s["id"]),
    routeId: dbId(s["pool_route_id"]),
    riderFirstName: dbString(s["rider_first_name"]),
    pickupAddress: dbString(s["pickup_location"]),
    dropoffAddress: dbString(s["dropoff_location"]),
    pickup: coords(s["pickup_lat"], s["pickup_lng"]),
    dropoff: coords(s["dropoff_lat"], s["dropoff_lng"]),
    seats: dbNumber(s["seats_requested"], 1, 6),
    fare: dbNumber(s["fare"], 0),
    deviationKm: dbNumber(s["deviation_km"], 0),
    status: seatStatus(s),
    updatedAt: dbString(s["updated_at"]),
  };
}
export async function getPool(c: Context, id: string) {
  return requireRow(
    await read(c, "pool_routes", {
      select: routeFields,
      id: "eq." + id,
      limit: "1",
    }),
    "id",
    id,
  );
}
export async function getSeat(c: Context, id: string) {
  return requireRow(
    await read(c, "pool_seat_requests", {
      select: seatFields,
      id: "eq." + id,
      limit: "1",
    }),
    "id",
    id,
  );
}
async function routeOwner(c: Context, id: string) {
  const r = await getPool(c, id);
  if (r["driver_id"] !== c.actor.userId) throw missing();
  return r;
}
async function driver(c: Context) {
  const d = await ownDriver(c, true);
  if (!d || d["status"] !== "approved") throw forbidden();
  const e = nullableString(d["licence_expiry"]);
  if (e !== null && e < pkDate(c.now()).ride_date)
    throw conflict("Your driving licence has expired.");
  return d;
}
async function routeSeats(c: Context, id: string, status?: string, pin = false) {
  return own(
    await read(c, "pool_seat_requests", {
      select: seatFields + (pin ? ",trip_pin" : ""),
      pool_route_id: "eq." + id,
      order: "created_at.asc,id.asc",
      limit: "101",
      ...(status ? { request_status: status } : {}),
    }),
    "pool_route_id",
    id,
  );
}
// Bounded, validating decoder: malformed/legacy polylines never produce a guessed deviation.
function pathPoints(encoded: unknown): LatLng[] {
  if (typeof encoded !== "string" || !encoded.length || encoded.length > 200000) return [];
  let i = 0,
    lat = 0,
    lng = 0;
  const out: LatLng[] = [];
  const next = () => {
    let n = 0,
      shift = 0;
    while (i < encoded.length && shift <= 30) {
      const b = encoded.charCodeAt(i++) - 63;
      if (b < 0 || b > 63) throw Error();
      n += (b & 31) * 2 ** shift;
      if (b < 32) return n % 2 ? -(Math.floor(n / 2) + 1) : Math.floor(n / 2);
      shift += 5;
    }
    throw Error();
  };
  try {
    while (i < encoded.length) {
      lat += next();
      lng += next();
      if (Math.abs(lat) > 9000000 || Math.abs(lng) > 18000000 || out.length >= 20000) return [];
      out.push({ lat: lat / 1e5, lng: lng / 1e5 });
    }
  } catch {
    return [];
  }
  return out.length >= 2 ? out : [];
}
function nearestAlong(p: LatLng, path: LatLng[]) {
  let distance = Infinity,
    along = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!;
    const scale = 111.195 * Math.cos((p.lat * Math.PI) / 180);
    const x = (a.lng - p.lng) * scale,
      y = (a.lat - p.lat) * 111.195,
      dx = (b.lng - a.lng) * scale,
      dy = (b.lat - a.lat) * 111.195,
      len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, -(x * dx + y * dy) / len));
    const d = Math.hypot(x + t * dx, y + t * dy);
    if (d < distance) {
      distance = d;
      along = i - 1 + t;
    }
  }
  return { distance, along };
}
export function deviation(r: JsonObject, pickup: LatLng, dropoff: LatLng) {
  const path = pathPoints(r["route_polyline"]);
  if (!path.length) return null;
  const p = nearestAlong(pickup, path),
    d = nearestAlong(dropoff, path);
  if (p.along >= d.along) return null;
  return Math.max(p.distance, d.distance);
}
async function browseRows(c: Context, date?: string) {
  const rs = await read(c, "pool_routes", {
    select: routeFields,
    status: "in.(open,almost_full,full)",
    departure_date: date ? "eq." + date : "gte." + pkDate(c.now()).ride_date,
    order: "departure_date.asc,departure_time.asc,id.asc",
    limit: "101",
  });
  return {
    routes: rs.slice(0, 100).filter((r) => open.includes(routeStatus(r)) && upcoming(c, r)),
    truncated: rs.length > 100,
  };
}
export async function browse(c: Context) {
  const r = await browseRows(c);
  return { routes: r.routes.map(routeDto), truncated: r.truncated };
}
export async function search(c: Context, b: JsonObject) {
  exactKeys(b, ["pickup", "dropoff", "departureDate", "seats"]);
  const p = pair(b),
    date = textValue(b["departureDate"], 10, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    date < pkDate(c.now()).ride_date
  )
    throw invalidInput();
  const n = numberValue(b["seats"], 1, 6, true),
    result = await browseRows(c, date);
  const matches = result.routes
    .flatMap((r) => {
      if (
        r["driver_id"] === c.actor.userId ||
        !accepting.includes(routeStatus(r)) ||
        dbNumber(r["available_seats"], 0, 6) < n
      )
        return [];
      const dev = deviation(r, p.pickup, p.dropoff);
      return dev !== null && dev <= dbNumber(r["max_route_deviation"], 1, 3)
        ? [{ route: routeDto(r), deviationKm: Math.round(dev * 100) / 100 }]
        : [];
    })
    .sort((a, b) => a.deviationKm - b.deviationKm);
  return { matches, truncated: result.truncated };
}
export async function detail(c: Context, id: string) {
  const r = await getPool(c, id);
  const owner = r["driver_id"] === c.actor.userId;
  const mine = owner
    ? []
    : own(
        await read(c, "pool_seat_requests", {
          select: seatFields,
          pool_route_id: "eq." + id,
          rider_id: "eq." + c.actor.userId,
          order: "created_at.desc,id.desc",
          limit: "100",
        }),
        "rider_id",
        c.actor.userId,
      );
  if (mine.some((s) => s["pool_route_id"] !== id)) throw upstreamInvalid();
  if (!owner && !mine.length && (!open.includes(routeStatus(r)) || !upcoming(c, r)))
    throw missing();
  return { route: routeDto(r), isOwner: owner, mySeats: mine.map(seatDto) };
}
export async function myRoutes(c: Context) {
  const rs = own(
    await read(c, "pool_routes", {
      select: routeFields,
      driver_id: "eq." + c.actor.userId,
      order: "departure_date.desc,departure_time.desc,id.desc",
      limit: "101",
    }),
    "driver_id",
    c.actor.userId,
  );
  return { routes: rs.slice(0, 100).map(routeDto), truncated: rs.length > 100 };
}
export async function mySeats(c: Context) {
  const rs = own(
    await read(c, "pool_seat_requests", {
      select: seatFields,
      rider_id: "eq." + c.actor.userId,
      order: "created_at.desc,id.desc",
      limit: "101",
    }),
    "rider_id",
    c.actor.userId,
  );
  return { seats: rs.slice(0, 100).map(seatDto), truncated: rs.length > 100 };
}
export async function requests(c: Context, id: string) {
  await routeOwner(c, id);
  const rs = await routeSeats(c, id);
  return { seats: rs.slice(0, 100).map(seatDto), truncated: rs.length > 100 };
}
export async function createPool(c: Context, maps: Maps, b: JsonObject) {
  exactKeys(b, [
    "routeId",
    "vehicleId",
    "pickup",
    "dropoff",
    "departureDate",
    "departureTime",
    "flexibleMinutes",
    "totalSeats",
    "pricePerSeat",
    "maxRouteDeviationKm",
    "notes",
  ]);
  const id = uuid(b["routeId"]),
    vid = uuid(b["vehicleId"]),
    p = pair(b),
    when = departure(c, b["departureDate"], b["departureTime"]);
  const flex = choice(b["flexibleMinutes"], [0, 10, 15, 30]),
    seats = numberValue(b["totalSeats"], 1, 6, true),
    price = numberValue(b["pricePerSeat"], 50, 20000, true),
    dev = choice(b["maxRouteDeviationKm"], [1, 2, 3]);
  const notes = b["notes"] === null ? null : textValue(b["notes"], 0, 300) || null;
  await driver(c);
  const existing = one(
    await read(c, "pool_routes", {
      select: routeFields,
      id: "eq." + id,
      driver_id: "eq." + c.actor.userId,
      limit: "1",
    }),
  );
  if (existing) {
    if (existing["driver_id"] !== c.actor.userId || existing["id"] !== id) throw upstreamInvalid();
    if (
      existing["vehicle_id"] !== vid ||
      existing["start_lat"] !== p.pickup.lat ||
      existing["start_lng"] !== p.pickup.lng ||
      existing["dest_lat"] !== p.dropoff.lat ||
      existing["dest_lng"] !== p.dropoff.lng ||
      existing["departure_date"] !== when.departure_date ||
      dbString(existing["departure_time"]).slice(0, 5) !== when.departure_time ||
      dbNumber(existing["price_per_seat"]) !== price ||
      dbNumber(existing["total_seats"]) !== seats ||
      dbNumber(existing["flexible_minutes"]) !== flex ||
      dbNumber(existing["max_route_deviation"]) !== dev ||
      existing["notes"] !== notes
    )
      throw conflict("Route ID already used with different details.");
    return { data: routeDto(existing), status: 200 };
  }
  const v = one(
    await read(c, "vehicles", {
      select: "id,driver_id,kind,make_model,reg_no",
      id: "eq." + vid,
      driver_id: "eq." + c.actor.userId,
      limit: "1",
    }),
  );
  if (!v || v["driver_id"] !== c.actor.userId || v["id"] !== vid || !dbString(v["reg_no"]).trim())
    throw forbidden();
  const kind = vehicle(v["kind"]);
  if (kind !== "car" && seats !== 1) throw invalidInput();
  const [info, a, z] = await Promise.all([
    maps.route(p.pickup, p.dropoff, kind),
    maps.reverse(p.pickup),
    maps.reverse(p.dropoff),
  ]);
  if (!pathPoints(info.polyline).length) throw upstreamInvalid();
  const r = requireRow(
    await change(
      c,
      "pool_routes",
      "POST",
      { select: routeFields },
      {
        id,
        driver_id: c.actor.userId,
        driver_first_name: "",
        vehicle_id: vid,
        vehicle_kind: kind,
        vehicle_label: dbString(v["make_model"]),
        start_location: a.address.slice(0, 120),
        destination: z.address.slice(0, 120),
        ...when,
        flexible_minutes: flex,
        total_seats: seats,
        price_per_seat: price,
        max_route_deviation: dev,
        notes,
        start_lat: p.pickup.lat,
        start_lng: p.pickup.lng,
        dest_lat: p.dropoff.lat,
        dest_lng: p.dropoff.lng,
        start_city: nearestCity(p.pickup).name,
        distance_km: info.distanceKm,
        duration_min: info.durationMin,
        route_polyline: info.polyline,
      },
    ),
    "id",
    id,
  );
  if (r["driver_id"] !== c.actor.userId) throw upstreamInvalid();
  return { data: routeDto(r), status: 201 };
}
export async function bookSeat(c: Context, maps: Maps, id: string, b: JsonObject) {
  exactKeys(b, ["seatId", "pickup", "dropoff", "seats", "emergencyPhone", "expectedFare"]);
  const sid = uuid(b["seatId"]),
    p = pair(b),
    n = numberValue(b["seats"], 1, 6, true),
    phone = phoneValue(b["emergencyPhone"]),
    expected = numberValue(b["expectedFare"], 1, 120000, true);
  const r = await getPool(c, id);
  if (r["driver_id"] === c.actor.userId) throw forbidden();
  const existing = one(
    await read(c, "pool_seat_requests", {
      select: seatFields + ",emergency_contact",
      id: "eq." + sid,
      rider_id: "eq." + c.actor.userId,
      limit: "1",
    }),
  );
  if (existing) {
    if (existing["rider_id"] !== c.actor.userId || existing["id"] !== sid) throw upstreamInvalid();
    if (
      existing["pool_route_id"] !== id ||
      dbNumber(existing["seats_requested"]) !== n ||
      existing["pickup_lat"] !== p.pickup.lat ||
      existing["pickup_lng"] !== p.pickup.lng ||
      existing["dropoff_lat"] !== p.dropoff.lat ||
      existing["dropoff_lng"] !== p.dropoff.lng ||
      existing["emergency_contact"] !== phone
    )
      throw conflict("Seat ID already used with different details.");
    return {
      data: {
        ...seatDto(existing),
        fareChanged: dbNumber(existing["fare"]) !== expected,
      },
      status: 200,
    };
  }
  if (
    !accepting.includes(routeStatus(r)) ||
    !upcoming(c, r) ||
    dbNumber(r["available_seats"], 0, 6) < n
  )
    throw conflict("This route cannot accept the requested seats.");
  if (dbNumber(r["price_per_seat"], 1) * n !== expected)
    throw conflict("Pool fare changed. Review the current fare.");
  const dev = deviation(r, p.pickup, p.dropoff);
  if (dev === null || dev > dbNumber(r["max_route_deviation"], 1, 3))
    throw conflict("Pickup and drop-off must follow the shared route within its deviation limit.");
  const [a, z] = await Promise.all([maps.reverse(p.pickup), maps.reverse(p.dropoff)]);
  const s = requireRow(
    await change(
      c,
      "pool_seat_requests",
      "POST",
      { select: seatFields },
      {
        id: sid,
        pool_route_id: id,
        rider_id: c.actor.userId,
        rider_first_name: c.actor.profile.fullName.trim().split(/\s+/)[0] || "Rider",
        pickup_location: a.address.slice(0, 120),
        dropoff_location: z.address.slice(0, 120),
        pickup_lat: p.pickup.lat,
        pickup_lng: p.pickup.lng,
        dropoff_lat: p.dropoff.lat,
        dropoff_lng: p.dropoff.lng,
        seats_requested: n,
        emergency_contact: phone,
        deviation_km: Math.round(dev * 100) / 100,
      },
    ),
    "id",
    sid,
  );
  if (s["rider_id"] !== c.actor.userId || s["pool_route_id"] !== id) throw upstreamInvalid();
  // The existing database snapshots the actual fare under its route lock. Return actual
  // saved fare even if the driver edited price concurrently; rider can cancel the pending seat.
  return {
    data: { ...seatDto(s), fareChanged: dbNumber(s["fare"]) !== expected },
    status: 201,
  };
}
export async function editPool(c: Context, id: string, b: JsonObject) {
  exactKeys(b, ["departureDate", "departureTime", "pricePerSeat", "totalSeats"]);
  const r = await routeOwner(c, id);
  await driver(c);
  const when = departure(c, b["departureDate"], b["departureTime"]),
    price = numberValue(b["pricePerSeat"], 50, 20000, true),
    seats = numberValue(b["totalSeats"], 1, 6, true);
  if (r["vehicle_kind"] !== "car" && seats !== 1) throw invalidInput();
  if (!open.includes(routeStatus(r))) throw conflict();
  const confirmed = await routeSeats(c, id, "in.(accepted,completed)");
  if (confirmed.length) throw conflict("Confirmed passengers prevent route edits.");
  const next = one(
    await change(
      c,
      "pool_routes",
      "PATCH",
      {
        select: routeFields,
        id: "eq." + id,
        driver_id: "eq." + c.actor.userId,
        status: "eq." + routeStatus(r),
        updated_at: "eq." + dbString(r["updated_at"]),
      },
      { ...when, price_per_seat: price, total_seats: seats },
    ),
  );
  if (!next) throw conflict();
  if (next["id"] !== id || next["driver_id"] !== c.actor.userId) throw upstreamInvalid();
  return routeDto(next);
}
export async function respondSeat(c: Context, id: string, b: JsonObject) {
  exactKeys(b, ["action"]);
  const action = b["action"];
  if (action !== "accept" && action !== "decline" && action !== "cancel") throw invalidInput();
  const s = await getSeat(c, id),
    r = await getPool(c, dbId(s["pool_route_id"])),
    owner = r["driver_id"] === c.actor.userId,
    rider = s["rider_id"] === c.actor.userId;
  if (!owner && !rider) throw missing();
  const from = seatStatus(s),
    to = action === "accept" ? "accepted" : action === "decline" ? "declined" : "cancelled";
  if (action !== "cancel") {
    if (!owner) throw forbidden();
    await driver(c);
    if (from === to) return seatDto(s);
    if (from !== "pending" || !open.includes(routeStatus(r))) throw conflict();
    if (
      action === "accept" &&
      (!accepting.includes(routeStatus(r)) ||
        !upcoming(c, r) ||
        dbNumber(s["seats_requested"]) > dbNumber(r["available_seats"]))
    )
      throw conflict("Not enough available seats.");
  } else {
    if (from === to) return seatDto(s);
    if (
      !open.includes(routeStatus(r)) ||
      !(rider ? ["pending", "accepted"].includes(from) : from === "accepted")
    )
      throw conflict();
  }
  const next = one(
    await change(
      c,
      "pool_seat_requests",
      "PATCH",
      {
        select: seatFields,
        id: "eq." + id,
        pool_route_id: "eq." + dbId(r["id"]),
        request_status: "eq." + from,
        ...(rider ? { rider_id: "eq." + c.actor.userId } : {}),
      },
      { request_status: to },
    ),
  );
  if (!next || seatStatus(next) !== to) throw conflict();
  if (next["id"] !== id || next["pool_route_id"] !== r["id"] || next["rider_id"] !== s["rider_id"])
    throw upstreamInvalid();
  return seatDto(next);
}
export async function pin(c: Context, id: string) {
  const s = requireRow(
    await read(c, "pool_seat_requests", {
      select: seatFields + ",trip_pin",
      id: "eq." + id,
      rider_id: "eq." + c.actor.userId,
      limit: "1",
    }),
    "id",
    id,
  );
  if (s["rider_id"] !== c.actor.userId) throw missing();
  const r = await getPool(c, dbId(s["pool_route_id"]));
  if (seatStatus(s) !== "accepted" || !open.includes(routeStatus(r))) throw conflict();
  const p = dbString(s["trip_pin"]);
  if (!/^\d{4}$/.test(p)) throw upstreamInvalid();
  return { pin: p };
}
export async function transition(c: Context, id: string, b: JsonObject) {
  exactKeys(b, ["action", "pins"]);
  const action = b["action"];
  if (action !== "start" && action !== "complete" && action !== "cancel") throw invalidInput();
  if (!Array.isArray(b["pins"]) || b["pins"].length > 6 || (action !== "start" && b["pins"].length))
    throw invalidInput();
  const pins = new Map<string, string>();
  for (const x of b["pins"]) {
    if (!isObject(x)) throw invalidInput();
    exactKeys(x, ["seatId", "pin"]);
    const sid = uuid(x["seatId"]),
      p = textValue(x["pin"], 4, 4);
    if (!/^\d{4}$/.test(p) || pins.has(sid)) throw invalidInput();
    pins.set(sid, p);
  }
  const r = await routeOwner(c, id),
    from = routeStatus(r),
    to = action === "start" ? "started" : action === "complete" ? "completed" : "cancelled";
  if (from === to) return routeDto(r);
  if (action === "start") {
    await driver(c);
    if (!open.includes(from)) throw conflict();
    await c.limit("pool-pin", c.actor.userId, 5, 15 * 60_000);
    const ss = await routeSeats(c, id, "eq.accepted", true);
    if (
      !ss.length ||
      ss.length > 6 ||
      ss.length !== pins.size ||
      ss.some(
        (s) => s["request_status"] !== "accepted" || pins.get(dbId(s["id"])) !== s["trip_pin"],
      )
    )
      throw conflict("Verify all accepted passengers' Trip PINs.");
    const rides = own(
      await read(c, "ride_requests", {
        select: "id,driver_id,status",
        driver_id: "eq." + c.actor.userId,
        status: "in.(" + ASSIGNED.join(",") + ")",
        limit: "1",
      }),
      "driver_id",
      c.actor.userId,
    );
    const pools = own(
      await read(c, "pool_routes", {
        select: "id,driver_id,status",
        driver_id: "eq." + c.actor.userId,
        status: "eq.started",
        limit: "1",
      }),
      "driver_id",
      c.actor.userId,
    );
    if (rides.length || pools.length)
      throw conflict("Finish your active journey before starting another.");
  } else if (action === "complete") {
    if (from !== "started") throw conflict();
  } else if (!open.includes(from) && from !== "suspended") throw conflict();
  const next = one(
    await change(
      c,
      "pool_routes",
      "PATCH",
      {
        select: routeFields,
        id: "eq." + id,
        driver_id: "eq." + c.actor.userId,
        status: "eq." + from,
        updated_at: "eq." + dbString(r["updated_at"]),
      },
      { status: to },
    ),
  );
  if (!next || routeStatus(next) !== to) throw conflict();
  if (next["id"] !== id || next["driver_id"] !== c.actor.userId) throw upstreamInvalid();
  return routeDto(next);
}
