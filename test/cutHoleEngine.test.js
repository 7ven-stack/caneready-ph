import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCutHoleToLot,
  computeCutGeometry,
  restoreLotFromHoles,
  snapExistingHolesToOuterEdge,
} from '../src/utils/cutHoleEngine.js';

function rectangle(south, west, north, east) {
  return [[south, west], [south, east], [north, east], [north, west]].map(
    ([lat, lng]) => [10.8 + lat / 10000, 123 + lng / 10000]
  );
}

const coordinates = rectangle(0, 0, 20, 20);
const parcel = { id: 'LOT-001', coordinates, areaHa: 4.84 };

test('a cut snapped to the border subtracts the notch in either drawing direction', () => {
  const notch = rectangle(3, 15, 10, 20);
  for (const points of [notch, [...notch].reverse()]) {
    const cut = computeCutGeometry(parcel, points);
    assert.equal(cut.mode, 'edge-clip');
    assert.equal(cut.nextAreaHa, 4.42);
    assert.equal(cut.holeAreaHa, 0.42);
    assert.deepEqual(cut.holes, []);
  }
});

test('duplicate holes are rejected and overlapping holes remove only new ground', () => {
  const firstHole = rectangle(4, 4, 10, 10);
  const first = computeCutGeometry(parcel, firstHole);
  assert.equal(first.nextAreaHa, 4.41);
  assert.equal(computeCutGeometry(parcel, firstHole, first.holes).ok, false);

  const overlap = computeCutGeometry(parcel, rectangle(6, 6, 12, 12), first.holes);
  assert.equal(overlap.nextAreaHa, 4.16);
  assert.equal(overlap.holes.length, 1);
});

test('a cut through the entire width preserves both remaining pieces', () => {
  const cut = computeCutGeometry(parcel, rectangle(7, -1, 13, 21));
  assert.equal(cut.multiCoordinates.length, 2);
  assert.equal(cut.nextAreaHa, 3.39);
  assert.equal(computeCutGeometry(parcel, rectangle(-1, -1, 21, 21)).ok, false);
});

test('resetting a cut on a secondary slice restores all rings and the saved acreage', () => {
  const secondSlice = rectangle(0, 25, 20, 45);
  const merged = { ...parcel, multiCoordinates: [coordinates, secondSlice], areaHa: 9.68 };
  const cut = applyCutHoleToLot(merged, rectangle(3, 40, 10, 46));
  assert.equal(cut.nextAreaHa, 9.26);
  const restored = restoreLotFromHoles(cut.updatedLot);
  assert.deepEqual(restored.updatedLot.multiCoordinates, merged.multiCoordinates);
  assert.equal(restored.nextAreaHa, merged.areaHa);
});

test('snapping an older hole near the border leaves a notch', () => {
  const result = snapExistingHolesToOuterEdge(parcel, [rectangle(3, 15, 10, 19.8)]);
  assert.equal(result.fixedCount, 1);
  assert.equal(result.nextAreaHa, 4.42);
  assert.deepEqual(result.holes, []);
});
