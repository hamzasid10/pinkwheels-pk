import type {
  Backend,
  BackendReply,
  JsonObject,
  ReadTable,
  WriteTable,
  RideRpc,
} from "./backend.server.ts";
import { ApiError, forbidden, invalidInput, unauthorized, upstreamInvalid } from "./errors.ts";
import { exactKeys, isObject, isUuid, stringValue } from "./validation.ts";
import type { LatLng } from "../maps/cities.ts";
import { inServiceArea } from "../maps/cities.ts";

export type Role = "rider" | "driver" | "admin";
export type Actor = {
  userId: string;
  roles: Role[];
  profile: {
    id: string;
    fullName: string;
    phone: string | null;
    city: string | null;
    locationSharing: boolean;
  };
};
export type Vehicle = "car" | "scooty" | "bike";
export type Context = {
  backend: Backend;
  token: string;
  actor: Actor;
  now: () => Date;
  limit: (name: string, identity: string, max: number, windowMs: number) => Promise<void>;
};
export const SEARCH = ["requested", "searching", "offered"];
export const ASSIGNED = [
  "driver_assigned",
  "accepted",
  "driver_arriving",
  "arrived",
  "ride_started",
  "in_progress",
];
export const ACTIVE = [...SEARCH, ...ASSIGNED];
export const TERMINAL = ["completed", "cancelled", "expired"];
export const isOk = (r: BackendReply) => r.status >= 200 && r.status < 300;
export const conflict = (
  message = "The requested action is no longer available. Refresh and try again.",
) => new ApiError(409, "CONFLICT", message);
export const missing = () => new ApiError(404, "NOT_FOUND", "Resource not found.");
export function ensureReply(r: BackendReply, mutation = false) {
  if (isOk(r)) return r.data;
  if (r.status === 401) throw unauthorized();
  if (r.status === 403) throw forbidden();
  if (mutation && [400, 409, 422].includes(r.status)) throw conflict();
  throw upstreamInvalid();
}
export function rows(data: unknown): JsonObject[] {
  if (!Array.isArray(data) || !data.every(isObject)) throw upstreamInvalid();
  return data;
}
export async function read(c: Context, table: ReadTable, params: Record<string, string>) {
  return rows(ensureReply(await c.backend.read(table, new URLSearchParams(params), c.token)));
}
export async function change(
  c: Context,
  table: WriteTable,
  method: "POST" | "PATCH",
  params: Record<string, string>,
  body: JsonObject,
  upsert = false,
) {
  return rows(
    ensureReply(
      await c.backend.write(table, method, new URLSearchParams(params), body, c.token, upsert),
      true,
    ),
  );
}
export async function rpc(c: Context, name: RideRpc, body: JsonObject, mutation = false) {
  return ensureReply(await c.backend.rpc(name, body, c.token), mutation);
}
export function one(items: JsonObject[]): JsonObject | null {
  if (items.length > 1) throw upstreamInvalid();
  return items[0] ?? null;
}
export function requireRow(items: JsonObject[], col: string, id: string) {
  const item = one(items);
  if (!item) throw missing();
  if (item[col] !== id) throw upstreamInvalid();
  return item;
}
export function uuid(value: unknown) {
  if (!isUuid(value)) throw invalidInput();
  return value.toLowerCase();
}
export function vehicle(value: unknown): Vehicle {
  if (value !== "car" && value !== "bike" && value !== "scooty") throw invalidInput();
  return value;
}
export function numberValue(value: unknown, min: number, max: number, integer = false) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    (integer && !Number.isInteger(value))
  )
    throw invalidInput();
  return value;
}
export function textValue(value: unknown, min: number, max: number) {
  const v = stringValue(value, min, max).trim();
  if (
    v.length < min ||
    Array.from(v).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)
  )
    throw invalidInput();
  return v;
}
export function bool(value: unknown) {
  if (typeof value !== "boolean") throw invalidInput();
  return value;
}
export function phoneValue(value: unknown) {
  const v = textValue(value, 8, 20);
  if (!/^\+?[0-9]{8,15}$/.test(v)) throw invalidInput();
  return v;
}
export function point(value: unknown, service = false): LatLng {
  if (!isObject(value)) throw invalidInput();
  exactKeys(value, ["lat", "lng"]);
  const p = { lat: numberValue(value["lat"], -90, 90), lng: numberValue(value["lng"], -180, 180) };
  if (service && !inServiceArea(p))
    throw new ApiError(
      400,
      "OUTSIDE_SERVICE_AREA",
      "Choose a location in Pink Wheel's current service area.",
    );
  return p;
}
export function pair(body: JsonObject, service = true) {
  const pickup = point(body["pickup"], service),
    dropoff = point(body["dropoff"], service);
  if (pickup.lat === dropoff.lat && pickup.lng === dropoff.lng) throw invalidInput();
  return { pickup, dropoff };
}
export function dbNumber(value: unknown, min = -Infinity, max = Infinity) {
  // PostgREST may serialize PostgreSQL numeric as a number or decimal string.
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[-+]?\d+(?:\.\d+)?$/.test(value)
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n) || n < min || n > max) throw upstreamInvalid();
  return n;
}
export function dbString(value: unknown) {
  if (typeof value !== "string") throw upstreamInvalid();
  return value;
}
export function nullableString(value: unknown) {
  return value === null ? null : dbString(value);
}
export function nullableNumber(value: unknown) {
  return value === null ? null : dbNumber(value);
}
export function dbBool(value: unknown) {
  if (typeof value !== "boolean") throw upstreamInvalid();
  return value;
}
export function dbId(value: unknown) {
  if (!isUuid(value)) throw upstreamInvalid();
  return value;
}
export function own(items: JsonObject[], column: string, id: string) {
  if (items.some((r) => r[column] !== id)) throw upstreamInvalid();
  return items;
}
export function pkDate(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const f = (key: string) => parts.find((p) => p.type === key)?.value ?? "";
  return {
    ride_date: `${f("year")}-${f("month")}-${f("day")}`,
    ride_time: `${f("hour")}:${f("minute")}`,
  };
}
