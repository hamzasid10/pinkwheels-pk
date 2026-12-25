import type { JsonObject } from "./backend.server.ts";
import { invalidInput, forbidden, upstreamInvalid } from "./errors.ts";
import { exactKeys, isUuid } from "./validation.ts";
import { fareBounds } from "../ride-negotiation.ts";
import type { Maps, RouteInfo } from "./maps.server.ts";
import {
  ACTIVE,
  ASSIGNED,
  SEARCH,
  type Context,
  type Vehicle,
  change,
  conflict,
  dbBool,
  dbId,
  dbNumber,
  dbString,
  isOk,
  missing,
  nullableNumber,
  nullableString,
  numberValue,
  one,
  own,
  pair,
  pkDate,
  read,
  rows,
  rpc,
  uuid,
  vehicle,
  ensureReply,
} from "./ride-types.ts";
import { eligibleDriver, ownDriver } from "./drivers.server.ts";

const MAX_FARE = 2147483647;
const PIN_STATES = ["driver_assigned", "accepted", "driver_arriving", "arrived"];
const rideFields =
  "id,booking_code,rider_id,driver_id,pickup,destination,pickup_lat,pickup_lng,dest_lat,dest_lng,vehicle,ride_date,ride_time,status,fare,recommended_fare,proposed_fare,negotiated,distance_km,duration_min,route_polyline,driver_name,driver_phone,driver_vehicle,driver_plate,driver_rating,rider_name,rider_phone,created_at,updated_at";
type Side = "rider" | "driver";
type Ride = { row: JsonObject; side: Side };
function ownedRow(c: Context, r: JsonObject, side: Side) {
  if (r[side === "rider" ? "rider_id" : "driver_id"] !== c.actor.userId) throw upstreamInvalid();
  return { row: r, side };
}
async function findRide(c: Context, id: string, side: Side) {
  const col = side === "rider" ? "rider_id" : "driver_id";
  const r = one(
    await read(c, "ride_requests", {
      select: rideFields,
      id: `eq.${id}`,
      [col]: `eq.${c.actor.userId}`,
      limit: "1",
    }),
  );
  if (r && r["id"] !== id) throw upstreamInvalid();
  return r ? ownedRow(c, r, side) : null;
}
async function getRide(c: Context, id: string, side?: Side): Promise<Ride> {
  const r = side
    ? await findRide(c, id, side)
    : ((await findRide(c, id, "rider")) ?? (await findRide(c, id, "driver")));
  if (!r) throw missing();
  return r;
}
function rideDto({ row: r, side }: Ride) {
  const status = dbString(r["status"]),
    active = ASSIGNED.includes(status);
  const driverId = r["driver_id"] === null ? null : dbId(r["driver_id"]);
  const coordinate = (lat: unknown, lng: unknown) =>
    lat === null || lng === null
      ? null
      : { lat: dbNumber(lat, -90, 90), lng: dbNumber(lng, -180, 180) };
  return {
    id: dbId(r["id"]),
    bookingCode: dbString(r["booking_code"]),
    side,
    status,
    vehicle: dbString(r["vehicle"]),
    pickup: {
      address: dbString(r["pickup"]),
      coordinates: coordinate(r["pickup_lat"], r["pickup_lng"]),
    },
    dropoff: {
      address: dbString(r["destination"]),
      coordinates: coordinate(r["dest_lat"], r["dest_lng"]),
    },
    rideDate: dbString(r["ride_date"]),
    rideTime: dbString(r["ride_time"]),
    fare: dbNumber(r["fare"], 0, MAX_FARE),
    recommendedFare: nullableNumber(r["recommended_fare"]),
    proposedFare: nullableNumber(r["proposed_fare"]),
    negotiated: dbBool(r["negotiated"]),
    distanceKm: nullableNumber(r["distance_km"]),
    durationMin: nullableNumber(r["duration_min"]),
    polyline: nullableString(r["route_polyline"]),
    driver:
      driverId && side === "rider" && active
        ? {
            id: driverId,
            name: nullableString(r["driver_name"]),
            phone: nullableString(r["driver_phone"]),
            vehicle: nullableString(r["driver_vehicle"]),
            plate: nullableString(r["driver_plate"]),
            rating: nullableNumber(r["driver_rating"]),
          }
        : null,
    rider:
      side === "driver" && active
        ? { name: dbString(r["rider_name"]), phone: dbString(r["rider_phone"]) }
        : null,
    createdAt: dbString(r["created_at"]),
    updatedAt: dbString(r["updated_at"]),
  };
}
export async function rideDetail(c: Context, id: string) {
  return rideDto(await getRide(c, id));
}
export async function listRides(c: Context, side: Side, active = false) {
  const col = side === "rider" ? "rider_id" : "driver_id";
  const data = own(
    await read(c, "ride_requests", {
      select: rideFields,
      [col]: `eq.${c.actor.userId}`,
      order: "created_at.desc,id.desc",
      limit: active ? "1" : "50",
      ...(active ? { status: `in.(${(side === "rider" ? ACTIVE : ASSIGNED).join(",")})` } : {}),
    }),
    col,
    c.actor.userId,
  );
  const rides = data.map((row) => rideDto({ row, side }));
  return active ? { ride: rides[0] ?? null } : { rides };
}
function fareSetting(r: JsonObject) {
  return {
    vehicle: dbString(r["vehicle"]),
    baseFare: dbNumber(r["base_fare"], 0, MAX_FARE),
    perKm: dbNumber(r["per_km"], 0, MAX_FARE),
    perMin: dbNumber(r["per_min"], 0, MAX_FARE),
    minimumFare: dbNumber(r["min_fare"], 0, MAX_FARE),
  };
}
export async function fares(c: Context) {
  const list = await read(c, "fare_settings", {
    select: "vehicle,base_fare,per_km,per_min,min_fare",
    order: "vehicle.asc",
    limit: "3",
  });
  return { currency: "PKR", fares: list.map(fareSetting) };
}
async function calculate(c: Context, route: RouteInfo, v: Vehicle) {
  const r = one(
    await read(c, "fare_settings", {
      select: "vehicle,base_fare,per_km,per_min,min_fare",
      vehicle: `eq.${v}`,
      limit: "1",
    }),
  );
  if (!r) throw conflict("Fares for this vehicle are not configured.");
  if (r["vehicle"] !== v) throw upstreamInvalid();
  const f = fareSetting(r);
  // Same positive-PKR rounding as the existing SQL fare trigger; insert trigger remains authoritative.
  const recommendedFare = Math.max(
    f.minimumFare,
    Math.round((f.baseFare + f.perKm * route.distanceKm + f.perMin * route.durationMin) / 10) * 10,
  );
  if (!Number.isInteger(recommendedFare) || recommendedFare < 1 || recommendedFare > MAX_FARE)
    throw conflict("The configured fare is unavailable.");
  const { minimum, maximum } = fareBounds(recommendedFare, f.minimumFare);
  if (minimum > maximum) throw conflict("The configured fare range is unavailable.");
  return {
    currency: "PKR",
    vehicle: v,
    recommendedFare,
    minimumFare: minimum,
    maximumFare: maximum,
    route,
  };
}
export async function getEstimate(c: Context, maps: Maps, b: JsonObject) {
  exactKeys(b, ["pickup", "dropoff", "vehicle"]);
  const p = pair(b),
    v = vehicle(b["vehicle"]);
  const route = await maps.route(p.pickup, p.dropoff, v);
  return calculate(c, route, v);
}
function validateReplay(r: Ride, b: JsonObject) {
  const p = pair(b),
    v = vehicle(b["vehicle"]),
    row = r.row;
  if (
    row["vehicle"] !== v ||
    dbNumber(row["pickup_lat"]) !== p.pickup.lat ||
    dbNumber(row["pickup_lng"]) !== p.pickup.lng ||
    dbNumber(row["dest_lat"]) !== p.dropoff.lat ||
    dbNumber(row["dest_lng"]) !== p.dropoff.lng ||
    row["proposed_fare"] !== b["proposedFare"] ||
    row["recommended_fare"] !== b["expectedRecommendedFare"]
  )
    throw conflict(
      "This ride ID is already associated with a different booking. Retrieve the existing ride.",
    );
  return rideDto(r);
}
export async function createRide(c: Context, maps: Maps, b: JsonObject) {
  exactKeys(b, [
    "rideId",
    "pickup",
    "dropoff",
    "vehicle",
    "expectedRecommendedFare",
    "proposedFare",
  ]);
  const id = uuid(b["rideId"]),
    p = pair(b),
    v = vehicle(b["vehicle"]);
  const reviewed = numberValue(b["expectedRecommendedFare"], 1, MAX_FARE, true),
    proposal = numberValue(b["proposedFare"], 1, MAX_FARE, true);
  const prior = await findRide(c, id, "rider");
  if (prior) return { data: validateReplay(prior, b), status: 200 };
  const active = await listRides(c, "rider", true);
  if ("ride" in active && active.ride) throw conflict("Finish or cancel your current ride first.");
  // An approved driver can still ride as a passenger, but may not book while driving.
  const d = await ownDriver(c, true);
  if (d && (d["current_mode"] === "driver" || d["online"] === true))
    throw conflict("Switch to Passenger Mode before booking.");
  if (d) {
    const [driverRides, pool] = await Promise.all([
      listRides(c, "driver", true),
      read(c, "pool_routes", {
        select: "id,driver_id",
        driver_id: `eq.${c.actor.userId}`,
        status: "eq.started",
        limit: "1",
      }),
    ]);
    if (
      ("ride" in driverRides && driverRides.ride) ||
      own(pool, "driver_id", c.actor.userId).length
    )
      throw conflict("Complete your active driver trip before booking.");
  }
  if (!c.actor.profile.fullName.trim() || !c.actor.profile.phone?.trim())
    throw conflict("Complete your name and phone number before booking.");
  const route = await maps.route(p.pickup, p.dropoff, v),
    estimate = await calculate(c, route, v);
  if (
    estimate.recommendedFare !== reviewed ||
    proposal < estimate.minimumFare ||
    proposal > estimate.maximumFare
  )
    throw conflict(
      "The fare changed or your offer is outside the current range. Request a fresh estimate.",
    );
  const [pickup, dropoff, contacts] = await Promise.all([
    maps.reverse(p.pickup),
    maps.reverse(p.dropoff),
    read(c, "emergency_contacts", {
      select: "user_id,name,phone",
      user_id: `eq.${c.actor.userId}`,
      order: "created_at.asc",
      limit: "1",
    }),
  ]);
  const ec = one(own(contacts, "user_id", c.actor.userId));
  // Do not accept rider ID, fare, PIN, driver assignment or calculated distance from the client.
  const result = await c.backend.write(
    "ride_requests",
    "POST",
    new URLSearchParams({ select: "id" }),
    {
      id,
      rider_id: c.actor.userId,
      rider_name: c.actor.profile.fullName,
      rider_phone: c.actor.profile.phone,
      emergency_contact: ec ? `${dbString(ec["name"])} — ${dbString(ec["phone"])}` : "",
      pickup: pickup.address,
      destination: dropoff.address,
      pickup_lat: p.pickup.lat,
      pickup_lng: p.pickup.lng,
      dest_lat: p.dropoff.lat,
      dest_lng: p.dropoff.lng,
      pickup_place_id: pickup.placeId,
      dest_place_id: dropoff.placeId,
      vehicle: v,
      fare: estimate.recommendedFare,
      negotiated: true,
      proposed_fare: proposal,
      distance_km: route.distanceKm,
      duration_min: route.durationMin,
      route_polyline: route.polyline,
      ...pkDate(c.now()),
    },
    c.token,
  );
  if (!isOk(result) && [400, 409, 422].includes(result.status)) {
    // A concurrent retry with the same UUID might have committed; replay only matching own booking.
    const existing = await findRide(c, id, "rider");
    if (existing) return { data: validateReplay(existing, b), status: 200 };
    throw conflict("Booking was not accepted. Refresh your active ride and fare then try again.");
  }
  const inserted = one(rows(ensureReply(result, true)));
  if (!inserted || inserted["id"] !== id) throw upstreamInvalid();
  // Re-read after AFTER INSERT dispatch; latest database status/fare wins.
  return { data: rideDto(await getRide(c, id, "rider")), status: 201 };
}
export async function riderPin(c: Context, id: string) {
  const { row } = await getRide(c, id, "rider");
  if (!PIN_STATES.includes(dbString(row["status"])) || !row["driver_id"])
    throw conflict("A trip PIN is available only for your assigned active ride.");
  const p = one(
    await read(c, "ride_requests", {
      select: "id,rider_id,trip_pin,status",
      id: `eq.${id}`,
      rider_id: `eq.${c.actor.userId}`,
      status: `in.(${PIN_STATES.join(",")})`,
      limit: "1",
    }),
  );
  if (
    !p ||
    p["id"] !== id ||
    p["rider_id"] !== c.actor.userId ||
    !PIN_STATES.includes(dbString(p["status"]))
  )
    throw conflict();
  const pin = dbString(p["trip_pin"]);
  if (!/^\d{4}$/.test(pin)) throw upstreamInvalid();
  return { pin };
}
async function transition(c: Context, id: string, side: Side, from: string, to: string) {
  const col = side === "rider" ? "rider_id" : "driver_id";
  const updated = one(
    await change(
      c,
      "ride_requests",
      "PATCH",
      { select: "id,status", id: `eq.${id}`, [col]: `eq.${c.actor.userId}`, status: `eq.${from}` },
      { status: to },
    ),
  );
  if (!updated || updated["id"] !== id || updated["status"] !== to) throw conflict();
  return rideDto(await getRide(c, id, side));
}
export async function cancelRide(c: Context, id: string) {
  const r = await getRide(c, id, "rider"),
    s = dbString(r.row["status"]);
  if (s === "cancelled") return rideDto(r);
  if (![...SEARCH, "driver_assigned", "accepted", "driver_arriving", "arrived"].includes(s))
    throw conflict("This ride cannot be cancelled in its current state.");
  return transition(c, id, "rider", s, "cancelled");
}
export async function driverStatus(c: Context, id: string, b: JsonObject) {
  exactKeys(b, ["action"]);
  const action = b["action"];
  if (action !== "arriving" && action !== "arrived" && action !== "complete") throw invalidInput();
  const r = await getRide(c, id, "driver"),
    s = dbString(r.row["status"]);
  const to =
    action === "arriving" ? "driver_arriving" : action === "arrived" ? "arrived" : "completed";
  if (s === to) return rideDto(r);
  if (
    !(
      action === "arriving"
        ? ["driver_assigned", "accepted"]
        : action === "arrived"
          ? ["driver_arriving"]
          : ["ride_started", "in_progress"]
    ).includes(s)
  )
    throw conflict();
  // Assigned drivers can complete a trip even if offline; ownership and DB transition guard remain authoritative.
  return transition(c, id, "driver", s, to);
}
export async function startRide(c: Context, id: string, b: JsonObject) {
  exactKeys(b, ["pin"]);
  if (typeof b["pin"] !== "string" || !/^\d{4}$/.test(b["pin"])) throw invalidInput();
  const r = await getRide(c, id, "driver");
  if (r.row["status"] !== "arrived")
    throw conflict("Mark arrival before entering the rider's Trip PIN.");
  await c.limit("pin", `${c.actor.userId}:${id}`, 5, 900_000);
  await rpc(c, "start_assigned_ride", { _ride: id, _pin: b["pin"] }, true);
  return rideDto(await getRide(c, id, "driver"));
}
export async function dispatchRide(c: Context, id: string) {
  const r = await getRide(c, id, "rider");
  if (SEARCH.includes(dbString(r.row["status"])))
    await rpc(c, "dispatch_tick", { _ride: id }, true);
  return rideDto(await getRide(c, id, "rider"));
}
export async function driverDispatch(c: Context) {
  await eligibleDriver(c);
  await rpc(c, "dispatch_tick", {}, true);
  return { refreshed: true };
}
export async function tracking(c: Context, id: string) {
  const r = await getRide(c, id),
    s = dbString(r.row["status"]);
  if (!ASSIGNED.includes(s) || !isUuid(r.row["driver_id"]))
    return { rideId: id, status: s, driverId: null, location: null };
  const driverId = r.row["driver_id"];
  const data = one(
    await read(c, "driver_locations", {
      select: "driver_id,lat,lng,heading,updated_at",
      driver_id: `eq.${driverId}`,
      limit: "1",
    }),
  );
  if (data && data["driver_id"] !== driverId) throw upstreamInvalid();
  const current = await getRide(c, id, r.side),
    currentStatus = dbString(current.row["status"]);
  if (current.row["driver_id"] !== driverId || !ASSIGNED.includes(currentStatus))
    return { rideId: id, status: currentStatus, driverId: null, location: null };
  const time = data ? Date.parse(dbString(data["updated_at"])) : NaN,
    age = c.now().getTime() - time;
  const location =
    data && Number.isFinite(age) && age >= -5000 && age <= 30_000
      ? {
          lat: dbNumber(data["lat"], -90, 90),
          lng: dbNumber(data["lng"], -180, 180),
          heading: data["heading"] === null ? null : dbNumber(data["heading"], 0, 360),
          updatedAt: dbString(data["updated_at"]),
        }
      : null;
  return { rideId: id, status: currentStatus, driverId, location };
}
function quoteDto(q: JsonObject) {
  return {
    id: dbId(q["id"]),
    driverId: dbId(q["driver_id"]),
    driverName: dbString(q["driver_name"]),
    driverRating: nullableNumber(q["driver_rating"]),
    vehicleName: dbString(q["vehicle_name"]),
    pickupDistanceKm: dbNumber(q["pickup_distance_km"], 0),
    quoteFare: nullableNumber(q["quote_fare"]),
    counterFare: nullableNumber(q["counter_fare"]),
    negotiationState: dbString(q["negotiation_state"]),
    expiresAt: dbString(q["expires_at"]),
  };
}
export async function riderOffers(c: Context, id: string) {
  const r = await getRide(c, id, "rider");
  if (!SEARCH.includes(dbString(r.row["status"]))) return { offers: [] };
  return { offers: rows(await rpc(c, "rider_driver_quotes", { _ride: id })).map(quoteDto) };
}
async function rawDriverOffers(c: Context) {
  return rows(await rpc(c, "driver_negotiation_offers", {}));
}
export async function driverOffers(c: Context) {
  await eligibleDriver(c);
  const [offers, limits] = await Promise.all([
    rawDriverOffers(c),
    rpc(c, "driver_offer_fare_limits", {}).then(rows),
  ]);
  return {
    offers: offers.map((q) => {
      const id = dbId(q["id"]),
        l = limits.find((x) => x["offer_id"] === id);
      const f = l
        ? {
            recommendedFare: dbNumber(l["recommended_fare"], 1, MAX_FARE),
            minimumFare: dbNumber(l["minimum_fare"], 1, MAX_FARE),
            maximumFare: dbNumber(l["maximum_fare"], 1, MAX_FARE),
          }
        : null;
      return {
        id,
        rideId: dbId(q["ride_request_id"]),
        pickup: dbString(q["pickup"]),
        dropoff: dbString(q["destination"]),
        expiresAt: dbString(q["expires_at"]),
        vehicle: dbString(q["vehicle"]),
        fare: dbNumber(q["fare"], 1, MAX_FARE),
        pickupDistanceKm: dbNumber(q["pickup_distance_km"], 0),
        distanceKm: nullableNumber(q["distance_km"]),
        durationMin: nullableNumber(q["duration_min"]),
        negotiated: dbBool(q["negotiated"]),
        quoteFare: nullableNumber(q["quote_fare"]),
        counterFare: nullableNumber(q["counter_fare"]),
        negotiationState: dbString(q["negotiation_state"]),
        limits: f,
      };
    }),
  };
}
async function driverOffer(c: Context, id: string, rideId: string) {
  await eligibleDriver(c);
  const o = (await rawDriverOffers(c)).find(
    (x) => x["id"] === id && x["ride_request_id"] === rideId,
  );
  if (!o) throw missing();
  return o;
}
export async function negotiate(c: Context, id: string, b: JsonObject) {
  exactKeys(b, ["rideId", "action", "fare"]);
  const rideId = uuid(b["rideId"]),
    action = b["action"];
  if (
    action !== "driver_quote" &&
    action !== "rider_counter" &&
    action !== "rider_accept" &&
    action !== "driver_accept_counter" &&
    action !== "decline"
  )
    throw invalidInput();
  if (action === "decline" && b["fare"] !== null) throw invalidInput();
  const fare = action === "decline" ? null : numberValue(b["fare"], 1, MAX_FARE, true);
  const driverAction = action === "driver_quote" || action === "driver_accept_counter";
  const riderRide = driverAction ? null : await findRide(c, rideId, "rider");
  if (riderRide) {
    if (action !== "rider_counter" && action !== "rider_accept" && action !== "decline")
      throw forbidden();
    if (!SEARCH.includes(dbString(riderRide.row["status"]))) throw conflict();
    const offers = await riderOffers(c, rideId),
      o = offers.offers.find((x) => x.id === id);
    if (!o) throw missing();
    if (fare !== null) {
      if (
        o.negotiationState !== "driver_quoted" ||
        (action === "rider_accept" && o.quoteFare !== fare)
      )
        throw conflict("The quote changed. Review the latest offer.");
      const v = vehicle(riderRide.row["vehicle"]),
        f = one(
          await read(c, "fare_settings", {
            select: "vehicle,min_fare",
            vehicle: `eq.${v}`,
            limit: "1",
          }),
        );
      if (!f || f["vehicle"] !== v) throw conflict("Fares are unavailable.");
      const recommended = dbNumber(
        riderRide.row["recommended_fare"] ?? riderRide.row["fare"],
        1,
        MAX_FARE,
      );
      const bounds = fareBounds(recommended, dbNumber(f["min_fare"], 0, MAX_FARE));
      if (fare < bounds.minimum || fare > bounds.maximum)
        throw conflict("The offer is outside the current fare range.");
    }
  } else {
    if (action === "rider_counter" || action === "rider_accept") throw missing();
    const offer = await driverOffer(c, id, rideId);
    if (offer["negotiated"] !== true) throw conflict();
    if (fare !== null) {
      if (
        action === "driver_accept_counter" &&
        (offer["negotiation_state"] !== "rider_countered" || offer["counter_fare"] !== fare)
      )
        throw conflict("The counter changed. Review the latest offer.");
      const limits = rows(await rpc(c, "driver_offer_fare_limits", {})).find(
        (l) => l["offer_id"] === id,
      );
      if (
        !limits ||
        fare < dbNumber(limits["minimum_fare"], 1, MAX_FARE) ||
        fare > dbNumber(limits["maximum_fare"], 1, MAX_FARE)
      )
        throw conflict("The offer is outside the current fare range.");
    }
  }
  // The database atomically validates participants, current quote/counter, fare limits and eligibility.
  const result = await rpc(
    c,
    "negotiate_ride_offer",
    { _offer: id, _action: action, ...(fare === null ? {} : { _fare: fare }) },
    true,
  );
  if (result !== rideId) throw upstreamInvalid();
  return { rideId };
}
export async function legacyRespond(c: Context, id: string, b: JsonObject) {
  exactKeys(b, ["rideId", "accept"]);
  const rideId = uuid(b["rideId"]);
  if (typeof b["accept"] !== "boolean") throw invalidInput();
  const o = await driverOffer(c, id, rideId);
  if (o["negotiated"] !== false) throw conflict("Use fare negotiation for this offer.");
  const result = await rpc(c, "respond_ride_offer", { _offer: id, _accept: b["accept"] }, true);
  if (result !== rideId) throw upstreamInvalid();
  return { rideId };
}
