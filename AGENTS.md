# CaneReadyPH
Sugarcane parcel map + dashboard. React 18 + Vite + Tailwind, Leaflet map,
polygon-clipping for parcel geometry.

## Layout
- src/       React app
- api/       Vercel serverless functions
- server/    Express server for local dev
- database/  Supabase schema/migrations
- public/    Static assets + PWA manifest

## Commands
- `npm run dev` Vite only | `npm run dev:full` Vite + Express
- `npm run build` is the only check (no tests). Run it once at the end, not after every edit.
- On build errors, show only the error lines, not the full log.

## Data
- Supabase is the primary database.

## Token rules
- Do NOT read: package-lock.json, node_modules/, dist/, legacy-scripts/, .env files,
  any *.bak* file, or src/data/* unless the task is about that file.
- Open only files relevant to the task. Ask before scanning whole folders.
- Prefer targeted search for a specific name over opening whole files.
- Keep changes minimal. No unrelated refactors.
- Never create .bak copies. Git is the backup.
- Summaries: 3 lines max.

## src/ map
- main.jsx: entry point. App.jsx: root component.
- AuthGate.jsx/.css: login gate and read-only mode.
- supabaseClient.js: Supabase setup.
- setup-backend.mjs: one-off script. Ignore unless asked.
- components/: UI (map, planter table, dashboard).
- services/: data fetching and Supabase calls.
- utils/: helpers (cane calculations, geometry).
- data/: static datasets. Large, avoid reading.
