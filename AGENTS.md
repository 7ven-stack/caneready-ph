# CaneReadyPH

Sugarcane parcel map and dashboard built with React 18, Vite, Tailwind, Leaflet, and polygon-clipping. Supabase is the primary database.

## Access rules

- Never read, grep, or scan `node_modules/`, `dist/`, `legacy-scripts/`, `src/data/*`, `public/`, `package-lock.json`, `.env*`, `*.bak*`, `*.geojson`, `*.kml`, `*.csv`, or `*.sql` unless the user explicitly asks for that file or path.
- Search the smallest relevant set of files first with `rg -n` (or `grep -n` if needed). Exclude blocked paths and patterns from every search. Ask before scanning a whole folder.
- Read only a 40–60 line window around the matching lines, or the available lines if the file is shorter. Never read a file longer than 150 lines in full, including by stitching windows together.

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
- `server/database.json` — Local development database file.
- `server/devTerminalLogger.js` — Development server terminal logging.
- `server/index.js` — Local Express server entry point.
- `server/lotValidation.js` — Validation for server-side lot data.

### Other directories

- `database/` — Supabase schema and migrations. SQL files are blocked unless explicitly requested.
- `public/` — Static assets and PWA manifest. Blocked unless explicitly requested.
- `src/data/` — Static datasets. Blocked unless explicitly requested.

## Commands and edits

- `npm run dev` starts Vite only. `npm run dev:full` starts Vite and Express.
- Run `npm run build --silent 2>&1 | tail -n 25` only once, at the end of a task. There is no test suite.
- Make surgical diffs only. Avoid unrelated refactors. Never create `.bak` copies. Git is the backup.
- Keep final summaries to three lines or fewer. Do not repeat diffs in chat.
