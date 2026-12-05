import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOutletProximity } from '../src/services/analyticsService.ts';

function survey(overrides = {}) {
  return {
    id: 'survey-1',
    title: 'Snapshot',
    surveyor: 'Surveyor',
    createdAt: '2026-06-01T12:00:00.000Z',
    floorId: 1,
    floorName: 'Floor 1',
    furniture: [],
    ...overrides
  };
}

function item(id, x, seats) {
  return {
    id,
    x,
    y: 0,
    typeId: 1,
    whiteboard: [],
    seats
  };
}

function seat(observation) {
  return {
    occupied: observation === 'occupied',
    observation,
    activity: []
  };
}

test('outlet proximity aggregates filtered surveys with their own outlet snapshots', () => {
  const first = survey({
    id: 'first',
    outlets: [
      { id: 'usable', x: 0, y: 0, status: 'usable' },
      { id: 'broken', x: 50, y: 0, status: 'not-working' },
      { id: 'unknown', x: 50, y: 0, status: 'unknown' }
    ],
    extraOccupantsByFurniture: { 'near-table': 8 },
    furniture: [
      item('near-table', 50, [seat('occupied'), seat('not-observed')]),
      item('middle-table', 50.1, [seat('unoccupied')]),
      item('middle-boundary', 100, [seat('occupied')]),
      item('far-table', 100.1, [seat('unoccupied')]),
      item('invalid-position', Number.NaN, [seat('occupied')])
    ]
  });
  const second = survey({
    id: 'second',
    outlets: [{ id: 'moved-usable', x: 200, y: 0, status: 'usable' }],
    furniture: [item('moved-table', 220, [seat('unoccupied')])]
  });
  const missing = survey({
    id: 'missing',
    furniture: [item('excluded-table', 0, [seat('occupied')])]
  });
  const malformed = survey({
    id: 'malformed',
    outlets: [
      { id: 'usable', x: 0, y: 0, status: 'usable' },
      { id: 'invalid-position', x: Number.NaN, y: 0, status: 'usable' },
      { id: 'invalid-status', x: 50, y: 0, status: 'broken' }
    ],
    furniture: [item('excluded-table', 0, [seat('occupied')])]
  });
  const result = buildOutletProximity([first, second, missing, malformed]);

  assert.equal(result.availability, 'available');
  assert.deepEqual(
    {
      totalSurveys: result.totalSurveys,
      eligibleSurveys: result.eligibleSurveys,
      missingSnapshotSurveys: result.missingSnapshotSurveys,
      knownEmptySurveys: result.knownEmptySurveys,
      noUsableOutletSurveys: result.noUsableOutletSurveys,
      malformedOutletSurveys: result.malformedOutletSurveys,
      malformedOutlets: result.malformedOutlets,
      usable: result.usableOutlets,
      notWorking: result.notWorkingOutlets,
      unknown: result.unknownOutlets,
      total: result.totalOutlets,
      observedSeats: result.observedSeats,
      excludedObservedSeats: result.excludedObservedSeats
    },
    {
      totalSurveys: 4,
      eligibleSurveys: 2,
      missingSnapshotSurveys: 1,
      knownEmptySurveys: 0,
      noUsableOutletSurveys: 0,
      malformedOutletSurveys: 1,
      malformedOutlets: 2,
      usable: 2,
      notWorking: 1,
      unknown: 1,
      total: 4,
      observedSeats: 5,
      excludedObservedSeats: 1
    }
  );
  assert.deepEqual(result.bands.map(({ id, observedSeats, occupiedSeats, rate }) => ({
    id,
    observedSeats,
    occupiedSeats,
    rate
  })), [
    { id: 'near', observedSeats: 2, occupiedSeats: 1, rate: 50 },
    { id: 'middle', observedSeats: 2, occupiedSeats: 1, rate: 50 },
    { id: 'far', observedSeats: 1, occupiedSeats: 0, rate: 0 }
  ]);
});

test('outlet proximity preserves unavailable, known-empty, and no-usable states without eligible surveys', () => {
  const unavailable = buildOutletProximity([survey({
    furniture: [item('table', 0, [seat('occupied')])]
  })]);
  assert.equal(unavailable.availability, 'unavailable');
  assert.equal(unavailable.observedSeats, 0);
  assert.equal(unavailable.missingSnapshotSurveys, 1);
  const noOutlets = buildOutletProximity([survey({
    outlets: [],
    furniture: [item('table', 0, [seat('occupied')])]
  })]);
  assert.equal(noOutlets.availability, 'none');
  assert.equal(noOutlets.knownEmptySurveys, 1);
  assert.equal(noOutlets.observedSeats, 0);

  const noUsable = buildOutletProximity([survey({
    outlets: [
      { id: 'broken', x: 1, y: 2, status: 'not-working' },
      { id: 'unknown', x: 3, y: 4, status: 'unknown' }
    ],
    furniture: [item('table', 0, [seat('occupied')])]
  })]);

  assert.equal(noUsable.availability, 'no-usable-outlets');
  assert.equal(noUsable.noUsableOutletSurveys, 1);
  assert.equal(noUsable.observedSeats, 0);
  assert.ok(noUsable.bands.every(band =>
    band.observedSeats === 0 && band.rate === null
  ));

  const mixed = buildOutletProximity([
    survey({ id: 'missing' }),
    survey({ id: 'empty', outlets: [] }),
    survey({
      id: 'no-usable',
      outlets: [{ id: 'broken', x: 0, y: 0, status: 'not-working' }]
    })
  ]);
  assert.equal(mixed.availability, 'mixed');
  assert.equal(mixed.totalSurveys, 3);
  assert.equal(mixed.missingSnapshotSurveys, 1);
  assert.equal(mixed.knownEmptySurveys, 1);
  assert.equal(mixed.noUsableOutletSurveys, 1);

  const malformed = buildOutletProximity([survey({
    outlets: [{ id: 'invalid-coordinate', x: Number.NaN, y: 0, status: 'usable' }]
  })]);
  assert.equal(malformed.availability, 'malformed');
  assert.equal(malformed.malformedOutletSurveys, 1);
  assert.equal(malformed.malformedOutlets, 1);

  const malformedSnapshot = buildOutletProximity([survey({ outlets: null })]);
  assert.equal(malformedSnapshot.availability, 'malformed');
  assert.equal(malformedSnapshot.malformedOutletSurveys, 1);
});
