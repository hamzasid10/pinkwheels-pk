import type { JsonObject } from "./backend.server.ts";
import { upstreamInvalid, invalidInput } from "./errors.ts";
import {
  conflict,
  dbId,
  dbString,
  dbBool,
  missing,
  one,
  point,
  read,
  requireRow,
  textValue,
  uuid,
  ensureReply,
  rows,
  type Context,
} from "./ride-types.ts";
import { exactKeys } from "./validation.ts";

export type Delivery = "sent" | "failed" | "not_configured" | "not_retried";
export type SosTransport = (message: string) => Promise<Exclude<Delivery, "not_retried">>;
// Reuse the same existing connector and environment names as sendSos.
// Require explicit destination/sender for native alerts; never use a hardcoded recipient.
export function createSosTransport(
  getConfig = () => ({
    lovableKey: process.env["LOVABLE_API_KEY"],
    twilioKey: process.env["TWILIO_API_KEY"],
    to: process.env["SOS_WHATSAPP_TO"],
    from: process.env["TWILIO_WHATSAPP_FROM"],
  }),
  fetcher: typeof fetch = fetch,
): SosTransport {
  return async (message) => {
    const { lovableKey, twilioKey, to, from } = getConfig();
    if (
      !lovableKey ||
      !twilioKey ||
      !to ||
      !from ||
      !/^\+[1-9]\d{6,14}$/.test(to) ||
      !/^\+[1-9]\d{6,14}$/.test(from)
    )
      return "not_configured";
    try {
      const res = await fetcher("https://connector-gateway.lovable.dev/twilio/Messages.json", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + lovableKey,
          "X-Connection-Api-Key": twilioKey,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          To: "whatsapp:" + to,
          From: "whatsapp:" + from,
          Body: message,
        }),
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      });
      // Discard provider response and do not log phone numbers or locations.
      const result = res.ok ? "sent" : "failed";
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      return result;
    } catch {
      return "failed";
    }
  };
}
const fields = "id,user_id,ride_id,kind,resolved,created_at";
function alertDto(r: JsonObject) {
  return {
    id: dbId(r["id"]),
    rideId: r["ride_id"] === null ? null : dbId(r["ride_id"]),
    saved: true,
    resolved: dbBool(r["resolved"]),
    createdAt: dbString(r["created_at"]),
  };
}
export async function sosStatus(c: Context, id: string) {
  const r = requireRow(
    await read(c, "complaints", {
      select: fields,
      id: "eq." + id,
      user_id: "eq." + c.actor.userId,
      kind: "eq.emergency",
      limit: "1",
    }),
    "id",
    id,
  );
  if (r["user_id"] !== c.actor.userId || r["kind"] !== "emergency") throw missing();
  return alertDto(r);
}
export async function sendSos(c: Context, transport: SosTransport, b: JsonObject) {
  exactKeys(b, ["alertId", "rideId", "location", "note"]);
  const id = uuid(b["alertId"]),
    rideId = b["rideId"] === null ? null : uuid(b["rideId"]);
  const location = b["location"] === null ? null : point(b["location"]),
    note = b["note"] === null ? null : textValue(b["note"], 0, 500);
  if (note?.includes("\0")) throw invalidInput();
  const existing = one(
    await read(c, "complaints", {
      select: fields,
      id: "eq." + id,
      user_id: "eq." + c.actor.userId,
      kind: "eq.emergency",
      limit: "1",
    }),
  );
  if (existing) {
    if (
      existing["id"] !== id ||
      existing["user_id"] !== c.actor.userId ||
      existing["kind"] !== "emergency"
    )
      throw upstreamInvalid();
    if (existing["ride_id"] !== rideId)
      throw conflict("Alert ID already used for a different ride.");
    return {
      data: { ...alertDto(existing), whatsapp: "not_retried" },
      status: 200,
    };
  }
  await c.limit("sos", c.actor.userId, 5, 15 * 60_000);
  let ride: JsonObject | null = null;
  if (rideId) {
    ride = one(
      await read(c, "ride_requests", {
        select: "id,rider_id,driver_id,booking_code,status",
        id: "eq." + rideId,
        limit: "1",
      }),
    );
    if (
      !ride ||
      ride["id"] !== rideId ||
      (ride["rider_id"] !== c.actor.userId && ride["driver_id"] !== c.actor.userId)
    )
      throw missing();
  }
  const role = ride
    ? ride["driver_id"] === c.actor.userId
      ? "Driver"
      : "Rider"
    : c.actor.roles.includes("driver")
      ? "Driver"
      : "Rider";
  const position = location
    ? location.lat.toFixed(5) + ", " + location.lng.toFixed(5)
    : "Location unavailable";
  const message = ["SOS button pressed by " + role, position, note ? "Note: " + note : ""]
    .filter(Boolean)
    .join(" · ");
  const result = await c.backend.write(
    "complaints",
    "POST",
    new URLSearchParams({ select: fields }),
    {
      id,
      user_id: c.actor.userId,
      ride_id: rideId,
      kind: "emergency",
      message,
    },
    c.token,
  );
  // Simultaneous duplicate submissions: only the winner sends WhatsApp.
  if (result.status === 409) {
    const existing = await sosStatus(c, id);
    if (existing.rideId !== rideId) throw conflict();
    return { data: { ...existing, whatsapp: "not_retried" }, status: 200 };
  }
  if (result.status < 200 || result.status >= 300) {
    // Reuse the normal sanitized backend mutation behavior.
    ensureReply(result, true);
  }
  const saved = requireRow(rows(result.data), "id", id);
  if (
    saved["user_id"] !== c.actor.userId ||
    saved["kind"] !== "emergency" ||
    saved["ride_id"] !== rideId
  )
    throw upstreamInvalid();
  // Persist emergency first. Notification is best effort, and not a promise of rescue.
  let whatsapp: Delivery = "failed";
  try {
    whatsapp = await transport(
      [
        "PINK WHEEL SOS ALERT",
        role +
          ": " +
          c.actor.profile.fullName +
          (c.actor.profile.phone ? " (" + c.actor.profile.phone + ")" : ""),
        ride
          ? "Ride: " + dbString(ride["booking_code"]) + " (" + dbString(ride["status"]) + ")"
          : "Ride: none linked",
        location
          ? "Location: https://maps.google.com/?q=" + location.lat + "," + location.lng
          : "Location: unavailable",
        note ? "Note: " + note : "",
        "Alert ID: " + id,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  } catch {
    /* saved alert remains successful */
  }
  return { data: { ...alertDto(saved), whatsapp }, status: 201 };
}
