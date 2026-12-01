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

## Plotted area report totals

The reported 26.37 ha mapped, 31.66 ha harvested and 120.1% are consistent with the old calculation. The nine individual lot areas and harvest logs are needed to verify the corrected total and identify the source of the excess.

The map and KPI strip receive evaluated lots. The Table receives the filtered evaluated lots, and the report receives the map selection. Compare the same lot IDs across those views. The KPI status percentages describe the share of field area in each status category. See `src/App.jsx:430–440`, `:1711–1716`, `:1754–1758` and `:1788–1801`, and `src/components/KpiStrip.jsx:68–85`.

### Confirmed bugs

| Severity | Root cause and evidence | Disposition |
| --- | --- | --- |
| High | The report header and progress bar independently summed uncapped harvest entries. A single over-logged lot could inflate the total, and a lot with no known area could add harvest without adding mapped area. The Table already displayed the per-lot credited area from the shared calculation. Before the fix, `src/utils/parcelMapReport.js:67–78` and `:888–890`. Table evidence at `src/components/PlanterTableView.jsx:340` and `:706`. | **Fixed.** The header and progress bar use the same known-area summary as Planter Analytics. Each lot is capped individually. The mapped-area calculation is shared with the KPI strip, Table and report sidebar. See `src/utils/parcelMapReport.js:68–80` and `:884–898`, `src/utils/caneCalculations.js:763–790`, `src/components/PlanterAnalytics.jsx:651`, `src/components/KpiStrip.jsx:70–78`, `src/components/PlanterTableView.jsx:327` and `src/components/ParcelMapReportDialog.jsx:811–814`. |
| Medium | The legend warning compared total logged hectares to total mapped hectares. Unharvested area on one lot could hide an overrun on another. Before the fix, `src/utils/parcelMapReport.js:487–492`. | **Fixed.** The existing warning checks the uncapped log sum against each included lot’s own known area at the existing 0.01 ha precision. See `src/utils/parcelMapReport.js:489–500` and `:884–895`, and `src/utils/caneCalculations.js:768–770`. |
| Medium | Same-ID rows could contribute twice to the dialog’s default totals even though the prepared map and legend kept one row per ID. The renderer’s default text could also retain the full set when called with a subset of plot IDs. Before the fix, `src/components/ParcelMapReportDialog.jsx:675–709` and `src/utils/parcelMapReport.js:829` and `:879–898`. | **Fixed.** The dialog and renderer share ID deduplication, with the original indices preserved for saved exclusions. A filtered layout calculates its default text from the visible lots. See `src/components/ParcelMapReportDialog.jsx:676–698` and `src/utils/parcelMapReport.js:47–49`, `:829` and `:882–898`. |
| Low | The report divided by a mapped total that the helper had already rounded to two decimals. Harvest entries also arrive normalized to two decimals. Early rounding can change the displayed percentage slightly and cannot account for the reported 20.1-point excess. Before the fix, `src/utils/parcelMapReport.js:67–78`. Entry precision is set in `src/utils/caneCalculations.js:113–145`. | **Fixed** for the aggregate percentage. The ratio uses the shared totals before report display rounding. The stored log precision and existing per-lot credit calculation still apply. See `src/utils/caneCalculations.js:753–755` and `:773–790`, and `src/utils/parcelMapReport.js:71–80`. |

### Hypothesis checks and follow-up

| Hypothesis | Result and evidence |
| --- | --- |
| Repeated entries or logs from earlier crop cycles or ratoons | **Confirmed that all normalized entries are summed without ID deduplication or a season filter.** Several distinct cuts on one lot are valid. The lot loader chooses one harvest-entry source, which rules out combining the dispatch, legacy and cached copies at load time. **Recommended, medium.** Compare the nine lots’ per-log IDs where available, dates and cut hectares before removing entries or changing the reporting window. The September cutoff belongs to the separate season-pacing metric. See `src/services/lotService.js:411–426`, `src/utils/caneCalculations.js:113–145`, `:239–255` and `:745–755`. |
| The same log is counted after a split or cut hole | **Ruled out for cut-hole code copying or appending logs.** The geometry edit saves the updated area and boundary while retaining the existing log list. That can leave older logged cuts measured against a smaller current lot. **Split behavior is unverified.** The client sends geometry to the split RPC and does not allocate its logs. The separate Draw Harvest Cut action attaches geometry to the last unmapped entry or appends a new one. **Recommended, medium.** Compare parent and child log IDs and the dates of any boundary edits before adjusting historical credit. See `src/services/lotService.js:1419–1439` and `:1442–1462`, `src/utils/cutHoleEngine.js:502–517`, and `src/components/ParcelMapView.jsx:4175–4216`. |
| Ongoing lots count at full area | **Ruled out.** Area credit comes from saved logs. A status or completion override can determine the legend category without crediting unlogged hectares. See `src/utils/caneCalculations.js:753–755`, `:846–863` and `:1027–1051`, and `src/utils/parcelMapReport.js:216–227`. |
| Hacienda and planter filters yield different lot sets | **Ruled out.** The map supplies lots selected by ID or from the active popup. Planter and hacienda names supply report text. Both metrics use the same selected lot objects. A plot from another hacienda can appear if explicitly selected and contributes to both totals. See `src/components/ParcelMapView.jsx:2221–2224` and `:2272–2299`, `src/components/ParcelMapReportDialog.jsx:676–709`, and `src/utils/parcelMapReport.js:51–80`. |
| Polygon math, units, coordinate order, or holes | **Ruled out as a report-side calculation error.** The report sums stored `areaHa` and logged hectares. It does not recompute polygon area. Drawn cuts use a local meter projection and divide square meters by 10,000. Leaflet/report positions are `[lat, lng]` and the split engine converts to GeoJSON `[lng, lat]`. The hole engine clips and reads its stored pairs in the same axis order, subtracts holes for net area, and can save a smaller `areaHa` while retaining historical logs. The nine lots’ stored units and boundary histories are unverified. See `src/services/lotService.js:359` and `:1453–1460`, `src/utils/caneCalculations.js:712–743`, `src/utils/parcelMapReport.js:120–146`, `src/utils/splitPolygonEngine.js:11–15`, and `src/utils/cutHoleEngine.js:8–15`, `:257–270` and `:285–308`. |
| Missing polygons or duplicate lots affect only one total | **Ruled out for missing stored boundaries.** The map gives a selected lot fallback geometry where necessary, then passes that lot to both totals. **Confirmed for duplicate IDs** between the pre-fix header and renderer, now fixed above. “pison 13” and “PISON #14b” in photos do not establish a shared lot ID. Distinct IDs for the same physical parcel require a data check. See `src/components/ParcelMapView.jsx:405–438` and `:2272–2284`, `src/components/ParcelMapReportDialog.jsx:676–698`, and `src/utils/parcelMapReport.js:47–49`. |
| No per-lot cap and legend counts use different lots | **Confirmed the missing cap.** The report now caps the credited hectares per lot and shows genuine logged overruns in the warning. **Ruled out separate lot sets for nine unique IDs under default text.** Legend counts measure status by plot, while harvested percentage is area-weighted. The duplicate/subset edge cases are fixed above. Deliberate text overrides in a saved draft can still replace displayed metric values. See `src/utils/parcelMapReport.js:216–227` and `:882–898`, and `src/components/ParcelMapReportDialog.jsx:698–709`. |

### Expected calculation

- Mapped ha = sum of stored positive `areaHa` across unique included lots. Harvested ha = sum of each of those lots’ logged cut hectares capped at its own mapped area, using the shared per-lot credit.
- Harvested % = 100 × harvested ha ÷ mapped ha, using the totals before display rounding. With no known mapped area, display “—”.

A synthetic nine-lot reproduction matched the reported inputs and exercised the corrected total, status counts, exclusions, and per-lot warnings. It also verified that an overrun remains visible when the overall harvest is below the mapped area. Production totals for the nine lots are unverified.

