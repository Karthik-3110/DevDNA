# DevDNA optimization report

## Baseline

Measured with `npm run build:frontend` before changes on 2026-12-23.

- Build: passed in 10.96 s.
- Repository route chunk: 1,709.06 kB minified / 549.46 kB gzip.
- Dashboard route chunk: 416.02 kB minified / 111.82 kB gzip.
- Heavy dependencies identified in the repository route: React Flow, jsPDF/html2canvas export, react-syntax-highlighter, preview tooling, chat, README and analysis panels.
- Vite emitted a chunk warning for the repository route.

## Implemented

- Converted repository feature panels to route-local lazy imports: architecture, analysis, chat, README, code viewer and live preview.
- Added Suspense fallbacks using the existing visual language, so feature modules load only when their tabs or views are opened.
- Moved the dashboard Recharts language pie chart into a lazy `LanguagePieChart` component.
- Removed the generic server-waking loading message. Retry states now say `Retrying the GitHub request...`; timeout errors describe the GitHub request.
- Changed dashboard initial loading text to `Fetching GitHub profile information...`.
- Deduplicated simultaneous forced GitHub refreshes by using one in-flight promise per canonical cache key.
- Removed unavailable legacy Render API fallbacks after checking all three configured health endpoints; `devdna-vjy0.onrender.com` returned 200 with a connected database, while the two legacy hosts returned 503.

## Measurements after frontend changes

Measured with `npm run build:frontend` after implementation.

- Build: passed in 8.45 s.
- Repository route chunk: 367.82 kB minified / 98.87 kB gzip (78.5% minified reduction, 82.0% gzip reduction versus baseline).
- Dashboard route chunk: 55.74 kB minified / 13.86 kB gzip (86.6% minified reduction, 87.6% gzip reduction versus baseline).
- Architecture panel is a separate 215.57 kB chunk.
- Language pie chart is a separate 360.83 kB chunk and loads only after the dashboard chart enters view.
- Syntax highlighting is isolated in a 642.67 kB chunk and loads with code/chat features, rather than the repository route itself.
- jsPDF is isolated in a 385.27 kB chunk.
- Vite still reports large lazy chunks for syntax highlighting and charting; those are now feature-scoped and are not part of the initial route payload.

## Verification

- Frontend production build passed before and after changes.
- Confirmed generated output contains separate chunks for `ArchitecturePanel`, `CodeViewer`, `ChatPanel`, `LivePreview`, `ReadmeViewer`, `AnalysisPanel`, `LanguagePieChart`, `vsc-dark-plus`, and `jspdf`.
- Backend test suite completed below; browser-level feature checks require an interactive browser session.

## Backend and deployment verification

- `npm --prefix backend test`: passed, 75 tests, 0 failures.
- `node --check`: passed for all 65 backend JavaScript files.
- `npm run build:frontend`: passed after all changes; final build completed in 27.81 s in the combined verification run.
- Render health checks: current backend returned HTTP 200 and `database: connected`; legacy configured backends returned HTTP 503 and were removed from active configuration.
- Live API smoke checks against the current Render backend returned HTTP 200 for the profile endpoint in 3,064 ms on the first request and 953 ms on the repeat request; repository metadata returned HTTP 200 in 2,776 ms and 2,298 ms respectively. These are point-in-time network measurements, not a benchmark.
- `npm --prefix frontend run lint`: could not run because the repository does not install an `eslint` executable or dependency. No dependency was added solely to mask this existing tooling gap.

## Remaining work

- Browser-level repository browsing, architecture, code viewer, AI chat, dashboard chart, route navigation and console checks require an interactive browser session and were not executed in this shell-only verification.
- Live production latency comparisons were not fabricated; the backend suite provides mocked cache, GitHub, prefetch and synchronization coverage, while production timing logs remain available through the existing backend instrumentation.
- The remaining large lazy chunks (`vsc-dark-plus`, Recharts and jsPDF) are feature-scoped. Further reduction would require changing those libraries or their rendered output and was not justified without a visual regression harness.

## Backend Test Suite Audit

The backend test command discovers 18 top-level `*.test.js` files. The nested helper is support code, not a test file, and is intentionally excluded by the script pattern.

| File | Purpose | Decision | Reason |
|---|---|---|---|
| `test/aiArchitecture.test.js` | AI architecture validation and sensitive-context filtering | Keep | Protects output validation and secret exclusion. |
| `test/architecture.test.js` | Dependency graph and architecture evidence | Keep | Covers import direction, missing imports, cycles and cache keys. |
| `test/backgroundJobBackoff.test.js` | Worker backoff, quiet hours and lifecycle | Keep | Distinct timing and shutdown behavior. |
| `test/coldStartRetry.test.js` | Frontend retry helper behavior | Keep | Regression coverage for retry classification and bounded delays. |
| `test/dataEngine.test.js` | Profile request coalescing and repository pagination | Keep | Covers the cross-controller data flow. |
| `test/githubRefreshErrors.test.js` | GitHub failure classification and recovery | Keep | Covers network, 401, 403, 404 and rate-limit paths. |
| `test/githubSync.test.js` | ETags, webhook invalidation and profile sync | Keep | Distinct cache and webhook behavior. |
| `test/mongoConnectOptions.test.js` | Mongo heartbeat configuration | Keep | Protects deployment-sensitive connection settings. |
| `test/previewImportMap.test.js` | Preview import-map deduplication and Firebase mappings | Keep | Protects runtime preview resolution. |
| `test/repositoryActivity.test.js` | Activity totals, heatmap and commit details | Keep | Protects repository activity API behavior. |
| `test/repositoryMetadata.test.js` | Repository metadata normalization and fallbacks | Keep | Covers pushed dates, issue counts and watcher counts. |
| `test/repositoryPrefetch.test.js` | Prefetch success, cache hits and incremental sync | Keep | Core progressive-loading scenarios. |
| `test/repositoryPrefetchRateLimit.test.js` | Prefetch rate-limit deferral | Keep | Separate quota and secret-sanitization regression. |
| `test/repositoryPrefetchResilience.test.js` | Prefetch retry, lease recovery and Mongo outage | Keep | Separate failure-recovery scenarios. |
| `test/repositorySyncState.test.js` | Branch sync state and retry decisions | Keep | Protects freshness and commit mismatch semantics. |
| `test/resourceSync.test.js` | Resource rollups and activity/branch status | Keep | Protects overall repository status correctness. |
| `test/safeStorage.test.js` | Browser storage failure handling | Keep | Protects frontend utility behavior used by the app. |
| `test/syncPlanner.test.js` | Incremental snapshot planning | Keep | Protects changed, renamed and excluded file handling. |
| `test/helpers/fakeMongo.js` | In-memory Mongoose model shim | Keep | Imported by three prefetch suites; models, updates and query operators are actively exercised. |

### Audit result

- Test files inspected: 18.
- Test files retained: 18.
- Test files optimized: 0.
- Test files merged: 0.
- Test files removed: 0.
- Helpers retained: `helpers/fakeMongo.js`.
- Dependencies removed or added: none. The new `test:coverage` script uses Node's built-in coverage support.
- Baseline: 75 tests passed, 0 failed, 0 skipped (`npm --prefix backend test`).
- Final: 76 tests passed, 0 failed, 0 skipped (`npm --prefix backend test`), including the oversized asset placeholder regression test.
- Coverage run: 61.52% lines, 65.25% branches, 60.83% functions across loaded project files. This is a baseline measurement, not a target or a claim of complete application coverage.
- No real GitHub, Gemini or production MongoDB credentials were required; tests use mocks and `fakeMongo`.
- No test file was deleted because the overlapping prefetch suites assert different failure and recovery behavior.

## Code viewer scrollbar fix

- Updated `frontend/src/components/CodeViewer.jsx` and `frontend/src/index.css` so the full-height code pane owns horizontal scrolling.
- The syntax highlighter's inner `<pre>` no longer creates an early scrollbar directly below short files; the scrollbar remains at the bottom of the viewer pane.
- Frontend production build passed after the change.
