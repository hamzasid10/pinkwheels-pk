import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { request } from "node:http";
import { startFixture, ids, token } from "./fixtures/api-v1-fixture.ts";

type Script = { listen: string; script: { exec: string[]; type: string } };
type Item = {
  name: string;
  request: {
    method: string;
    url: string;
    header: { key: string; value: string }[];
    body?: { raw: string };
    auth: { type: string };
  };
  event: Script[];
};
type Collection = {
  info: { schema: string };
  event: Script[];
  item: { name: string; item: Item[] }[];
};
const collection = JSON.parse(
  readFileSync(new URL("../docs/api-v1.postman_collection.json", import.meta.url), "utf8"),
) as Collection;
type Schema = {
  $ref?: string;
  type?: string;
  nullable?: boolean;
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean;
  items?: Schema;
  format?: string;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
};
type ResponseSchema = { $ref?: string; content?: { "application/json"?: { schema: Schema } } };
type Operation = { operationId: string; responses: Record<string, ResponseSchema> };
const spec = JSON.parse(
  readFileSync(new URL("../docs/api-v1.openapi.json", import.meta.url), "utf8"),
) as {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema>; responses: Record<string, ResponseSchema> };
};
// Validate the response-schema subset actually used by this contract, not a general OpenAPI parser.
// Fail closed for missing schema/reference/type. Full document is checked separately by Swagger Parser.
function validateValue(schema: Schema, value: unknown, at: string) {
  if (schema.$ref) {
    const resolved = spec.components.schemas[schema.$ref.replace("#/components/schemas/", "")];
    assert.ok(resolved, at + " unresolved schema");
    validateValue(resolved, value, at);
    return;
  }
  if (value === null && schema.nullable) return;
  if (schema.enum) assert.ok(schema.enum.includes(value), at + " enum");
  if (schema.type === "object") {
    assert.ok(value !== null && typeof value === "object" && !Array.isArray(value), at + " object");
    const o = value as Record<string, unknown>;
    for (const k of schema.required ?? []) assert.ok(Object.hasOwn(o, k), at + " missing " + k);
    for (const [k, v] of Object.entries(o)) {
      const prop = schema.properties?.[k];
      if (prop) validateValue(prop, v, at + "." + k);
      else assert.notEqual(schema.additionalProperties, false, at + " extra " + k);
    }
  } else if (schema.type === "array") {
    assert.ok(Array.isArray(value), at + " array");
    assert.ok(schema.items, at + " missing item schema");
    if (schema.minItems !== undefined) assert.ok(value.length >= schema.minItems, at + " minItems");
    if (schema.maxItems !== undefined) assert.ok(value.length <= schema.maxItems, at + " maxItems");
    for (const [i, v] of value.entries()) validateValue(schema.items, v, at + "[" + i + "]");
  } else if (schema.type === "number" || schema.type === "integer") {
    assert.ok(typeof value === "number" && Number.isFinite(value), at + " number");
    if (schema.type === "integer") assert.ok(Number.isInteger(value), at + " integer");
    if (schema.minimum !== undefined) assert.ok(value >= schema.minimum, at + " minimum");
    if (schema.maximum !== undefined) assert.ok(value <= schema.maximum, at + " maximum");
  } else if (schema.type === "string") {
    assert.equal(typeof value, "string", at + " string");
    const v = value as string;
    if (schema.minLength !== undefined) assert.ok(v.length >= schema.minLength, at + " minLength");
    if (schema.maxLength !== undefined) assert.ok(v.length <= schema.maxLength, at + " maxLength");
    if (schema.pattern) assert.match(v, new RegExp(schema.pattern), at + " pattern");
    if (schema.format === "uuid")
      assert.match(
        v,
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
        at + " UUID",
      );
    if (schema.format === "date-time") assert.ok(Number.isFinite(Date.parse(v)), at + " date-time");
    if (schema.format === "date") assert.match(v, /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, at + " date");
  } else if (schema.type === "boolean") assert.equal(typeof value, "boolean", at + " boolean");
  else assert.fail(at + " unsupported/missing schema type");
}
function validateResponse(i: Item, status: number, body: unknown) {
  const operationId = i.name.split(" — ")[0]!;
  const op = Object.values(spec.paths)
    .flatMap((x) => Object.values(x))
    .find((x) => x.operationId === operationId)!;
  let definition = op.responses[String(status)];
  assert.ok(definition, i.name + " undocumented status");
  if (definition.$ref)
    definition = spec.components.responses[definition.$ref.replace("#/components/responses/", "")]!;
  const schema = definition.content?.["application/json"]?.schema;
  assert.ok(schema, i.name + " missing response schema");
  validateValue(schema, body, i.name);
}
const items = collection.item.flatMap((f) => f.item);
const guard = collection.event.find((e) => e.listen === "prerequest")!.script.exec.join("\n");

test("collection declares Postman v2.1, covers every OpenAPI method and stays loopback-only", () => {
  assert.equal(
    collection.info.schema,
    "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  );
  const operations = new Map<string, { path: string; method: string }>();
  for (const [path, op] of Object.entries(spec.paths))
    for (const [method, o] of Object.entries(op))
      operations.set(o.operationId, { path, method: method.toUpperCase() });
  const seen = new Set<string>();
  for (const i of items) {
    const id = i.name.split(" — ")[0]!;
    const op = operations.get(id);
    assert.ok(op, id);
    seen.add(id);
    assert.equal(i.request.method, op.method);
    assert.equal(i.request.auth.type, "noauth");
    const url = new URL(i.request.url);
    assert.equal(url.origin, "http://127.0.0.1:8787");
    const path = url.pathname
      .replace(/^\/api\/v1/, "")
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "{id}");
    assert.equal(path, op.path, id);
    assert.ok(i.event.some((e) => e.listen === "test"));
    for (const h of i.request.header) {
      if (h.key === "Authorization") assert.match(h.value, /^Bearer fixture\.[a-z]+\.only$/);
    }
    if (i.request.body) JSON.parse(i.request.body.raw);
  }
  assert.equal(seen.size, operations.size);
  assert.equal(operations.size, 65);
});
test("Postman pre-request guard blocks non-local or modified target before sending", () => {
  for (const url of [
    "https://example.test/api/v1/health",
    "http://localhost:8787/api/v1/health",
    "http://127.0.0.1:8787@example.test/api/v1/health",
    "http://127.0.0.1:8787/api/v1/health?redirect=1",
    "http://127.0.0.1:8787/api/v1/health#x",
  ]) {
    let skipped = false;
    assert.throws(() =>
      runInNewContext(
        guard,
        {
          pm: {
            request: { url: { toString: () => url } },
            execution: {
              skipRequest: () => {
                skipped = true;
              },
            },
          },
        },
        { timeout: 1000 },
      ),
    );
    assert.equal(skipped, true, url);
  }
  let skipped = false;
  runInNewContext(
    guard,
    {
      pm: {
        request: { url: { toString: () => items[0]!.request.url } },
        execution: {
          skipRequest: () => {
            skipped = true;
          },
        },
      },
    },
    { timeout: 1000 },
  );
  assert.equal(skipped, false);
});
test("whole Postman workflow through actual HTTP handler, fake upstreams and collection test scripts", async () => {
  const fixture = await startFixture();
  let assertions = 0;
  try {
    for (const i of items) {
      // The Postman script sees the original fixed URL; the Node runner uses
      // an ephemeral loopback port to prevent test interference.
      runInNewContext(
        guard,
        {
          pm: {
            request: { url: { toString: () => i.request.url } },
            execution: { skipRequest: () => assert.fail("unexpected skip") },
          },
        },
        { timeout: 1000 },
      );
      const u = fixture.baseUrl + new URL(i.request.url).pathname.slice("/api/v1".length);
      const res = await fetch(u, {
        method: i.request.method,
        headers: Object.fromEntries(i.request.header.map((h) => [h.key, h.value])),
        redirect: "error",
        ...(i.request.body ? { body: i.request.body.raw } : {}),
      });
      const body = await res.json();
      try {
        validateResponse(i, res.status, body);
        for (const e of i.event.filter((e) => e.listen === "test")) {
          const pm = {
            test: (name: string, fn: () => void) => {
              try {
                fn();
                assertions++;
              } catch (error) {
                throw Error(name + " failed: " + String(error));
              }
            },
            response: {
              code: res.status,
              headers: { get: (k: string) => res.headers.get(k) },
              json: () => body,
            },
          };
          runInNewContext(e.script.exec.join("\n"), { pm }, { timeout: 1000 });
        }
      } catch (error) {
        throw Error(
          i.name + " returned " + res.status + " " + JSON.stringify(body) + "; " + String(error),
        );
      }
    }
    const ride = fixture.table["ride_requests"]!.find((x) => x["id"] === ids.ride)!;
    assert.equal(ride["status"], "completed");
    assert.equal(ride["fare"], 700);
    assert.equal(fixture.table["ride_requests"]!.filter((x) => x["id"] === ids.ride).length, 1);
    assert.equal(
      fixture.table["pool_routes"]!.find((r) => r["id"] === ids.pool)?.["status"],
      "completed",
    );
    assert.equal(
      fixture.table["pool_seat_requests"]!.find((r) => r["id"] === ids.seat)?.["request_status"],
      "completed",
    );
    assert.equal(fixture.table["ratings"]!.length, 1);
    assert.equal(fixture.table["pool_ratings"]!.length, 1);
    assert.deepEqual(fixture.sends, [{ saved: true }]);
    assert.equal(fixture.table["complaints"]!.length, 1);
    assert.ok(fixture.calls.some((c) => c.kind === "maps"));
    assert.ok(fixture.calls.some((c) => c.kind === "sos"));
    assert.ok(assertions >= items.length * 2);
    console.log(
      "Fixture workflow:",
      items.length,
      "HTTP requests,",
      assertions,
      "Postman-script assertions; 3 simulated provider types.",
    );
  } finally {
    await fixture.close();
  }
});
test("HTTP boundary rejects wrong methods, foreign Origin, query injection, unsafe body and path traversal", async () => {
  const f = await startFixture();
  try {
    const h = { Authorization: "Bearer " + token("rider") };
    const cases: { path: string; init: RequestInit; status: number }[] = [
      { path: "/me", init: { method: "POST", headers: h }, status: 405 },
      { path: "/me", init: { headers: { ...h, Origin: "https://example.test" } }, status: 403 },
      { path: "/me?select=*", init: { headers: h }, status: 400 },
      { path: "/rides/" + ids.ride + "/%2e%2e/unknown", init: { headers: h }, status: 404 },
      {
        path: "/rides",
        init: { method: "POST", headers: { ...h, "Content-Type": "text/plain" }, body: "{}" },
        status: 415,
      },
      {
        path: "/rides",
        init: {
          method: "POST",
          headers: { ...h, "Content-Type": "application/json" },
          body: "{" + '"x":"' + "x".repeat(9000) + '"}',
        },
        status: 413,
      },
      {
        path: "/rides",
        init: { method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: "[" },
        status: 400,
      },
    ];
    for (const c of cases) {
      const r = await fetch(f.baseUrl + c.path, { ...c.init, redirect: "error" });
      assert.equal(r.status, c.status, c.path + " " + c.status);
      assert.equal(r.headers.get("Cache-Control"), "no-store");
      const body = await r.json();
      assert.ok(body.error);
    }
    assert.ok(
      f.calls.every((c) => c.method === "GET"),
      "invalid requests must not write",
    );
    const foreign = await new Promise<number>((resolve, reject) => {
      const req = request(f.baseUrl + "/health", { headers: { Host: "example.test" } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(foreign, 400);
  } finally {
    await f.close();
  }
});
