import { ApiError, upstreamInvalid } from "./errors.ts";
import { dbId, dbString, own, read, type Context } from "./ride-types.ts";
import type { JsonObject } from "./backend.server.ts";
import { ownDriver } from "./drivers.server.ts";

type Kind =
  | "ride_rider"
  | "ride_driver"
  | "ride_offer"
  | "pool_seat_rider"
  | "pool_seat_driver"
  | "pool_route_driver"
  | "sos";
type Item = {
  id: string;
  kind: Kind;
  resourceId: string;
  state: string;
  updatedAt: string;
};
function item(kind: Kind, r: JsonObject, state: unknown, timestamp: unknown): Item {
  const resourceId = dbId(r["id"]),
    s = dbString(state),
    t = dbString(timestamp),
    time = Date.parse(t);
  if (!Number.isFinite(time)) throw upstreamInvalid();
  const updatedAt = new Date(time).toISOString();
  return {
    id: [kind, resourceId, s, updatedAt].join(":"),
    kind,
    resourceId,
    state: s,
    updatedAt,
  };
}
export function capabilities() {
  return {
    inAppFeed: true,
    remotePush: false,
    deviceRegistration: false,
    deliveryProvider: null,
    reason: "APNS_PROVIDER_AND_DEVICE_REGISTRY_REQUIRED",
  };
}
export function pushUnavailable(): never {
  throw new ApiError(
    503,
    "PUSH_NOT_CONFIGURED",
    "Remote push registration is not available. Use the authenticated notifications feed.",
  );
}
export async function feed(c: Context) {
  const id = c.actor.userId;
  const recent = { order: "updated_at.desc,id.desc", limit: "30" };
  const [riderRides, ownSeats, alerts, d] = await Promise.all([
    read(c, "ride_requests", {
      select: "id,rider_id,status,updated_at",
      rider_id: "eq." + id,
      ...recent,
    }),
    read(c, "pool_seat_requests", {
      select: "id,rider_id,request_status,updated_at",
      rider_id: "eq." + id,
      ...recent,
    }),
    read(c, "complaints", {
      select: "id,user_id,resolved,kind,created_at",
      user_id: "eq." + id,
      kind: "eq.emergency",
      order: "created_at.desc,id.desc",
      limit: "30",
    }),
    ownDriver(c, true),
  ]);
  const output: Item[] = [
    ...own(riderRides, "rider_id", id).map((r) =>
      item("ride_rider", r, r["status"], r["updated_at"]),
    ),
    ...own(ownSeats, "rider_id", id).map((r) =>
      item("pool_seat_rider", r, r["request_status"], r["updated_at"]),
    ),
    ...own(alerts, "user_id", id).map((r) => {
      if (r["kind"] !== "emergency" || typeof r["resolved"] !== "boolean") throw upstreamInvalid();
      return item("sos", r, r["resolved"] ? "resolved" : "saved", r["created_at"]);
    }),
  ];
  if (d) {
    const [rides, routes, offers] = await Promise.all([
      read(c, "ride_requests", {
        select: "id,driver_id,status,updated_at",
        driver_id: "eq." + id,
        ...recent,
      }),
      read(c, "pool_routes", {
        select: "id,driver_id,status,updated_at",
        driver_id: "eq." + id,
        ...recent,
      }),
      d["status"] === "approved" &&
      d["online"] === true &&
      d["current_mode"] === "driver" &&
      c.actor.profile.locationSharing
        ? read(c, "ride_offers", {
            select: "id,driver_id,status,negotiation_state,offered_at,expires_at",
            driver_id: "eq." + id,
            status: "eq.pending",
            expires_at: "gt." + c.now().toISOString(),
            order: "offered_at.desc,id.desc",
            limit: "30",
          })
        : Promise.resolve([]),
    ]);
    own(rides, "driver_id", id);
    own(routes, "driver_id", id);
    own(offers, "driver_id", id);
    output.push(
      ...rides.map((r) => item("ride_driver", r, r["status"], r["updated_at"])),
      ...routes.map((r) => item("pool_route_driver", r, r["status"], r["updated_at"])),
      ...offers
        .filter(
          (r) =>
            r["status"] === "pending" && Date.parse(dbString(r["expires_at"])) > c.now().getTime(),
        )
        .map((r) => item("ride_offer", r, r["negotiation_state"] ?? r["status"], r["offered_at"])),
    );
    const ids = routes.map((r) => dbId(r["id"]));
    if (ids.length) {
      const seats = await read(c, "pool_seat_requests", {
        select: "id,pool_route_id,request_status,updated_at",
        pool_route_id: "in.(" + ids.join(",") + ")",
        ...recent,
      });
      for (const s of seats) {
        if (!ids.includes(dbId(s["pool_route_id"]))) throw upstreamInvalid();
        output.push(item("pool_seat_driver", s, s["request_status"], s["updated_at"]));
      }
    }
  }
  // A current-state snapshot, not an event log. Clients compare stable IDs and refresh resources.
  const items = [...new Map(output.map((r) => [r.id, r])).values()].sort(
    (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
  );
  return {
    items: items.slice(0, 50),
    mode: "snapshot",
    serverTime: c.now().toISOString(),
    remotePush: false,
  };
}
