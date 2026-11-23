# CaneReadyPH

Sugarcane parcel map and dashboard. React 18, Vite, Tailwind, Leaflet, polygon-clipping, JavaScript (no TypeScript). Supabase is the primary database. Development happens on Windows in PowerShell.

## Environment

- Commands run in Windows PowerShell. `tail`, `head`, `grep`, and `sed` are not available. Use `rg`, `Select-String`, and `Select-Object -First/-Last N`.

## Commands

- `npm run dev` starts Vite only. `npm run dev:full` starts Vite and Express.
- At the end of a task, run once: `npm run build --silent 2>&1 | Select-Object -Last 25`
- There is no test suite. In the summary, say what you verified and what you could not.

## Access rules

- Never read, grep, or scan `node_modules/`, `dist/`, `legacy-scripts/`, `src/data/*`, `public/`, `package-lock.json`, `.env*`, `*.bak*`, `*.geojson`, `*.kml`, `*.csv`, or `*.sql` unless the user explicitly asks for that file or path.
- Search only `src`, `api`, and `server` with `rg -n "<pattern>" src api server -g "!src/data/**" -g "!*.bak*"`. Ask before scanning a whole folder.
- Read a 40–60 line window around each match. Never read a file longer than 150 lines in full, including by stitching windows together.
- If the task needs a blocked file, stop and ask for it instead of working around the rule.

## Edit rules

- Make surgical diffs. No unrelated refactors, renames, or formatting changes.
- Never create `.bak` copies. Git is the backup.
- Do not add or upgrade dependencies without asking.
- Do not commit, push, switch branches, or run destructive git commands (`reset`, `checkout --`, `clean`) unless asked.
- Never edit or run SQL or migrations in `database/`. Propose changes as text for the user to apply.
- Never print, log, or hardcode secrets or keys.
- Treat `lotService.js`, `lotStorage.js`, and `caneCalculations.js` as high risk (data sync and calculations). Name the risk in the summary when you touch them.

## Code conventions

- Function components and hooks. Match the patterns already in the file you are editing.
- Before writing a new helper, check `src/utils/` and `src/components/` for an existing one.
- Put cane, area, and harvest math in `caneCalculations.js`. Do not duplicate formulas inline.
- Style with Tailwind utilities first. Add to `index.css` only for styles reused across components.
- Geometry: GeoJSON and polygon-clipping use `[lng, lat]`. Leaflet uses `[lat, lng]`. Convert explicitly at the boundary and comment it.

## UI/UX rules

- Support light and dark themes. No hardcoded white or black backgrounds or text colors.
- Every data-driven view needs loading, empty, error, and disabled states.
- Keep visible keyboard focus, readable contrast, and touch-friendly sizes. Check mobile widths.
- For UI reviews, use Codex Design's `ui-quality-audit` skill if available. When asked to audit, list issues by severity and do not edit files.

## Reporting

- Final summary: three lines or fewer. List changed files. Note anything unverified or any blocked file you needed. Do not repeat diffs in chat.

## File map

### App entry points

- `src/main.jsx` — React entry point.
- `src/App.jsx` — Root app and view coordination.
- `src/AuthGate.jsx` — Sign-in and read-only access.
- `src/AuthGate.css` — Sign-in and access screen styles.
- `src/index.css` — Global, shared, and responsive styles.
- `src/supabaseClient.js` — Supabase client setup.
- `src/setup-backend.mjs` — One-off backend setup script. Ignore unless explicitly asked.

### `src/components/`

- `AnalyticsSelect.jsx` — Selector used by planter analytics.
- `ErrorBoundary.jsx` — Fallback UI for rendering errors.
- `FilterToolbar.jsx` — Dashboard filters and search controls.
- `GisAdvancedTools.jsx` — Parcel geometry and GIS controls.
- `HarvestDatePicker.jsx` — Harvest scheduling date picker.
- `KpiStrip.jsx` — Dashboard summary metrics.
- `LotCardGrid.jsx` — Card layout for parcel lots.
- `LotInspectorDrawer.jsx` — Lot details, editing, and harvest history.
- `Modals.jsx` — Shared workflow dialogs.
- `Navbar.jsx` — App navigation and top-level controls.
- `NeedsAttentionPanel.jsx` — Lots that need attention.
- `ParcelMapReportDialog.jsx` — Plotted-area report setup, preview, and download.
- `ParcelMapView.jsx` — Leaflet map, parcel selection, and map toolbar.
- `PlanterAnalytics.css` — Planter analytics styles.
- `PlanterAnalytics.jsx` — Planter analytics dashboard.
- `PlanterTableView.jsx` — Planter and lot table.

### `src/services/`

- `fallbackApi.js` — Fallback API requests.
- `lotCacheKeys.js` — Lot cache key constants.
- `lotService.js` — Lot data access, updates, and synchronization.
- `lotStorage.js` — Scoped lot storage helpers.

### `src/utils/`

- `caneCalculations.js` — Cane, area, and harvest calculations.
- `cutHoleEngine.js` — Parcel polygon cutting and hole geometry.
- `hpcoLogoPdf.js` — Logo data for PDF reports.
- `kmlExporter.js` — KML serialization and download.
- `lotPermissions.js` — Lot access and editing permissions.
- `mapImportLimits.js` — Map import limits and geometry validation.
- `parcelMapReport.js` — Plotted-area report image generation.
- `reportExporter.js` — Harvest report exports.
- `terminalLogger.js` — Terminal logging utility.
- `terminalLogger.jsx` — Browser-side terminal logging integration.

### `api/` and `server/`

- `api/index.js` — Vercel serverless API entry point.
- `server/database.json` — Local development database file. Not the source of truth; Supabase is.
- `server/devTerminalLogger.js` — Development server terminal logging.
- `server/index.js` — Local Express server entry point.
- `server/lotValidation.js` — Validation for server-side lot data.

### Other directories

- `database/` — Supabase schema and migrations. Blocked unless explicitly requested.
- `public/` — Static assets and PWA manifest. Blocked unless explicitly requested.
- `src/data/` — Static datasets. Blocked unless explicitly requested.
