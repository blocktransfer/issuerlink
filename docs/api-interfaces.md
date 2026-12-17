# IssuerLink interface inventory

[Issue #3](https://github.com/blocktransfer/issuerlink/issues/3). This repository-only index describes the legacy code, not an authenticated public API contract, a deployment announcement or permission to query any environment.

[The Express app](../src/server.js) declares four read routes and the [dashboard](../src/pages/Dashboard.js), [investor view](../src/pages/Investors.js), and [activity view](../src/pages/Activity.js) call that layer. Asset class summaries and class lists are candidates for a separate externally documented contract only after an approved response-field review. Activity and holder reads require explicit review of authorization, recipient scope, pagination, and field-level minimization. Do not infer public eligibility from the presence of an endpoint in this codebase.

| Interface family | Intended contract review |
| --- | --- |
| Asset class list / aggregate class statistics | Confirm which aggregates are approved, issuer identity rules, stable field types and error codes. Example payloads must be synthetic. |
| Historical activity | Review whether event granularity or identifiers disclose nonpublic activity. Decide approved aggregates, windows and limits before any external exposure. |
| Investor/holder details and enrichment | Restricted, not part of public examples or a documentation preview. Verify object/issuer authorization and approved response fields. |
| Server-to-server AWS/issuer calls | Keep behind the approved service identity and reviewed access boundary. Do not put IAM role IDs, deployed hosts, request headers or live payloads into the public documentation. |

## Separate external documentation safely

1. Inventory each candidate with owner, purpose, source system, authentication, requester/issuer authorization, approved fields, CORS policy, limits, and staging verification. Review authorization separately from CORS; the latter controls browser reads, not who may use the service. Do not connect an unauthenticated frontend to a protected backend.
2. Define a versioned reviewed contract and mock schema first. Documentation examples should use domains reserved for examples and fabricated identifiers and amounts; never copy a screen capture, credential, trace, holder record or private AWS material from a running deployment.
3. Stand up an isolated documentation preview from an allowlisted sanitized schema and synthetic fixtures, separate from the Syndicate API origin. Server-side ownership, IAM, browser origin policy, incident handling and release approval must be verified before exposing anything public. Check that unauthenticated and wrong-tenant requests fail at the service, independent of Origin; include tests for minimized responses and disallowed fields.
4. After approval, publish only the reviewed contract and confirm old clients still use the same paths and behavior. Remove retired endpoints only after the owners explicitly plan migration.

No design-file contents, private AWS material, live endpoints, user data, DNS settings or service deployments were accessed, published or changed in preparing this inventory.
