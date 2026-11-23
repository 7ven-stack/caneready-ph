# CaneReadyPH Bug Audit Report

Generated: 2026-11-20

Files audited (8): `lotService.js`, `lotStorage.js`, `lotCacheKeys.js`,
`lotValidation.js`, `lotPermissions.js`, `cutHoleEngine.js`,
`mapImportLimits.js`, `caneCalculations.js`, `kmlExporter.js`

---

## Fixed

**BUG-01** · HIGH · `caneCalculations.js:693` — FIXED  
`computeCropAgeMonths` parsed date-only strings (`"2025-03-15"`) via `new Date()`,
which treats them as UTC midnight. In PH timezone (UTC+8), this shifts to the
previous day, potentially yielding a wrong month and therefore a wrong crop-age.
Fixed by parsing `YYYY-MM-DD` manually, consistent with the rest of the codebase.

**BUG-02** · MED · `caneCalculations.js:627` — FIXED  
`getParcelInteriorPoint` scanline fallback crashed when all ring vertices shared
the same latitude (degenerate polygon): `latitudes.length === 1` →
`Math.floor(1/2) === 0` → `latitudes[-1]` → `NaN` coordinate → downstream
failures in `computeCentroidLatLng`. Added early `return null` guard.

---

## Recommended

**BUG-03** · LOW · `lotService.js:1188`  
`replayQueue` uses `.select().single()` for RESTORE_LOT inserts. If RLS blocks
the insert (0 rows returned), `.single()` throws a Supabase `PGRST116` error
instead of surfacing the original insert error. The outer try/catch (line 1208)
catches it, but the error message becomes generic. Replacing `.single()` with
`.maybeSingle()` and adding a null-data check would preserve the real error.

```js
// Suggested fix (lotService.js:1188)
const { data, error } = await client
  .from('farm_lots').insert(row).select().maybeSingle();
if (!error && !data) {
  result = { ok: false, error: 'Insert blocked by RLS or returned no data.' };
} else {
  result = error?.code === '23505'
    ? await verifyQueuedWrite(client, op.lotId, row)
    : error
    ? { ok: false, error: formatSupabaseError(error) }
    : data?.id === op.lotId
    ? { ok: true, data }
    : { ok: false, error: 'DB did not confirm the restored registration.' };
}
```

**BUG-04** · LOW · `kmlExporter.js:35`  
`signedArea === 0` uses strict float equality. A near-degenerate polygon with
floating-point rounding could produce a tiny non-zero area and bypass the guard,
emitting a KML polygon with effectively zero area. The earlier distinct-
coordinate check (line 27) catches most cases, so this is low risk.

```js
// Suggested fix (kmlExporter.js:35)
if (Math.abs(signedArea) < 1e-20) throw new Error('A parcel boundary has no area.');
```

**BUG-05** · LOW · `lotService.js:1412` (suspected)  
`splitFarmLot` checks `scope?.editable` before saving a split, but
`cutHoleInFarmLot`, `fixBorderSliversInFarmLot`, and `clearHolesInFarmLot`
(lines 1527, 1537, 1559) rely only on the RPC's server-side RLS policy with no
client-side `scope?.editable` guard. A read-only user could invoke these
functions from the console and hit the server RPC, which should reject it via
RLS—but this violates the defense-in-depth pattern used elsewhere. Adding the
same guard would align them with the rest of the write functions.

```js
// Suggested guard (add at top of cutHoleInFarmLot, fixBorderSliversInFarmLot, clearHolesInFarmLot)
if (!getLotStorageScope()?.editable) return { ok: false, error: 'Your account cannot edit lots.' };
```

