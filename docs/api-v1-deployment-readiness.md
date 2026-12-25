# Pink Wheel — Phase 4 deployment readiness

**Decision: NO-GO for production deployment; GO for isolated SwiftUI client development.**
This is a pre-deployment review, not a deployment request. Existing web application,
admin dashboard, TestFlight wrapper, Lovable Cloud, Supabase schema and credentials
must remain untouched. No Lovable AI requests are needed for this phase.

## Deliverables and verification

| Area                  | Result                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Versioned API         | Existing `/api/v1` contract; 65 documented operations (63 functional in source/fixture, 2 explicit push 503 placeholders); no runtime code changed in Phase 4 |
| Contract and examples | OpenAPI 3.0.3, Phase 4 metadata, Postman v2.1 generated from contract, localhost-only                                                                         |
| Automated tests       | 95 Node tests, including four new integration tests; 87 HTTP workflow requests, 234 Postman-script checks and response schema checks; fake upstreams only     |
| Security              | Source audit completed; critical/high risks and remediation gates identified                                                                                  |
| Real infrastructure   | Not tested: actual SQL execution and RLS/grants, concurrent database transactions, Lovable runtime routing, provider settings or live APNs                    |
| Existing clients      | No website/admin/iOS runtime source modified by Phase 4; full web/admin build and regression tests and signed TestFlight checks remain unexecuted             |
| Dependencies          | API TypeScript checks and contract validation; full dependency audit not performed; no dependency or lockfile changes                                         |

See [security audit](api-v1-security-audit.md), [Postman guide](api-v1-postman.md)
and [APNs requirements](api-v1-apns-readiness.md). Simulated provider success is not
evidence of real Auth, OTP, Maps, database/RLS or SOS delivery.

## Lovable Cloud / GitHub constraints

- GitHub provides source control, not administration of Lovable Cloud, Supabase
  policies/secrets, staging deployments or Apple signing. No migration to another
  Supabase project or provider is proposed.
- The checked-in TanStack server entry `src/server.ts` handles the versioned API;
  the existing Vite/Lovable build config needs runtime verification on an approved
  isolated target. Confirm server routing, server-side environment bindings,
  outgoing requests, limits, logs, and whether the chosen runtime supports queued
  work and APNs HTTP/2.
- Lovable documents branch selection and synchronization, and publishing a snapshot.
  Verify which branch the actual project follows, automatic sync/build behavior
  and whether the preview shares production data **before** opening or connecting
  this feature branch to Lovable. A GitHub feature-branch commit alone does not
  authorize merging, publishing, or interacting with preview. No Lovable AI session
  or publish action was initiated. The live Lovable branch/configuration was not inspected.
- Existing authentication uses publishable credentials and the caller token;
  never place a server-only key in the Swift app. Owner must verify the current
  provider configuration on an isolated backend.

References: [Lovable GitHub integration](https://docs.lovable.dev/integrations/github),
[Lovable publishing](https://docs.lovable.dev/features/publish).

## Required approvals and gates

| Gate                          | Owner / access                                                                                                                          | Exit condition                                                                                                                                                                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1 — security remediation     | Explicit approval for backend/RLS design and changes; repository maintainer, database owner; isolated environment only first            | PW-01–PW-09 remediated or independently resolved; SQL/RLS, cross-client and concurrency evidence; compatibility plan. No production change implicit.                                                                                                          |
| G2 — dependency/config review | Owner-approved read-only relevant metadata and restricted secret/dependency scanning; authorized non-production environment             | Identify effective policies, runtime bindings, provider quotas, secret exposure risk and dependency vulnerabilities without disclosing credentials; approved remediation separately.                                                                          |
| G3 — isolated staging         | Authorized staging instance/runtime and isolated database using synthetic data; non-production provider credentials configured by owner | Complete HTTP API and Postman official runner, real SQL/RLS tests, parallel acceptance/booking/pool tests, rate-limit and rollback drills. No copies of real PII or live SOS messages.                                                                        |
| G4 — native application       | Owner's iOS development/signing access when needed, explicit native development approval                                                | SwiftUI, Keychain, auth refresh and error handling, MapKit/approved map approach, safe state recovery and consent, supported account flows, accessibility and device regression. Local fixture can be used immediately with approval, no real backend needed. |
| G5 — APNs/safety              | Apple Developer owner and backend administrator; designated sandbox recipients and testers                                              | Signed entitlement/topic, private registry/outbox, real device tests, SOS fallback and monitored delivery verification. Explicit permission to provision/send required.                                                                                       |
| G6 — release approval         | Repository maintainer and Lovable/Apple owners                                                                                          | Confirm web/admin/TestFlight regression, dependency and security gates; protected PR review, approved migration strategy and backup/rollback; explicit merge/deploy/release approval.                                                                         |

## Rollout and rollback proposal (not executed)

Keep current main and published version unchanged. After separate approval and
passing the preceding gates, use an isolated preview/staging route with explicit
configuration, test existing browser and wrapper flows, and verify the new native
client against staging. Review any schema changes for backwards compatibility and
rehearse rollback using synthetic data. Review protected PR, release and monitoring
plan before authorizing a production change; keep existing auth and API contracts
working during transition. Define incident owners and alerting for authentication
failures, ride conflicts, maps quotas, SOS and push. A failed readiness gate
blocks rollout. Never assume reverting app code reverses a database migration;
database rollback and forward-fix need independent review.

**No merge, deployment, production database access/change, credential change or Lovable AI
credit use belongs to Phase 4.**
