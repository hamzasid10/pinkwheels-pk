import type { JsonObject, ReadTable } from "./backend.server.ts";
import { ApiError, upstreamInvalid, forbidden } from "./errors.ts";
import {
  change,
  conflict,
  dbId,
  dbNumber,
  dbString,
  missing,
  nullableString,
  numberValue,
  one,
  own,
  read,
  requireRow,
  textValue,
  type Context,
} from "./ride-types.ts";
import { exactKeys } from "./validation.ts";
import { getPool, getSeat } from "./pool.server.ts";
import { ownDriver } from "./drivers.server.ts";
import { driverTotals } from "../driver-profile.ts";

export async function allRows(
  c: Context,
  t: ReadTable,
  params: Record<string, string>,
  max = 5000,
) {
  const out: JsonObject[] = [];
  const size = 200;
  // Explicit bounds: never silently report an incomplete earnings total.
  for (let offset = 0; offset <= max; offset += size) {
    const batch = await read(c, t, {
      ...params,
      limit: String(size),
      offset: String(offset),
    });
    if (batch.length > size) throw upstreamInvalid();
    out.push(...batch);
    if (out.length > max)
      throw new ApiError(503, "HISTORY_LIMIT", "History is too large for this API version.");
    if (batch.length < size) return out;
  }
  throw new ApiError(503, "HISTORY_LIMIT", "History is too large for this API version.");
}
type Kind = "ride" | "pool";
function source(kind: Kind) {
  return kind === "ride"
    ? { table: "ratings" as const, key: "ride_id" }
    : { table: "pool_ratings" as const, key: "pool_seat_id" };
}
function dto(r: JsonObject, kind: Kind) {
  const { key } = source(kind);
  return {
    id: dbId(r["id"]),
    kind,
    tripId: dbId(r[key]),
    stars: dbNumber(r["stars"], 1, 5),
    comment: nullableString(r["comment"]),
    createdAt: dbString(r["created_at"]),
  };
}
async function trip(c: Context, kind: Kind, id: string) {
  if (kind === "ride") {
    const r = requireRow(
      await read(c, "ride_requests", {
        select: "id,rider_id,driver_id,status",
        id: "eq." + id,
        rider_id: "eq." + c.actor.userId,
        limit: "1",
      }),
      "id",
      id,
    );
    if (r["rider_id"] !== c.actor.userId) throw missing();
    return { driverId: r["driver_id"], completed: r["status"] === "completed" };
  }
  const s = await getSeat(c, id);
  if (s["rider_id"] !== c.actor.userId) throw missing();
  const r = await getPool(c, dbId(s["pool_route_id"]));
  return {
    driverId: r["driver_id"],
    completed: s["request_status"] === "completed",
  };
}
function fields(kind: Kind) {
  return "id," + source(kind).key + ",rater_id,driver_id,stars,comment,created_at";
}
export async function myRating(c: Context, kind: Kind, id: string) {
  await trip(c, kind, id);
  const { table, key } = source(kind);
  const r = one(
    await read(c, table, {
      select: fields(kind),
      [key]: "eq." + id,
      rater_id: "eq." + c.actor.userId,
      limit: "1",
    }),
  );
  if (r && (r["rater_id"] !== c.actor.userId || r[key] !== id)) throw upstreamInvalid();
  return { rating: r ? dto(r, kind) : null };
}
export async function rate(c: Context, kind: Kind, id: string, b: JsonObject) {
  exactKeys(b, ["stars", "comment"]);
  const stars = numberValue(b["stars"], 1, 5, true),
    comment = b["comment"] === null ? null : textValue(b["comment"], 0, 500) || null;
  const t = await trip(c, kind, id);
  if (!t.completed || !t.driverId) throw conflict("Only your own completed journeys can be rated.");
  const { table, key } = source(kind);
  const existing = await myRating(c, kind, id);
  if (existing.rating) {
    if (existing.rating.stars !== stars || existing.rating.comment !== comment)
      throw conflict("This trip already has a rating.");
    return { data: existing.rating, status: 200 };
  }
  const r = one(
    await change(
      c,
      table,
      "POST",
      { select: fields(kind) },
      { [key]: id, rater_id: c.actor.userId, stars, comment },
    ),
  );
  if (!r || r[key] !== id || r["rater_id"] !== c.actor.userId || r["driver_id"] !== t.driverId)
    throw upstreamInvalid();
  return { data: dto(r, kind), status: 201 };
}
export async function reviews(c: Context) {
  if (!(await ownDriver(c, true))) throw forbidden();
  const [a, b] = await Promise.all(
    (["ride", "pool"] as const).map(async (k) => {
      const rs = own(
        await allRows(c, source(k).table, {
          select: fields(k),
          driver_id: "eq." + c.actor.userId,
          order: "created_at.desc,id.desc",
        }),
        "driver_id",
        c.actor.userId,
      );
      return rs.map((r) => dto(r, k));
    }),
  );
  const list = [...(a ?? []), ...(b ?? [])].sort(
    (x, y) => y.createdAt.localeCompare(x.createdAt) || x.id.localeCompare(y.id),
  );
  return {
    ratingCount: list.length,
    average: list.length
      ? Math.round((list.reduce((n, r) => n + r.stars, 0) / list.length) * 10) / 10
      : null,
    reviews: list.slice(0, 100),
    truncated: list.length > 100,
  };
}
export async function earnings(c: Context) {
  if (!(await ownDriver(c, true))) throw forbidden();
  const [rideRows, routeRows] = await Promise.all([
    allRows(c, "ride_requests", {
      select: "id,driver_id,status,fare",
      driver_id: "eq." + c.actor.userId,
      status: "eq.completed",
      order: "id.asc",
    }),
    allRows(c, "pool_routes", {
      select: "id,driver_id,status",
      driver_id: "eq." + c.actor.userId,
      order: "id.asc",
    }),
  ]);
  const rides = own(rideRows, "driver_id", c.actor.userId).map((r) => ({
    status: dbString(r["status"]),
    fare: dbNumber(r["fare"], 0),
  }));
  const routes = own(routeRows, "driver_id", c.actor.userId).map((r) => ({
    id: dbId(r["id"]),
    status: dbString(r["status"]),
  }));
  const seats: {
    pool_route_id: string;
    request_status: string;
    fare: number;
  }[] = [];
  // Bounded batching avoids oversized URLs and honors per-route RLS.
  for (let i = 0; i < routes.length; i += 40) {
    const ids = routes.slice(i, i + 40).map((r) => r.id);
    const rs = await allRows(
      c,
      "pool_seat_requests",
      {
        select: "id,pool_route_id,request_status,fare",
        pool_route_id: "in.(" + ids.join(",") + ")",
        request_status: "eq.completed",
        order: "id.asc",
      },
      5000 - seats.length,
    );
    for (const r of rs) {
      const id = dbId(r["pool_route_id"]);
      if (!ids.includes(id)) throw upstreamInvalid();
      seats.push({
        pool_route_id: id,
        request_status: dbString(r["request_status"]),
        fare: dbNumber(r["fare"], 0),
      });
    }
  }
  return {
    currency: "PKR",
    ...driverTotals(rides, routes, seats),
    basis: "gross_completed_fares",
    isPayoutRecord: false,
  };
}
