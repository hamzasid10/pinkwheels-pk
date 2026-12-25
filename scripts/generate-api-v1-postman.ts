/** Generate the local-fixture-only Postman collection from the OpenAPI operation names. */
import { readFileSync, writeFileSync } from "node:fs";
import { ids, pickup, dropoff, token } from "../tests/fixtures/api-v1-fixture.ts";
type Step = {
  op: string;
  actor?: string;
  id?: string;
  body?: unknown;
  status?: number;
  label?: string;
  checks?: string[];
};
const point = { pickup, dropoff, vehicle: "car" };
const book = { rideId: ids.ride, ...point, expectedRecommendedFare: 750, proposedFare: 700 };
const pool = {
  routeId: ids.pool,
  vehicleId: ids.vehicle,
  pickup,
  dropoff,
  departureDate: "2030-01-01",
  departureTime: "13:00",
  flexibleMinutes: 10,
  totalSeats: 3,
  pricePerSeat: 300,
  maxRouteDeviationKm: 2,
  notes: null,
};
const seats = {
  seatId: ids.seat,
  pickup,
  dropoff,
  seats: 2,
  emergencyPhone: "+923000000000",
  expectedFare: 600,
};
const sos = { alertId: ids.alert, rideId: ids.ride, location: pickup, note: "Fixture alert only" };
const folders: { name: string; steps: Step[] }[] = [
  {
    name: "01 — Auth and account",
    steps: [
      { op: "health", checks: ["data.status === 'ok'"] },
      { op: "getMe", status: 401, label: "Unauthenticated denied" },
      { op: "getMe", actor: "invalid", status: 401, label: "Invalid token denied" },
      {
        op: "login",
        body: { email: "rider@example.test", password: "fixture-password-only" },
        checks: ["data.accessToken === 'fixture.rider.only'", "!('provider_token' in data)"],
      },
      {
        op: "signup",
        body: {
          email: "new@example.test",
          password: "fixture-password-only",
          fullName: "Fixture account",
          phone: "+923000000000",
          role: "rider",
        },
        status: 202,
      },
      { op: "requestOtp", body: { email: "rider@example.test", purpose: "signin" }, status: 202 },
      { op: "verifyOtp", body: { email: "rider@example.test", purpose: "signin", code: "123456" } },
      { op: "refreshSession", body: { refreshToken: "fixture-refresh-rider" } },
      {
        op: "getMe",
        actor: "rider",
        checks: [
          "data.userId === '" + ids.rider + "'",
          "data.roles.includes('rider')",
          "!data.roles.includes('admin')",
        ],
      },
      {
        op: "editOwnProfile",
        actor: "rider",
        body: { fullName: "Fixture Rider", phone: "+923000000000", city: "Lahore" },
      },
    ],
  },
  {
    name: "02 — Driver onboarding and availability",
    steps: [
      {
        op: "registerDriver",
        actor: "applicant",
        body: {
          fullName: "Fixture Applicant",
          guardianName: null,
          dateOfBirth: "1990-01-01",
          gender: "female",
          phone: "+923000000000",
          email: "applicant@example.test",
          homeAddress: "Fixture address",
          city: "Lahore",
          emergencyContactName: "Fixture contact",
          emergencyContactPhone: "+923000000000",
          cnic: "0000000000000",
          licenceNo: "TEST-LICENCE",
          licenceExpiry: "2035-12-31",
          licenceCategory: "Car",
        },
        checks: [
          "data.status === 'incomplete'",
          "data.cnicMasked.endsWith('0000')",
          "!('cnic' in data)",
        ],
      },
      {
        op: "saveVehicle",
        actor: "applicant",
        body: {
          vehicleId: ids.applicantVehicle,
          kind: "car",
          make: "Example",
          model: "Car",
          modelYear: 2025,
          color: "Pink",
          registration: "TEST-123",
        },
      },
      {
        op: "submitDriver",
        actor: "applicant",
        body: { correct: true, terms: true, background: true, guidelines: true },
        checks: ["data.status === 'pending'"],
      },
      { op: "driverOverview", actor: "driver", checks: ["data.application.status === 'approved'"] },
      { op: "driverMode", actor: "driver", body: { mode: "driver" } },
      { op: "locationConsent", actor: "driver", body: { enabled: true } },
      { op: "driverAvailability", actor: "driver", body: { online: true } },
      {
        op: "uploadDriverLocation",
        actor: "driver",
        body: { ...pickup, heading: 90 },
        checks: ["typeof data.updatedAt === 'string'"],
      },
    ],
  },
  {
    name: "03 — Maps, fare and negotiated ride",
    steps: [
      {
        op: "autocomplete",
        actor: "rider",
        body: { input: "Fixture Lahore", sessionToken: ids.session, near: pickup },
      },
      {
        op: "placeDetails",
        actor: "rider",
        body: { placeId: "fixture-place", sessionToken: ids.session },
      },
      { op: "reverseGeocode", actor: "rider", body: pickup },
      { op: "computeRoute", actor: "rider", body: point, checks: ["data.distanceKm === 10"] },
      { op: "nearbyDrivers", actor: "rider", body: pickup },
      { op: "getFares", actor: "rider", checks: ["data.currency === 'PKR'"] },
      {
        op: "estimateFare",
        actor: "rider",
        body: point,
        checks: [
          "data.recommendedFare === 750",
          "data.minimumFare === 600",
          "data.maximumFare === 900",
        ],
      },
      {
        op: "createRide",
        actor: "rider",
        body: { ...book, proposedFare: 100 },
        status: 409,
        label: "Out-of-range fare rejected",
      },
      {
        op: "createRide",
        actor: "rider",
        body: { ...book, riderId: ids.stranger },
        status: 400,
        label: "Mass assignment rejected",
      },
      {
        op: "createRide",
        actor: "rider",
        body: book,
        status: 201,
        checks: ["data.id === '" + ids.ride + "'", "!('trip_pin' in data)"],
      },
      { op: "createRide", actor: "rider", body: book, status: 200, label: "Idempotent retry" },
      { op: "riderRideHistory", actor: "rider" },
      { op: "activeRiderRide", actor: "rider", checks: ["data.ride.id === '" + ids.ride + "'"] },
      { op: "getRide", actor: "rider", id: ids.ride },
      { op: "getRide", actor: "stranger", id: ids.ride, status: 404, label: "Foreign ride denied" },
      { op: "refreshDispatch", actor: "rider", id: ids.ride },
      { op: "driverDispatch", actor: "driver" },
      { op: "driverOffers", actor: "driver" },
      {
        op: "negotiateOffer",
        actor: "driver",
        id: ids.offer,
        body: { rideId: ids.ride, action: "driver_quote", fare: 750 },
        label: "Driver quote",
      },
      {
        op: "riderOffers",
        actor: "rider",
        id: ids.ride,
        checks: ["data.offers.some(o => o.quoteFare === 750)"],
      },
      {
        op: "negotiateOffer",
        actor: "rider",
        id: ids.offer,
        body: { rideId: ids.ride, action: "rider_counter", fare: 700 },
        label: "Rider counter",
      },
      {
        op: "negotiateOffer",
        actor: "driver",
        id: ids.offer,
        body: { rideId: ids.ride, action: "driver_accept_counter", fare: 700 },
        label: "Driver accepts",
      },
      { op: "driverRideHistory", actor: "driver" },
      { op: "activeDriverRide", actor: "driver", checks: ["data.ride.fare === 700"] },
      {
        op: "getRiderPin",
        actor: "driver",
        id: ids.ride,
        status: 404,
        label: "Driver cannot read rider PIN",
      },
      { op: "getRiderPin", actor: "rider", id: ids.ride, checks: ["data.pin === '0123'"] },
      { op: "trackRide", actor: "rider", id: ids.ride, checks: ["data.location.lat === 31.52"] },
      {
        op: "driverRideStatus",
        actor: "driver",
        id: ids.ride,
        body: { action: "arriving" },
        label: "Arriving",
      },
      {
        op: "driverRideStatus",
        actor: "driver",
        id: ids.ride,
        body: { action: "arrived" },
        label: "Arrived",
      },
      {
        op: "startRide",
        actor: "driver",
        id: ids.ride,
        body: { pin: "9999" },
        status: 409,
        label: "Incorrect PIN denied",
      },
      {
        op: "startRide",
        actor: "driver",
        id: ids.ride,
        body: { pin: "0123" },
        checks: ["data.status === 'in_progress'"],
      },
      {
        op: "driverRideStatus",
        actor: "driver",
        id: ids.ride,
        body: { action: "complete" },
        label: "Complete ride",
        checks: ["data.status === 'completed'"],
      },
      {
        op: "trackRide",
        actor: "rider",
        id: ids.ride,
        label: "Tracking ends",
        checks: ["data.location === null"],
      },
      {
        op: "rateRide",
        actor: "rider",
        id: ids.ride,
        body: { stars: 5, comment: "Fixture review" },
        status: 201,
      },
      { op: "myRideRating", actor: "rider", id: ids.ride, checks: ["data.rating.stars === 5"] },
      {
        op: "createRide",
        actor: "rider",
        body: { ...book, rideId: ids.cancelRide },
        status: 201,
        label: "Second ride",
      },
      {
        op: "cancelRide",
        actor: "rider",
        id: ids.cancelRide,
        checks: ["data.status === 'cancelled'"],
      },
      {
        op: "respondLegacyOffer",
        actor: "driver",
        id: ids.legacyOffer,
        body: { rideId: ids.legacyRide, accept: false },
        label: "Decline legacy fixture offer",
      },
    ],
  },
  {
    name: "04 — Pink Pool and earnings",
    steps: [
      { op: "createPoolRoute", actor: "driver", body: pool, status: 201 },
      {
        op: "listPoolRoutes",
        actor: "rider",
        checks: ["data.routes.some(r => r.id === '" + ids.pool + "')"],
      },
      {
        op: "searchPoolRoutes",
        actor: "rider",
        body: { pickup, dropoff, departureDate: "2030-01-01", seats: 2 },
        checks: ["data.matches.length === 1"],
      },
      { op: "poolDetail", actor: "rider", id: ids.pool },
      {
        op: "editPoolRoute",
        actor: "driver",
        id: ids.pool,
        body: {
          departureDate: "2030-01-01",
          departureTime: "14:00",
          pricePerSeat: 300,
          totalSeats: 3,
        },
      },
      {
        op: "requestPoolSeats",
        actor: "rider",
        id: ids.pool,
        body: { ...seats, seats: 6, expectedFare: 1800 },
        status: 409,
        label: "Overcapacity rejected",
      },
      {
        op: "requestPoolSeats",
        actor: "rider",
        id: ids.pool,
        body: seats,
        status: 201,
        checks: ["data.fare === 600", "data.fareChanged === false", "!('trip_pin' in data)"],
      },
      { op: "myPoolRoutes", actor: "driver" },
      { op: "myPoolSeats", actor: "rider" },
      {
        op: "poolRequests",
        actor: "stranger",
        id: ids.pool,
        status: 404,
        label: "Foreign seat roster denied",
      },
      {
        op: "poolRequests",
        actor: "driver",
        id: ids.pool,
        checks: [
          "data.seats.length === 1",
          "!('trip_pin' in data.seats[0])",
          "!('emergency_contact' in data.seats[0])",
        ],
      },
      {
        op: "respondPoolSeat",
        actor: "rider",
        id: ids.seat,
        body: { action: "accept" },
        status: 403,
        label: "Rider cannot self-approve",
      },
      {
        op: "respondPoolSeat",
        actor: "driver",
        id: ids.seat,
        body: { action: "accept" },
        checks: ["data.status === 'accepted'"],
      },
      { op: "poolSeatPin", actor: "rider", id: ids.seat, checks: ["data.pin === '1234'"] },
      {
        op: "poolStatus",
        actor: "driver",
        id: ids.pool,
        body: { action: "start", pins: [{ seatId: ids.seat, pin: "1234" }] },
        label: "Start",
        checks: ["data.status === 'started'"],
      },
      {
        op: "poolStatus",
        actor: "driver",
        id: ids.pool,
        body: { action: "complete", pins: [] },
        label: "Complete",
        checks: ["data.status === 'completed'"],
      },
      {
        op: "ratePool",
        actor: "rider",
        id: ids.seat,
        body: { stars: 3, comment: "Fixture pool review" },
        status: 201,
      },
      { op: "myPoolRating", actor: "rider", id: ids.seat, checks: ["data.rating.stars === 3"] },
      {
        op: "driverReviews",
        actor: "driver",
        checks: ["data.ratingCount === 2", "data.average === 4"],
      },
      {
        op: "driverEarnings",
        actor: "driver",
        checks: [
          "data.rideEarnings === 700",
          "data.poolEarnings === 600",
          "data.totalEarnings === 1300",
          "data.completedRides === 2",
          "data.isPayoutRecord === false",
        ],
      },
    ],
  },
  {
    name: "05 — Emergency, notifications and logout",
    steps: [
      {
        op: "sendSOS",
        actor: "stranger",
        body: sos,
        status: 404,
        label: "Foreign ride SOS link denied",
      },
      {
        op: "sendSOS",
        actor: "rider",
        body: sos,
        status: 201,
        checks: ["data.saved === true", "data.whatsapp === 'sent'"],
      },
      {
        op: "sendSOS",
        actor: "rider",
        body: sos,
        status: 200,
        label: "Retry does not resend",
        checks: ["data.whatsapp === 'not_retried'"],
      },
      { op: "sosStatus", actor: "rider", id: ids.alert, checks: ["data.saved === true"] },
      {
        op: "sosStatus",
        actor: "stranger",
        id: ids.alert,
        status: 404,
        label: "Foreign SOS denied",
      },
      {
        op: "notificationsFeed",
        actor: "rider",
        checks: [
          "data.mode === 'snapshot'",
          "data.remotePush === false",
          "data.items.some(i => i.kind === 'sos')",
        ],
      },
      {
        op: "notificationCapabilities",
        actor: "rider",
        checks: ["data.remotePush === false", "data.deviceRegistration === false"],
      },
      {
        op: "registerPushDeviceUnavailable",
        actor: "rider",
        status: 503,
        checks: ["error.code === 'PUSH_NOT_CONFIGURED'"],
      },
      {
        op: "unregisterPushDeviceUnavailable",
        actor: "rider",
        id: ids.seat,
        status: 503,
        checks: ["error.code === 'PUSH_NOT_CONFIGURED'"],
      },
      { op: "logout", actor: "rider" },
      { op: "getMe", actor: "rider", status: 401, label: "Mock session invalidated" },
    ],
  },
];
type Op = {
  operationId: string;
  summary: string;
  description?: string;
  security?: unknown[];
  responses: Record<string, unknown>;
  requestBody?: unknown;
};
const spec = JSON.parse(
  readFileSync(new URL("../docs/api-v1.openapi.json", import.meta.url), "utf8"),
) as { paths: Record<string, Record<string, Op>> };
const operations = new Map<string, { path: string; method: string; op: Op }>();
for (const [path, methods] of Object.entries(spec.paths))
  for (const [method, op] of Object.entries(methods))
    operations.set(op.operationId, { path, method: method.toUpperCase(), op });
const covered = new Set<string>();
const items = folders.map((folder) => ({
  name: folder.name,
  item: folder.steps.map((step) => {
    const found = operations.get(step.op);
    if (!found) throw Error("Unknown operation " + step.op);
    covered.add(step.op);
    const { path, method, op } = found;
    if (path.includes("{id}") && !step.id) throw Error("Missing fixture ID " + step.op);
    const status = step.status ?? 200;
    if (!Object.hasOwn(op.responses, String(status)))
      throw Error("Undocumented status " + step.op + " " + status);
    const url = "http://127.0.0.1:8787/api/v1" + path.replace("{id}", step.id ?? "");
    const script = [
      "pm.test('Expected status: " +
        status +
        "', function () { if (pm.response.code !== " +
        status +
        ") throw Error('Unexpected status '+pm.response.code); });",
      "pm.test('JSON, no-store, and correlation ID', function () {",
      "  if (!String(pm.response.headers.get('Content-Type')).includes('application/json')) throw Error('Expected JSON');",
      "  if (pm.response.headers.get('Cache-Control') !== 'no-store') throw Error('Expected no-store');",
      "  const body = pm.response.json();",
      "  if (typeof body.requestId !== 'string' || body.requestId !== pm.response.headers.get('X-Request-Id')) throw Error('Missing request ID');",
      status < 400
        ? "  if (!Object.prototype.hasOwnProperty.call(body, 'data') || body.error) throw Error('Missing data');"
        : "  if (!body.error || typeof body.error.code !== 'string' || Object.prototype.hasOwnProperty.call(body,'data')) throw Error('Missing safe error');",
      "  if (JSON.stringify(body).includes('FIXTURE-PRIVATE-UPSTREAM-ERROR')) throw Error('Leaked upstream details');",
      "});",
      ...(step.checks ?? []).map(
        (expr, i) =>
          "pm.test('Contract check " +
          (i + 1) +
          "', function () { const { data, error } = pm.response.json(); if (!(" +
          expr +
          ")) throw Error('Contract check failed'); });",
      ),
    ];
    return {
      name: step.op + (step.label ? " — " + step.label : ""),
      request: {
        method,
        auth: { type: "noauth" },
        header: [
          { key: "Accept", value: "application/json" },
          ...(step.actor ? [{ key: "Authorization", value: "Bearer " + token(step.actor) }] : []),
          ...(step.body !== undefined ? [{ key: "Content-Type", value: "application/json" }] : []),
        ],
        url,
        description:
          op.summary +
          " — synthetic loopback fixture only." +
          (op.description ? "\n\n" + op.description : ""),
        ...(step.body !== undefined
          ? {
              body: {
                mode: "raw",
                raw: JSON.stringify(step.body, null, 2),
                options: { raw: { language: "json" } },
              },
            }
          : {}),
      },
      event: [{ listen: "test", script: { type: "text/javascript", exec: script } }],
    };
  }),
}));
if (covered.size !== operations.size)
  throw Error(
    "Missing operations: " + [...operations.keys()].filter((x) => !covered.has(x)).join(", "),
  );
const guard = [
  "const url = pm.request.url.toString();",
  "if (!/^http:\\/\\/127\\.0\\.0\\.1:8787\\/api\\/v1\\/[A-Za-z0-9_\\/.-]+$/.test(url)) {",
  "  if (typeof pm.execution.skipRequest === 'function') pm.execution.skipRequest();",
  "  throw Error('This collection is fixture-only. Non-loopback request blocked.');",
  "}",
];
const collection = {
  info: {
    name: "Pink Wheel API v1 — Phase 4 isolated fixture",
    description:
      "All 65 contract operations (including two explicitly disabled remote-push endpoints). Fixed loopback URL, synthetic accounts, no production credentials. Run npm run api:mock in the repository, then run once in listed order; restart the server before rerun. Do not change host or use production credentials. Fixture-only; does not verify live database policies, provider delivery or Lovable deployment.",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  auth: { type: "noauth" },
  event: [{ listen: "prerequest", script: { type: "text/javascript", exec: guard } }],
  item: items,
};
writeFileSync(
  new URL("../docs/api-v1.postman_collection.json", import.meta.url),
  JSON.stringify(collection, null, 2) + "\n",
);
console.log(
  "Generated",
  covered.size,
  "operations,",
  items.reduce((n, f) => n + f.item.length, 0),
  "requests.",
);
