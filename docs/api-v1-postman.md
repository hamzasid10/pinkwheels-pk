# Postman — isolated fixture workflow

[Import the collection](api-v1.postman_collection.json) in Postman (format v2.1).
It covers all 65 OpenAPI operations, including the two APNs operations that are
intentionally unavailable; the ordered workflow makes 87 requests and contains
positive and negative assertions. All identities, tokens, map results, credentials,
trip contacts and provider responses in the collection are synthetic fixtures.

## Run locally

With Node.js 24+ in the repository root:

```sh
npm run api:mock
```

The server listens only on `127.0.0.1:8787`, uses deterministic in-memory rows
and injected fake Auth/PostgREST, Maps and SOS adapters. It does not read environment
credentials or contact an upstream network service. Use Postman desktop or its Desktop
Agent for loopback access. Import the collection and run it from top to bottom using
Collection Runner (one iteration, no environment required). Start with a fresh mock
process each time; stop/restart it to reset in-memory state. Do not use the mock for
real passengers, real locations, payment or emergency response.

The hard-coded loopback URLs and collection-level pre-request guard are deliberate.
Do not replace the host, remove the guard or insert real tokens. If it rejects a
changed target, restore the original local collection. The mock also rejects a
foreign Host header. Do not expose the mock through a tunnel or public interface.
Some older Postman runtimes may not support `pm.execution.skipRequest`; use a current
desktop app. The official Postman/Newman runner was not available in this workspace.

## Automated verification and regeneration

```sh
npm run test:api
npm run test:api:integration
npm run api:postman
```

The integration suite uses actual HTTP requests over ephemeral loopback to the real
API handler and real adapter code with fake providers. The Node test executes the
collection's scripts with a small simulated Postman API and validates response
schemas against the checked-in OpenAPI contract. It is not a substitute for testing
the real Postman runtime or deployed backend. No new runtime dependencies are needed.

To regenerate after API contract changes, edit the generator sequence and OpenAPI
schemas where necessary, regenerate the collection, then run the complete suite.
The test checks that every OpenAPI operation is present; it does not allow a newly
documented operation to silently be skipped.

[Postman skipRequest reference](https://learning.postman.com/docs/tests-and-scripts/write-scripts/postman-sandbox-reference/pm-execution).
