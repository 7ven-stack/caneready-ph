import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import {
  PLANTING_TO_HARVEST_MONTHS,
  ageBand,
  ageInMonths,
  computePlantingTableKpis,
  daysUntilExpectedHarvest,
  evaluatePlantingField,
  expectedHarvestDate,
  findMatchingPlantingField,
  groupPlantingFieldsForSidebar,
  harvestHorizonBand,
} from '../src/utils/plantingCalculations.js';
import {
  PLANTING_PROJECTS_ADMIN_ONLY,
  canAccessPlantingProjects,
} from '../src/utils/plantingAccess.js';

let mockSessionUser = null;
let dbMutationCalls = 0;

globalThis.__plantingTestSupabase = {
  auth: {
    getSession: async () => ({
      data: { session: mockSessionUser ? { user: mockSessionUser } : null },
    }),
  },
  from: () => {
    dbMutationCalls += 1;
    throw new Error('Supabase.from should not be called for blocked read-only writes');
  },
};

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '../supabaseClient.js') {
      const mock = 'export const supabase = globalThis.__plantingTestSupabase;';
      return { url: 'data:text/javascript,' + encodeURIComponent(mock), shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const plantingService = await import('../src/services/plantingService.js');
hooks.deregister();

const TODAY = new Date('2026-12-07T12:00:00+08:00');

test('plantingCalculations computes age, expected harvest date, age bands, and field evaluation', () => {
  assert.equal(PLANTING_TO_HARVEST_MONTHS, 12);

  // Age in whole months (anniversary day handling + future date clamped to 0)
  assert.equal(ageInMonths('2026-06-07', TODAY), 6);
  assert.equal(ageInMonths('2026-06-08', TODAY), 5);
  assert.equal(ageInMonths('2027-01-15', TODAY), 0);
  assert.equal(ageInMonths(null, TODAY), null);

  // Expected harvest date + leap-year clamping
  assert.equal(expectedHarvestDate('2026-03-15'), '2027-03-15');
  assert.equal(expectedHarvestDate('2024-02-29'), '2025-02-28');
  assert.equal(expectedHarvestDate(''), null);

  // Age bands
  assert.equal(ageBand(0).key, '0-3');
  assert.equal(ageBand(2).key, '0-3');
  assert.equal(ageBand(3).key, '3-6');
  assert.equal(ageBand(6).key, '6-9');
  assert.equal(ageBand(9).key, '9+');
  assert.equal(ageBand(14).key, '9+');

  // Harvest horizon bands
  assert.equal(harvestHorizonBand(1).key, 'due-soon');
  assert.equal(harvestHorizonBand(5).key, 'mid-horizon');
  assert.equal(harvestHorizonBand(8).key, 'growing');
  assert.equal(harvestHorizonBand(11).key, 'early');

  // Field evaluation auto-derives expectedHarvestDate & polygon area when areaHa is missing
  const square = [
    [10.81, 123.01],
    [10.81, 123.011],
    [10.811, 123.011],
    [10.811, 123.01],
  ];
  const evaluated = evaluatePlantingField(
    {
      id: 'pf-1',
      planterName: 'Juan Dela Cruz',
      plantingDate: '2026-02-07',
      coordinates: square,
    },
    TODAY
  );
  assert.equal(evaluated.ageMonths, 10);
  assert.equal(evaluated.ageBandKey, '9+');
  assert.equal(evaluated.expectedHarvestDate, '2027-02-07');
  assert.ok(evaluated.areaHa > 0);
  assert.equal(daysUntilExpectedHarvest('2026-12-27', TODAY), 20);
});

test('computePlantingTableKpis sums totals, average age, and due 30/60/90d buckets', () => {
  const fields = [
    evaluatePlantingField({ id: '1', areaHa: 10, plantingDate: '2026-01-01', expectedHarvestDate: '2026-12-20' }, TODAY), // 13d -> due30
    evaluatePlantingField({ id: '2', areaHa: 20, plantingDate: '2026-02-01', expectedHarvestDate: '2027-01-20' }, TODAY), // 44d -> due60
    evaluatePlantingField({ id: '3', areaHa: 30, plantingDate: '2026-03-01', expectedHarvestDate: '2027-02-20' }, TODAY), // 75d -> due90
    evaluatePlantingField({ id: '4', areaHa: 40, plantingDate: '2026-09-01', expectedHarvestDate: '2027-09-01' }, TODAY), // >90d
  ];

  const kpis = computePlantingTableKpis(fields, TODAY);
  assert.equal(kpis.totalFields, 4);
  assert.equal(kpis.totalHa, 100);
  assert.equal(kpis.due30.count, 1);
  assert.equal(kpis.due30.ha, 10);
  assert.equal(kpis.due30.pct, 10);
  assert.equal(kpis.due60.count, 1);
  assert.equal(kpis.due60.ha, 20);
  assert.equal(kpis.due90.count, 1);
  assert.equal(kpis.due90.ha, 30);
  assert.equal(kpis.datedCount, 4);
  assert.equal(kpis.avgAgeMonths, 8.3);
});

test('canAccessPlantingProjects defaults to admin-only via single feature gate flag', () => {
  assert.equal(PLANTING_PROJECTS_ADMIN_ONLY, true);
  assert.equal(canAccessPlantingProjects({ isReadOnly: false }), true);
  assert.equal(canAccessPlantingProjects({ isReadOnly: true }), false);
  assert.equal(canAccessPlantingProjects({ isReadOnly: true, adminOnly: false }), true);
  assert.equal(Object.hasOwn(plantingService, 'deleteProject'), false);
});

test('plantingService read-only guard blocks every write function without touching Supabase', async () => {
  const samplePoly = [
    [10.81, 123.01],
    [10.81, 123.02],
    [10.82, 123.02],
  ];
  const sampleField = {
    id: 'field-1',
    projectId: 'proj-1',
    planterName: 'Sample',
    coordinates: samplePoly,
    multiCoordinates: [samplePoly, samplePoly],
    areaHa: 5,
  };

  for (const sessionUser of [
    { id: 'ro-1', email: 'viewer@hpco.test', app_metadata: { role: 'readonly' } },
    null,
  ]) {
    mockSessionUser = sessionUser;
    dbMutationCalls = 0;

    const results = await Promise.all([
      plantingService.createProject({ name: 'New Crop 2027' }),
      plantingService.renameProject('proj-1', { name: 'Renamed' }),
      plantingService.archiveProject('proj-1'),
      plantingService.createField('proj-1', { planterName: 'Test', coordinates: samplePoly }),
      plantingService.updateField('field-1', { planterName: 'Updated' }),
      plantingService.deleteField('field-1'),
      plantingService.mergeFields('proj-1', [sampleField, { ...sampleField, id: 'field-2' }]),
      plantingService.unmergeField('proj-1', sampleField),
      plantingService.splitField('proj-1', sampleField, [samplePoly, samplePoly]),
      plantingService.applyFieldCut(sampleField, { ok: true, areaHa: 4, coordinates: samplePoly }),
      plantingService.resetFieldCut(sampleField),
      plantingService.createFieldsBatch('proj-1', [{ planterName: 'Batch', coordinates: samplePoly }]),
    ]);

    for (const res of results) {
      assert.equal(res.ok, false);
      assert.match(res.error, /read-only/i);
    }
    assert.equal(dbMutationCalls, 0);
  }
});

test('groupPlantingFieldsForSidebar normalizes City (Brgy.) case-insensitively and falls back to Hacienda then Unassigned', () => {
  const fields = [
    { id: 'f1', city: 'Silay City', barangay: 'Brgy. Guinhalaran', hacienda: 'Hda. A', areaHa: 2.5 },
    { id: 'f2', city: '  silay   city ', barangay: 'GUINHALARAN', hacienda: 'Hda. B', areaHa: 1.5 },
    { id: 'f3', city: 'SILAY CITY', barangay: 'brgy, guinhalaran', areaHa: 1.0 },
    { id: 'f4', city: 'Talisay City', barangay: '', areaHa: 3.0 },
    { id: 'f5', city: '', barangay: '', hacienda: 'Hda. Carmen', areaHa: 4.0 },
    { id: 'f6', city: ' ', barangay: '', hacienda: '  hda. carmen ', areaHa: 2.0 },
    { id: 'f7', city: '', barangay: '', hacienda: '', areaHa: 1.25 },
  ];

  const groups = groupPlantingFieldsForSidebar(fields);
  assert.deepEqual(
    groups.map((g) => ({ name: g.name, count: g.fields.length, totalHa: g.totalHa })),
    [
      { name: 'Hda. Carmen', count: 2, totalHa: 6 },
      { name: 'Silay City (Brgy. Guinhalaran)', count: 3, totalHa: 5 },
      { name: 'Talisay City (All Brgy.)', count: 1, totalHa: 3 },
      { name: 'Unassigned', count: 1, totalHa: 1.25 },
    ]
  );
});

test('findMatchingPlantingField matches city, barangay, and id in addition to planter, hacienda, and variety', () => {
  const fields = [
    {
      id: 'PF-2026-0042',
      planterName: 'Juan Dela Cruz',
      hacienda: 'Hda. Esperanza',
      variety: 'VMC 84-524',
      barangay: 'Brgy. E. Lopez',
      city: 'Silay City',
    },
    {
      id: 'PF-2026-0099',
      planterName: 'Maria Santos',
      hacienda: 'Hda. Paz',
      variety: 'Phil 99-1793',
      barangay: 'Brgy. Matab-ang',
      city: 'Talisay City',
    },
  ];

  assert.equal(findMatchingPlantingField(fields, '0099')?.id, 'PF-2026-0099');
  assert.equal(findMatchingPlantingField(fields, 'matab-ang')?.id, 'PF-2026-0099');
  assert.equal(findMatchingPlantingField(fields, 'TALISAY')?.id, 'PF-2026-0099');
  assert.equal(findMatchingPlantingField(fields, 'e. lopez')?.id, 'PF-2026-0042');
  assert.equal(findMatchingPlantingField(fields, '84-524')?.id, 'PF-2026-0042');
  assert.equal(findMatchingPlantingField(fields, 'nonexistent'), null);
});
