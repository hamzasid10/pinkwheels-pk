import type { JsonObject } from "./backend.server.ts";
import { invalidInput, forbidden, upstreamInvalid } from "./errors.ts";
import { exactKeys, emailValue } from "./validation.ts";
import {
  ACTIVE,
  ASSIGNED,
  type Context,
  bool,
  change,
  conflict,
  dbBool,
  dbId,
  dbString,
  missing,
  nullableString,
  numberValue,
  one,
  own,
  phoneValue,
  pkDate,
  point,
  read,
  textValue,
  uuid,
  vehicle,
} from "./ride-types.ts";

const driverFields =
  "user_id,status,online,current_mode,licence_expiry,full_name,phone,email,city,home_address,emergency_contact_name,emergency_contact_phone,licence_category,admin_note,cnic,licence_no,date_of_birth,gender,guardian_name,terms_accepted_at";
const vehicleFields = "id,driver_id,kind,make,model,make_model,model_year,color,reg_no";
const editable = ["incomplete", "rejected", "info_requested"];
const requiredDocs = [
  "cnic_front",
  "cnic_back",
  "selfie",
  "licence_front",
  "registration",
  "vehicle_front",
  "vehicle_back",
];

export async function ownDriver(c: Context, stateOnly = false) {
  const d = one(
    await read(c, "drivers", {
      select: stateOnly ? "user_id,status,online,current_mode,licence_expiry" : driverFields,
      user_id: `eq.${c.actor.userId}`,
      limit: "1",
    }),
  );
  if (d && d["user_id"] !== c.actor.userId) throw upstreamInvalid();
  return d;
}
function status(d: JsonObject) {
  const s = dbString(d["status"]);
  if (!["incomplete", "pending", "approved", "rejected", "suspended", "info_requested"].includes(s))
    throw upstreamInvalid();
  return s;
}
function driverMode(d: JsonObject) {
  const mode = dbString(d["current_mode"]);
  if (mode !== "driver" && mode !== "passenger") throw upstreamInvalid();
  return mode;
}
function approved(c: Context, d: JsonObject) {
  if (status(d) !== "approved") throw forbidden();
  const expiry = nullableString(d["licence_expiry"]);
  if (expiry !== null && expiry < pkDate(c.now()).ride_date)
    throw conflict("Your driving licence has expired.");
}
export async function eligibleDriver(c: Context) {
  const d = await ownDriver(c, true);
  if (!d) throw forbidden();
  approved(c, d);
  if (!dbBool(d["online"]) || driverMode(d) !== "driver" || !c.actor.profile.locationSharing)
    throw forbidden();
  return d;
}
async function vehicles(c: Context) {
  return own(
    await read(c, "vehicles", {
      select: vehicleFields,
      driver_id: `eq.${c.actor.userId}`,
      order: "created_at.asc",
      limit: "50",
    }),
    "driver_id",
    c.actor.userId,
  );
}
async function documents(c: Context) {
  return own(
    await read(c, "driver_documents", {
      select: "id,driver_id,doc_type,verified",
      driver_id: `eq.${c.actor.userId}`,
      limit: "100",
    }),
    "driver_id",
    c.actor.userId,
  );
}
function summarize(d: JsonObject) {
  const cnic = dbString(d["cnic"]);
  return {
    userId: dbId(d["user_id"]),
    status: status(d),
    mode: driverMode(d),
    online: dbBool(d["online"]),
    fullName: dbString(d["full_name"]),
    phone: dbString(d["phone"]),
    email: dbString(d["email"]),
    city: dbString(d["city"]),
    homeAddress: nullableString(d["home_address"]),
    emergencyContactName: nullableString(d["emergency_contact_name"]),
    emergencyContactPhone: nullableString(d["emergency_contact_phone"]),
    licenceExpiry: nullableString(d["licence_expiry"]),
    licenceCategory: nullableString(d["licence_category"]),
    cnicMasked: cnic ? "•••••-" + cnic.slice(-4) : null,
    hasLicence: !!dbString(d["licence_no"]),
    adminNote: nullableString(d["admin_note"]),
  };
}
function vehicleDto(v: JsonObject) {
  return {
    id: dbId(v["id"]),
    kind: dbString(v["kind"]),
    make: nullableString(v["make"]),
    model: nullableString(v["model"]),
    name: dbString(v["make_model"]),
    modelYear: v["model_year"] === null ? null : numberValue(v["model_year"], 1900, 2200, true),
    color: nullableString(v["color"]),
    registration: dbString(v["reg_no"]),
  };
}
export async function driverOverview(c: Context) {
  const d = await ownDriver(c);
  if (!d)
    return {
      application: null,
      vehicles: [],
      documents: [],
      locationSharing: c.actor.profile.locationSharing,
    };
  const [v, docs] = await Promise.all([vehicles(c), documents(c)]);
  return {
    application: summarize(d),
    vehicles: v.map(vehicleDto),
    documents: docs.map((x) => ({
      id: dbId(x["id"]),
      type: dbString(x["doc_type"]),
      verified: dbBool(x["verified"]),
    })),
    locationSharing: c.actor.profile.locationSharing,
  };
}
function validateDate(value: unknown) {
  const s = textValue(value, 10, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw invalidInput();
  const t = new Date(s + "T00:00:00.000Z");
  if (!Number.isFinite(t.getTime()) || t.toISOString().slice(0, 10) !== s) throw invalidInput();
  return s;
}
function driverPhone(value: unknown) {
  const v = phoneValue(value);
  if (!/^(\+92|0)3\d{9}$/.test(v)) throw invalidInput();
  return v;
}
function editableDriver(d: JsonObject) {
  if (!editable.includes(status(d)))
    throw conflict("Your application is locked for review. Contact support for changes.");
}
async function patchDriver(
  c: Context,
  d: JsonObject,
  patch: JsonObject,
  extra: Record<string, string> = {},
) {
  const result = one(
    await change(
      c,
      "drivers",
      "PATCH",
      {
        select: driverFields,
        user_id: `eq.${c.actor.userId}`,
        status: `eq.${status(d)}`,
        ...extra,
      },
      patch,
    ),
  );
  if (!result) throw conflict();
  if (result["user_id"] !== c.actor.userId) throw upstreamInvalid();
  return result;
}
export async function registerDriver(c: Context, b: JsonObject) {
  exactKeys(b, [
    "fullName",
    "guardianName",
    "dateOfBirth",
    "gender",
    "phone",
    "email",
    "homeAddress",
    "city",
    "emergencyContactName",
    "emergencyContactPhone",
    "cnic",
    "licenceNo",
    "licenceExpiry",
    "licenceCategory",
  ]);
  if (b["gender"] !== "female") throw invalidInput();
  const dob = validateDate(b["dateOfBirth"]),
    today = pkDate(c.now()).ride_date;
  const [y, m, d] = dob.split("-").map(Number),
    [ny, nm, nd] = today.split("-").map(Number);
  const age =
    (ny ?? 0) -
    (y ?? 0) -
    ((nm ?? 0) < (m ?? 0) || ((nm ?? 0) === (m ?? 0) && (nd ?? 0) < (d ?? 0)) ? 1 : 0);
  if (age < 18 || age >= 80) throw invalidInput();
  const expiry = validateDate(b["licenceExpiry"]);
  if (expiry < today) throw invalidInput();
  const cnic = textValue(b["cnic"], 13, 15);
  if (!/^\d{5}-?\d{7}-?\d$/.test(cnic)) throw invalidInput();
  const ecName = textValue(b["emergencyContactName"], 2, 100),
    ecPhone = driverPhone(b["emergencyContactPhone"]);
  const patch = {
    full_name: textValue(b["fullName"], 3, 100),
    guardian_name: b["guardianName"] === null ? null : textValue(b["guardianName"], 0, 100),
    date_of_birth: dob,
    gender: "female",
    phone: driverPhone(b["phone"]),
    email: emailValue(b["email"]),
    home_address: textValue(b["homeAddress"], 5, 300),
    city: textValue(b["city"], 2, 60),
    emergency_contact_name: ecName,
    emergency_contact_phone: ecPhone,
    emergency_contact: `${ecName} — ${ecPhone}`,
    cnic,
    licence_no: textValue(b["licenceNo"], 4, 40),
    licence_expiry: expiry,
    licence_category: textValue(b["licenceCategory"], 1, 40),
  };
  const old = await ownDriver(c);
  if (old) {
    editableDriver(old);
    return summarize(await patchDriver(c, old, patch));
  }
  const result = one(
    await change(
      c,
      "drivers",
      "POST",
      { select: driverFields },
      {
        ...patch,
        user_id: c.actor.userId,
        status: "incomplete",
        online: false,
        current_mode: "passenger",
      },
    ),
  );
  if (!result || result["user_id"] !== c.actor.userId || status(result) !== "incomplete")
    throw upstreamInvalid();
  return summarize(result);
}
export async function saveVehicle(c: Context, b: JsonObject) {
  exactKeys(b, ["vehicleId", "kind", "make", "model", "modelYear", "color", "registration"]);
  const id = uuid(b["vehicleId"]),
    d = await ownDriver(c);
  if (!d) throw missing();
  editableDriver(d);
  const make = textValue(b["make"], 2, 40),
    model = textValue(b["model"], 1, 40),
    reg = textValue(b["registration"], 3, 20).toUpperCase();
  if (!/^[A-Z]{2,4}[- ]?\d{1,4}([- ]?\d{2,4})?$/.test(reg)) throw invalidInput();
  const patch = {
    kind: vehicle(b["kind"]),
    make,
    model,
    make_model: `${make} ${model}`,
    model_year: numberValue(b["modelYear"], 1990, c.now().getUTCFullYear() + 1, true),
    color: textValue(b["color"], 2, 30),
    reg_no: reg,
  };
  const current = one(
    await read(c, "vehicles", {
      select: "id,driver_id",
      id: `eq.${id}`,
      driver_id: `eq.${c.actor.userId}`,
      limit: "1",
    }),
  );
  if (current && current["driver_id"] !== c.actor.userId) throw upstreamInvalid();
  // Existing schema has no atomic driver-status/vehicle update RPC; precheck and retain RLS.
  const result = one(
    await change(
      c,
      "vehicles",
      current ? "PATCH" : "POST",
      {
        select: vehicleFields,
        ...(current ? { id: `eq.${id}`, driver_id: `eq.${c.actor.userId}` } : {}),
      },
      current ? patch : { ...patch, id, driver_id: c.actor.userId },
    ),
  );
  if (!result || result["id"] !== id || result["driver_id"] !== c.actor.userId) throw conflict();
  return vehicleDto(result);
}
export async function submitDriver(c: Context, b: JsonObject) {
  exactKeys(b, ["correct", "terms", "background", "guidelines"]);
  if (!["correct", "terms", "background", "guidelines"].every((k) => b[k] === true))
    throw invalidInput();
  const d = await ownDriver(c);
  if (!d) throw missing();
  editableDriver(d);
  const required = [
    "full_name",
    "phone",
    "email",
    "cnic",
    "licence_no",
    "licence_expiry",
    "licence_category",
    "date_of_birth",
    "home_address",
    "emergency_contact_name",
    "emergency_contact_phone",
    "city",
  ];
  if (
    required.some((k) => typeof d[k] !== "string" || !String(d[k]).trim()) ||
    d["gender"] !== "female" ||
    String(d["licence_expiry"]) < pkDate(c.now()).ride_date
  )
    throw conflict("Complete valid application information before submitting.");
  const [vs, docs] = await Promise.all([vehicles(c), documents(c)]);
  if (
    !vs.some((v) => typeof v["reg_no"] === "string" && v["reg_no"].trim()) ||
    requiredDocs.some((k) => !docs.some((x) => x["doc_type"] === k))
  )
    throw conflict(
      "Complete vehicle information and upload required documents using the existing onboarding flow.",
    );
  const result = await patchDriver(c, d, {
    status: "pending",
    terms_accepted_at: c.now().toISOString(),
  });
  if (status(result) !== "pending") throw conflict();
  return summarize(result);
}
async function activeRide(c: Context, side: "rider_id" | "driver_id") {
  return (
    await read(c, "ride_requests", {
      select: `id,${side},status`,
      [side]: `eq.${c.actor.userId}`,
      status: `in.(${(side === "rider_id" ? ACTIVE : ASSIGNED).join(",")})`,
      limit: "1",
    })
  ).some((r) => {
    if (r[side] !== c.actor.userId) throw upstreamInvalid();
    return true;
  });
}
async function activePool(c: Context) {
  return (
    await read(c, "pool_routes", {
      select: "id,driver_id",
      driver_id: `eq.${c.actor.userId}`,
      status: "eq.started",
      limit: "1",
    })
  ).some((r) => {
    if (r["driver_id"] !== c.actor.userId) throw upstreamInvalid();
    return true;
  });
}
export async function setMode(c: Context, b: JsonObject) {
  exactKeys(b, ["mode"]);
  const mode = b["mode"];
  if (mode !== "driver" && mode !== "passenger") throw invalidInput();
  const d = await ownDriver(c);
  if (!d) throw missing();
  if (mode === "driver") {
    approved(c, d);
    if (await activeRide(c, "rider_id"))
      throw conflict("Finish or cancel the passenger ride before switching modes.");
  } else if ((await activeRide(c, "driver_id")) || (await activePool(c)))
    throw conflict("Complete your current trip before switching modes.");
  const r = await patchDriver(c, d, {
    current_mode: mode,
    ...(mode === "passenger" ? { online: false } : {}),
  });
  if (driverMode(r) !== mode) throw conflict();
  return summarize(r);
}
export async function availability(c: Context, b: JsonObject) {
  exactKeys(b, ["online"]);
  const online = bool(b["online"]),
    d = await ownDriver(c);
  if (!d) throw missing();
  if (online) {
    approved(c, d);
    if (driverMode(d) !== "driver" || !c.actor.profile.locationSharing)
      throw conflict("Enable Driver Mode and consent to location sharing first.");
    if (!(await vehicles(c)).some((v) => typeof v["reg_no"] === "string" && v["reg_no"].trim()))
      throw conflict("Register a vehicle first.");
    if (await activeRide(c, "rider_id"))
      throw conflict("Finish or cancel your passenger ride first.");
  }
  const r = await patchDriver(c, d, { online }, online ? { current_mode: "eq.driver" } : {});
  if (dbBool(r["online"]) !== online) throw conflict();
  return summarize(r);
}
export async function consent(c: Context, b: JsonObject) {
  exactKeys(b, ["enabled"]);
  const enabled = bool(b["enabled"]),
    d = await ownDriver(c);
  if (!d) throw missing();
  if (enabled) approved(c, d);
  const p = one(
    await change(
      c,
      "profiles",
      "PATCH",
      { select: "id,location_sharing", id: `eq.${c.actor.userId}` },
      { location_sharing: enabled },
    ),
  );
  if (!p || p["id"] !== c.actor.userId || dbBool(p["location_sharing"]) !== enabled)
    throw conflict();
  // Turn consent off first: the DB stops accepting GPS writes even if offline update fails.
  if (!enabled && dbBool(d["online"])) await patchDriver(c, d, { online: false });
  return { locationSharing: enabled };
}
export async function sendLocation(c: Context, b: JsonObject) {
  exactKeys(b, ["lat", "lng", "heading"]);
  const p = point({ lat: b["lat"], lng: b["lng"] }),
    heading = b["heading"] === null ? null : numberValue(b["heading"], 0, 359.999999);
  await eligibleDriver(c);
  const updatedAt = c.now().toISOString();
  const r = one(
    await change(
      c,
      "driver_locations",
      "POST",
      { select: "driver_id,updated_at", on_conflict: "driver_id" },
      { driver_id: c.actor.userId, ...p, heading, updated_at: updatedAt },
      true,
    ),
  );
  if (!r || r["driver_id"] !== c.actor.userId) throw upstreamInvalid();
  return { updatedAt: dbString(r["updated_at"]) };
}
