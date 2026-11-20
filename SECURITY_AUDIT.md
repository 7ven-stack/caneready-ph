# CaneReadyPH security audit

## 1. Executive summary

**Overall risk: Medium for the reviewed code, with potentially High impact if an unsafe provisioning or deployment condition is present.** No Critical issue was substantiated. No production exposure was verified.

The five priorities are:

1. **Scope offline edits to their author.** A later editor can automatically replay a previous editor's pending writes from the same browser, and queued data survives sign-out.
2. **Require a trusted destination for API bearer tokens.** An unset production API URL currently selects a loopback HTTP fallback that still receives the authorization header when the browser permits the request.
3. **Make database provisioning fail closed.** The standalone SQL schema lacks RLS and an intermediate migration allows writes that the later migration restricts. Verify the intended policies through a clean local migration run before relying on them.
4. **Clarify what read-only means.** The UI blocks official downloads for read-only accounts, but those accounts can still receive the underlying records. Restrict the data itself if those fields are meant to be confidential.
5. **Validate fallback API writes and their results.** The Express routes accept loosely structured input and can report a successful update for a missing lot.

## 2. Scope and methodology

- Reviewed the local working tree and available Git refs. React and Vite render the frontend, with Leaflet, Google and Esri imagery, and a PWA manifest. Supabase provides password authentication, browser data access, RLS and parcel RPCs. Express exposes bearer-authenticated fallback routes with JSON, MySQL and MongoDB adapters. The Vercel function exports the Express app and rewrites API requests. The package manifest declares Vercel Analytics, but its presence alone does not establish telemetry in use. No tracked GitHub Actions, Dockerfile, Terraform or local Supabase config was found in the targeted inventory.
- Traced browser inputs, sessions and role checks, SQL policies and RPCs, JSON bodies and route IDs, uploads and export encoding, browser storage, fallback HTTP and database paths, and deploy and dev configuration. Payment flows, custom OAuth and password reset implementations, GraphQL application endpoints, server-side upload storage, and webhooks were not applicable to the repository code reviewed.
- The localhost smoke check imported the existing Express app and bound it to an ephemeral port on `127.0.0.1`. A Node harness supplied an empty in-memory JSON fixture, skipped dotenv loading, substituted the seed import and blocked file writes and non-local requests. Its one unauthenticated `GET /api/lots` returned **401**, body `{"error":"Not signed in"}`, `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. It returned neither `Set-Cookie` nor `X-Powered-By`. The first attempt hit the sandbox's loopback restriction; the isolated retry succeeded. No application data was changed.
- No live sites, production data, external APIs, auth providers or registries were contacted. No signed-in UI or database integration run was performed. Hosted registration, email verification, password recovery, MFA, token expiry and revocation, rate limits, TLS, platform headers, storage policies, and monitoring are **Unverified**. The Express response is a local fixture result. It cannot establish hosted cookie, auth or header behavior.
- Checked the availability of Semgrep, Gitleaks, TruffleHog, Trivy and pip-audit. None was on PATH. `npm audit` was omitted because it sends requests to a registry. The committed lockfile was identified by filename only and excluded from content review, so resolved dependencies, known CVEs and lockfile integrity remain unverified. No packages were installed and no build was run during this audit.
- Ran targeted, redacted searches for common token, JWT and private-key signatures in relevant source, and `git log --all -G` for those signatures in scoped history. No matches appeared. A separate filename-only history search found `.env.example` and screenshot attachments in local history. The two screenshot-adding commits, `88f2640` and `5257ef2`, are outside the local `origin/main` history. Their contents and remote refs were not inspected. This is not a comprehensive secret scan. Environment files, seed datasets, backups and dependency trees were excluded.

## 3. Findings

Scores are approximate CVSS-style estimates for the stated impact and preconditions. “Confirmed” means the behavior follows from reviewed code unless dynamic evidence is explicitly listed.

| ID    | Title                                                         | Severity                 | Estimate | Confidence                                                     | Location                                                                   |
| ----- | ------------------------------------------------------------- | ------------------------ | -------: | -------------------------------------------------------------- | -------------------------------------------------------------------------- |
| CR-01 | Offline changes cross account boundaries                      | Medium                   |      5.4 | Confirmed                                                      | `src/services/lotService.js:185`, `src/AuthGate.jsx:91`, `src/App.jsx:159` |
| CR-02 | Fallback requests can send a bearer token to loopback         | High, conditional        |      7.1 | Likely; deployment setting unverified                          | `src/services/lotService.js:11,523–534,589–602`                            |
| CR-03 | Partial database provisioning can leave broad access          | High, conditional        |      8.1 | Confirmed in provisioning source; deployed policies unverified | `database/schema.sql:1–20`, migrations `001:23–45` and `002:20–54`         |
| CR-04 | Read-only export restrictions exist only in the UI            | Medium, policy-dependent |      4.3 | Confirmed                                                      | `src/App.jsx:1073–1093`, migration `002:22–32`                             |
| CR-05 | Fallback API accepts invalid writes and reports false success | Medium                   |      4.3 | Confirmed                                                      | `server/index.js:195–271`                                                  |
| CR-06 | Browser hardening headers are absent from repository config   | Low                      |      3.1 | Confirmed in config; hosted headers unverified                 | `vercel.json:1–5`, `server/index.js:41–44`, `index.html:8–14`              |
| CR-07 | Map imports have no pre-parse size or complexity budget       | Low                      |      3.1 | Confirmed                                                      | `src/components/ParcelMapView.jsx:3600–3654`                               |
| CR-08 | Development logger trusts unbounded, unstructured input       | Low                      |      2.7 | Confirmed; exposure depends on dev-server binding              | `vite.config.js:7–44`, `src/main.jsx:9–11`                                 |

## 4. Detailed findings

### CR-01 · Offline changes cross account boundaries

**Evidence and impact.** `getPendingOperations` reads one origin-wide key and `enqueuePendingOperation` records an ID and timestamp without a user ID (`src/services/lotService.js:185–217`). Sign-out clears only the lot and summary caches (`src/AuthGate.jsx:89–106`). On sync, the app replays the queue for whichever editor is signed in (`src/App.jsx:151–175`; replay dispatch at `src/services/lotService.js:1047–1102`). The same unscoped queue is overlaid onto read results at lines 573 and 610–611. On a shared browser this can disclose draft data, show another user's unsynced changes, or commit stale edits or deletes under the wrong editor's account. RLS still checks the current editor's permission, so this is distinct from a read-only user gaining write access.

**Fix.** Use a key such as `caneready_pending_ops_v2:<project>:<user.id>`, store the owner on each operation, and require a matching current owner before display or replay. Stop replay on account change and check the session between writes. Clear other user-derived cache and GIS keys on sign-out or namespace them by owner. Quarantine old unowned queue entries and provide a controlled recovery path. Never assign them silently to the next user. For conflicting writes, include an expected row version and surface a conflict instead of overwriting newer data.

**Verify.** In isolated fixtures, switch from editor A with a queued change to read-only B and editor C. Neither should see or replay A's change. Reauthentication as A should restore only A's entries if retention is enabled. Test a role change during sync and a stale row version.

**Reference:** CWE-922, CWE-863. OWASP A01 Broken Access Control.

### CR-02 · Fallback requests can send a bearer token to loopback

**Evidence and impact.** `src/services/lotService.js:11` defaults `API_URL` to an HTTP loopback URL. At lines 523–534 the fetch helper attaches the Supabase access token to the supplied URL without an origin check. When the primary read fails, lines 589–602 invoke the fallback and accept its lot data. A production build with no API URL can therefore disclose an active session to a local service and consume its data if browser cross-origin and local-network checks permit the request. The trust-boundary defect is visible in source. Actual disclosure requires the missing setting, an eligible local service and a permitted browser request. No such conditions were exercised.

**Fix.** Default production to same-origin `/api` or disable the fallback in production when it is unnecessary. For example, use `const API_URL = import.meta.env.DEV ? configuredLocalUrl : '/api';` and check `new URL(url, location.origin).origin === location.origin` before setting the bearer header in production. If a separate API host is necessary, allowlist its exact HTTPS origin before attaching credentials and use `redirect: 'error'` for authenticated fallback calls.

**Verify.** With mocked fetch and no configured production URL, assert that all requests carrying credentials are same-origin and that an unapproved URL fails before the network call. Assert approved fallback responses conform to a strict response shape.

**Reference:** CWE-522, CWE-346. OWASP A02 Cryptographic Failures and A05 Security Misconfiguration.

### CR-03 · Partial database provisioning can leave broad access

**Evidence and impact.** The standalone `database/schema.sql:1–20` creates `farm_lots` without RLS. `database/migrations/001_phase1_nullable_brix_and_samples.sql:23–45` grants authenticated access to `brix_samples` and uses unconditional write policies, including a permissive farm-lot delete policy. Actual reach depends on privileges and other policies. `database/migrations/002_parcel_geometry_and_write_access.sql:20–54` enables farm-lot RLS and adds restrictive editor checks, which override those legacy permissive writes when applied. The same migration leaves any existing permissive SELECT or ALL policy in place and therefore does not guarantee that legacy broad read policies are removed. A partial install or preexisting permissive read policy could expose contacts or geometry, or permit unintended changes. There is no evidence that this is the live state.

**Fix.** Maintain one supported migration path. In a transaction, enable RLS in the initial schema before granting Data API access, remove known legacy public policies, and grant access only to intended roles. For example, place `ALTER TABLE public.farm_lots ENABLE ROW LEVEL SECURITY;` before the app-facing grants and keep `CREATE POLICY … TO authenticated` with explicit role predicates. Review existing grants and SELECT/ALL policies before replacement so required editor access remains available. Confirm account creation and verification requirements in hosted Auth as a separate owner review.

**Verify.** On a fresh disposable Supabase database, assert effective privileges and policies for anonymous, read-only and editor roles after provisioning and after an upgrade from the oldest supported schema. Anonymous users should receive no parcel or Brix records, read-only users should be unable to write, and editor workflows should work. The current finding is not based on a remote database query.

**Reference:** CWE-862, CWE-732. OWASP A01 Broken Access Control and A05 Security Misconfiguration.

### CR-04 · Read-only export restrictions exist only in the UI

**Evidence and impact.** `src/App.jsx:1073–1093` checks the role before and after loading export data. Migration `002_parcel_geometry_and_write_access.sql:22–32` adds an authenticated read policy when one does not already exist, and `src/services/lotService.js:552–565` reads full rows for the map. A read-only user can retain data already delivered to their browser. This is a confidentiality issue only if that role is intended to be denied access to specific columns or records, rather than simply being denied the official export workflow.

**Fix.** Write down which fields and rows viewers actually need. If contacts, notes or exact geometry must be withheld, expose a viewer-safe projection from a server endpoint or properly permissioned database surface, for example a response limited to `id, hacienda, sector, area_ha` plus any map geometry explicitly approved for viewers. Enforce the role restriction on the underlying sensitive reads as well. Keep any official export endpoint editor-only. Row limits cannot make data sent to the client uncopyable.

**Verify.** Check the read-only response and cache against the approved projection. Verify that an editor can still export all approved columns.

**Reference:** CWE-200. OWASP A01 Broken Access Control.

### CR-05 · Fallback API accepts invalid writes and reports false success

**Evidence and impact.** The API requires auth and blocks read-only writes (`server/index.js:58–85`). Its create path uses `req.body` directly and the JSON adapter stores that object (lines 195–217). Brix and dispatch updates lack range and shape validation and return success without establishing a matched row (lines 223–271). The Express fallback client treats any successful HTTP status as a saved dispatch (`src/services/lotService.js:962–969`). An authorized user's invalid request, stale ID or frontend bug can therefore corrupt fallback data or show a save confirmation for a change that never occurred. Catch blocks also return driver error messages verbatim to authenticated callers (lines 190–191, 218–219, 244–245, 270–271).

**Fix.** Validate and project a typed, allowlisted payload before calling adapters. For example, parse dispatch as the same documented fields and date formats accepted by the UI, reject unknown fields with 400, and check the adapter's matched-row result before returning 200. In the JSON adapter, confirm the ID exists before mapping and writing. Use 404 for absent IDs, 409 for conflicts and a fixed public 500 message with a correlation ID.

**Verify.** With fixtures, confirm invalid input returns 400, a missing ID returns 404, a valid update is observable on reread, and a simulated adapter error does not expose internals.

**Reference:** CWE-20, CWE-209, CWE-252. OWASP A04 Insecure Design and A05 Security Misconfiguration.

### CR-06 · Browser hardening headers are absent from repository config

**Evidence and impact.** `vercel.json:1–5` configures rewrites only. Express sets no-store and nosniff at `server/index.js:41–44`. No document CSP, frame restriction or explicit referrer policy was found in the reviewed code. Platform-supplied headers remain unknown. Without a frame restriction, an embedding page may mislead a signed-in operator into interacting with controls. CSP would also reduce the impact of a future script injection defect.

**Fix.** Add document response headers in Vercel configuration. Start with `Content-Security-Policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin`. Roll out a full CSP in report-only mode first and cover the inline theme script at `index.html:8–14` with a hash or move it to a same-origin asset. Allow only approved auth, tile and other runtime origins. Confirm HSTS at the hosting layer.

**Verify.** Check document and API response headers in an authorized test deployment, then exercise sign-in, both basemaps, fonts and downloads under the proposed CSP.

**Reference:** CWE-1021, CWE-693. OWASP A05 Security Misconfiguration.

### CR-07 · Map imports have no pre-parse size or complexity budget

**Evidence and impact.** `src/components/ParcelMapView.jsx:3600–3654` reads the selected file into memory and parses KML or GeoJSON before enforcing any input size, feature-count or vertex-count limit. The persistence limit at lines 2158–2164 applies after parsing. A large or excessively detailed file can stall the importing user's browser. This path is user-initiated and local. No server upload or XXE finding was substantiated.

**Fix.** Check `file.size` before reading. Start with a limit appropriate to supported field exports, such as 10 MiB, then enforce tested feature and vertex budgets before adding layers. Reject out-of-range coordinates and unsupported geometry with a clear error. Keep expensive parsing out of the UI thread if accepted files still cause visible stalls.

**Verify.** Check exact limit boundaries using small synthetic fixtures and stubbed file sizes. Confirm rejection happens before reading or adding layers.

**Reference:** CWE-400. OWASP A04 Insecure Design.

### CR-08 · Development logger trusts unbounded, unstructured input

**Evidence and impact.** `vite.config.js:7–44` accepts unauthenticated POSTs to a development logger, accumulates request chunks without a cap and prints raw fields or malformed bodies into the terminal. If development is exposed to untrusted clients, those clients can write misleading log lines and submit excessive input. The middleware is Vite development-only, and the frontend forwarder is guarded by `import.meta.env.DEV` at `src/main.jsx:9–11`.

**Fix.** Remove the middleware if it is no longer used. If retained, restrict it to intentional loopback development, require an expected content type, cap bytes while streaming, validate the log level and allowed fields, strip control characters, and discard malformed bodies without logging them verbatim.

**Verify.** Check the middleware is absent from production builds. Unit-check bounds, control character handling and sanitized output with small synthetic requests.

**Reference:** CWE-117, CWE-400. OWASP A09 Security Logging and Monitoring Failures.

## 5. Positive observations

- Express verifies bearer identity through Supabase, fails closed without auth configuration, gates writes on the server, uses an exact CORS allowlist and caps its JSON parser at 1 MiB. The loopback smoke check independently confirmed its unauthenticated response.
- MySQL statements that use request values pass them as parameters. MongoDB update filters are built with the route's string ID and set explicit fields. No SQL or NoSQL injection was substantiated in those routes.
- Migration 002 uses server-controlled `app_metadata` for role claims and restrictive RLS on writes. The newer cut merge and unmerge functions use `SECURITY INVOKER`, lock rows and explicitly restrict execution grants. Confirm the email fallback is intentional and that hosted email verification is enforced.
- Map label text passes through `escapeHtml` before reaching the DOM. The CSV exporter neutralizes common spreadsheet formula prefixes (`src/utils/reportExporter.js:135–151`), and XLSX uses escaped inline strings (line 291). No export formula injection finding was substantiated from the reviewed encoding.
- Supabase-rejected writes are not reported as successful by silently switching to the fallback adapter. Normal sign-out clears the two primary lot caches. CR-01 covers the remaining queue and derived data.

## 6. Prioritized remediation roadmap

- **Fix now:** Bind offline edits to their owner, remove the credentialed production loopback fallback, and establish one verified database provisioning sequence. Have the owner verify current migration and policy state through their approved administrative process.
- **Fix this sprint:** Confirm the viewer data policy, enforce any necessary projection at the data boundary, and validate fallback API writes and acknowledgments.
- **Harden later:** Add and verify document headers, bound map imports, and remove or tighten the development logger. Keep local support attachments outside future release commits and restrict access to any existing copies.

## 7. Suggested regression tests and CI checks

- Test editor A → viewer B → editor C account changes on one browser, including sign-out during replay and stale-version handling.
- Assert production authorization headers go only to the approved origin. Verify fallback behavior with synthetic valid and invalid API responses.
- Verify anonymous, viewer and editor permissions against both a clean local schema and an upgraded schema. Include parcel RPCs, data projection and stale or downgraded sessions.
- Use small synthetic cases for invalid API bodies, missing IDs, generic errors, escaped labels, export encoding and import limits. Smoke-check deployment headers in an authorized environment.
- Add an approved lockfile-based dependency scan and a full-history secret scan in CI. Exclude support attachments from release workflows and block deployment on unexpected sensitive artifacts. No CI changes were made during this audit.

**Assumptions and open questions.** The app appears to serve one organization. If access must be restricted by district or tenant, re-evaluate every broad read policy and fallback list route. Does the read-only role merely omit the official download action, or should it be denied specific fields? Is offline editing supported on shared computers, and should drafts survive a deliberate logout? Is the production fallback enabled and configured for an approved HTTPS origin? Are all database migrations applied, and are any older policies still active? The client imports `INITIAL_LOTS` at `src/services/lotService.js:2`; its contents were excluded, so verify that those records are synthetic before shipping them in a public bundle.
