import { upstreamInvalid } from "./errors.ts";
import { jsonBody } from "./validation.ts";
import { uuid, type Context } from "./ride-types.ts";
import type { Maps } from "./maps.server.ts";
import * as Pool from "./pool.server.ts";
import * as Safety from "./safety.server.ts";
import * as Reviews from "./reviews.server.ts";
import * as Notifications from "./notifications.server.ts";

export const phase3Paths = {
  "/pool/routes": "GET, POST",
  "/pool/search": "POST",
  "/pool/routes/{id}": "GET, PATCH",
  "/pool/routes/{id}/seats": "POST",
  "/pool/routes/{id}/requests": "GET",
  "/pool/routes/{id}/status": "POST",
  "/pool/my-routes": "GET",
  "/pool/my-seats": "GET",
  "/pool/seats/{id}/respond": "POST",
  "/pool/seats/{id}/pin": "GET",
  "/rides/{id}/rating": "GET, POST",
  "/pool/seats/{id}/rating": "GET, POST",
  "/drivers/reviews": "GET",
  "/drivers/earnings": "GET",
  "/sos": "POST",
  "/sos/{id}": "GET",
  "/notifications": "GET",
  "/notifications/capabilities": "GET",
  "/notifications/devices": "POST",
  "/notifications/devices/{id}": "DELETE",
} as const;
type Path = keyof typeof phase3Paths;
export type Match3 = { path: Path; methods: string; id?: string };
export function matchPhase3(path: string): Match3 | null {
  if (Object.hasOwn(phase3Paths, path) && !path.includes("{")) {
    const k = path as Path;
    return { path: k, methods: phase3Paths[k] };
  }
  const m =
    /^\/(pool\/routes|pool\/seats|rides|sos|notifications\/devices)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/[^/]+)?$/i.exec(
      path,
    );
  if (!m) return null;
  const k = ("/" + m[1] + "/{id}" + (m[3] ?? "")) as Path;
  return Object.hasOwn(phase3Paths, k)
    ? { path: k, methods: phase3Paths[k], id: uuid(m[2]) }
    : null;
}
function id(m: Match3) {
  if (!m.id) throw upstreamInvalid();
  return m.id;
}
export async function handlePhase3(
  c: Context,
  maps: Maps,
  sos: Safety.SosTransport,
  m: Match3,
  req: Request,
): Promise<{ data: unknown; status: number }> {
  const ok = (data: unknown, status = 200) => ({ data, status });
  const b = () => jsonBody(req);
  if (
    req.method === "POST" &&
    (m.path === "/pool/routes" || m.path === "/pool/routes/{id}/seats")
  ) {
    await c.limit("maps", c.actor.userId, 30, 60_000);
    await c.limit("pool-write", c.actor.userId, 6, 60_000);
  }
  if (m.path === "/pool/search") await c.limit("pool-search", c.actor.userId, 10, 60_000);
  if (m.path === "/drivers/earnings" || m.path === "/drivers/reviews")
    await c.limit("driver-history", c.actor.userId, 5, 60_000);
  if (m.path === "/notifications") await c.limit("notifications", c.actor.userId, 12, 60_000);
  switch (m.path) {
    case "/pool/routes":
      return req.method === "POST" ? Pool.createPool(c, maps, await b()) : ok(await Pool.browse(c));
    case "/pool/search":
      return ok(await Pool.search(c, await b()));
    case "/pool/routes/{id}":
      return ok(
        req.method === "PATCH"
          ? await Pool.editPool(c, id(m), await b())
          : await Pool.detail(c, id(m)),
      );
    case "/pool/routes/{id}/seats":
      return Pool.bookSeat(c, maps, id(m), await b());
    case "/pool/routes/{id}/requests":
      return ok(await Pool.requests(c, id(m)));
    case "/pool/routes/{id}/status":
      return ok(await Pool.transition(c, id(m), await b()));
    case "/pool/my-routes":
      return ok(await Pool.myRoutes(c));
    case "/pool/my-seats":
      return ok(await Pool.mySeats(c));
    case "/pool/seats/{id}/respond":
      return ok(await Pool.respondSeat(c, id(m), await b()));
    case "/pool/seats/{id}/pin":
      return ok(await Pool.pin(c, id(m)));
    case "/rides/{id}/rating":
      return req.method === "POST"
        ? Reviews.rate(c, "ride", id(m), await b())
        : ok(await Reviews.myRating(c, "ride", id(m)));
    case "/pool/seats/{id}/rating":
      return req.method === "POST"
        ? Reviews.rate(c, "pool", id(m), await b())
        : ok(await Reviews.myRating(c, "pool", id(m)));
    case "/drivers/reviews":
      return ok(await Reviews.reviews(c));
    case "/drivers/earnings":
      return ok(await Reviews.earnings(c));
    case "/sos":
      return Safety.sendSos(c, sos, await b());
    case "/sos/{id}":
      return ok(await Safety.sosStatus(c, id(m)));
    case "/notifications":
      return ok(await Notifications.feed(c));
    case "/notifications/capabilities":
      return ok(Notifications.capabilities());
    case "/notifications/devices":
    case "/notifications/devices/{id}":
      return Notifications.pushUnavailable();
  }
}
