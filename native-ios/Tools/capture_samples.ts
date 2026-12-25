/** Capture synthetic successful responses from the existing loopback Postman workflow.
 * No environment credentials; start a fresh fixture, always close it. */
import { readFileSync, writeFileSync } from "node:fs";
import { startFixture } from "../../tests/fixtures/api-v1-fixture.ts";
type Step = {
  name: string;
  request: {
    url: string;
    method: string;
    header: { key: string; value: string }[];
    body?: { raw: string };
  };
};
const collection = JSON.parse(
  readFileSync(new URL("../../docs/api-v1.postman_collection.json", import.meta.url), "utf8"),
) as { item: { item: Step[] }[] };
const spec = JSON.parse(
  readFileSync(new URL("../../docs/api-v1.openapi.json", import.meta.url), "utf8"),
) as {
  paths: Record<
    string,
    Record<string, { operationId: string; responses: Record<string, unknown> }>
  >;
};
const operations = new Set(
  Object.values(spec.paths)
    .flatMap((p) => Object.values(p))
    .filter((o) => Object.keys(o.responses).some((s) => s.startsWith("2")))
    .map((o) => o.operationId),
);
const samples: Record<string, unknown> = {};
const f = await startFixture();
try {
  for (const step of collection.item.flatMap((folder) => folder.item)) {
    const u = new URL(step.request.url);
    if (u.origin !== "http://127.0.0.1:8787" || !u.pathname.startsWith("/api/v1/"))
      throw new Error("Non-fixture target");
    const response = await fetch(f.baseUrl + u.pathname.slice("/api/v1".length), {
      method: step.request.method,
      headers: Object.fromEntries(step.request.header.map((h) => [h.key, h.value])),
      ...(step.request.body ? { body: step.request.body.raw } : {}),
      redirect: "error",
    });
    const value = await response.json();
    const op = step.name.split(" — ")[0]!;
    if (response.ok && operations.has(op) && !(op in samples)) samples[op] = value;
  }
  if (Object.keys(samples).length !== operations.size)
    throw new Error(
      "Missing samples: " + [...operations].filter((o) => !(o in samples)).join(", "),
    );
  writeFileSync(
    new URL("../Tests/Samples.json", import.meta.url),
    JSON.stringify(samples, null, 2) + "\n",
  );
  console.log("Captured", operations.size, "successful synthetic response envelopes");
} finally {
  await f.close();
}
