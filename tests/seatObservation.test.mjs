import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAnalytics, buildFurnitureHeatmap } from '../src/services/analyticsService.ts';
import {
  countSeatObservations,
  getSeatObservation,
  setSeatObservation
} from '../src/services/seatObservation.ts';

test('new seat states distinguish unobserved, unoccupied, and occupied', () => {
  const seat = { occupied: false, activity: [] };
  assert.equal(getSeatObservation(setSeatObservation(seat, 'not-observed')), 'not-observed');
  assert.equal(getSeatObservation(setSeatObservation(seat, 'unoccupied')), 'unoccupied');
  assert.equal(getSeatObservation(setSeatObservation(seat, 'occupied')), 'occupied');
  assert.deepEqual(countSeatObservations([
    setSeatObservation(seat, 'not-observed'),
    setSeatObservation(seat, 'unoccupied'),
    setSeatObservation(seat, 'occupied')
  ]), { occupied: 1, observed: 2 });
});

test('legacy occupied booleans remain observed with their historical values', () => {
  assert.equal(getSeatObservation({ occupied: true }), 'occupied');
  assert.equal(getSeatObservation({ occupied: false }), 'unoccupied');
});

test('analytics excludes unobserved seats from the occupancy denominator', () => {
  const survey = {
    id: 'survey-1',
    title: 'Test',
    surveyor: 'Surveyor',
    createdAt: '2026-01-01T00:00:00.000Z',
    floorId: 1,
    floorName: 'Floor 1',
    furniture: [{
      id: 'table-1',
      x: 5,
      y: 5,
      typeId: 1,
      whiteboard: [],
      seats: [
        { occupied: false, observation: 'not-observed', activity: [] },
        { occupied: false, observation: 'unoccupied', activity: [] },
        { occupied: true, observation: 'occupied', activity: [] },
        { occupied: false, activity: [] }
      ]
    }]
  };
  const analytics = buildAnalytics([survey], () => [], [{ ftype: 1, name: 'Rectangle Table', seats: 4, image: '' }]);
  assert.deepEqual(
    { occupied: analytics.total.occupied, observed: analytics.total.observed, unobserved: analytics.total.unobserved, seats: analytics.total.seats, rate: analytics.total.rate },
    { occupied: 1, observed: 3, unobserved: 1, seats: 4, rate: 33 }
  );
  assert.equal(analytics.seats.length, 4);
  assert.equal(analytics.furniture[0].id, 'Floor 1|table-1');
  assert.equal(analytics.furniture[0].name, 'Rectangle Table');
  assert.ok(analytics.seats.some(seat => seat.name === 'Rectangle Table · Seat 1'));
});

test('analytics reports no rate when there are no observed seats', () => {
  const survey = {
    id: 'survey-1',
    title: 'Test',
    surveyor: 'Surveyor',
    createdAt: '2026-01-01T00:00:00.000Z',
    floorId: 1,
    floorName: 'Floor 1',
    furniture: [{
      id: 'table-1',
      x: 5,
      y: 5,
      typeId: 1,
      whiteboard: [],
      seats: [{ occupied: false, observation: 'not-observed', activity: [] }]
    }]
  };
  const analytics = buildAnalytics([survey], () => [], [{ ftype: 1, name: 'Rectangle Table', seats: 4, image: '' }]);
  assert.equal(analytics.total.rate, null);
  assert.equal(analytics.total.observed, 0);
  assert.equal(analytics.seats.length, 1);
  assert.equal(analytics.seats[0].rate, null);
});

test('furniture heatmap flags extra seats and occupants and compares similar-time prior surveys', () => {
  const makeSurvey = (id, createdAt, occupied, seatCount = 4) => ({
    id,
    title: id,
    surveyor: 'Surveyor',
    createdAt,
    floorId: 1,
    floorName: 'Floor 1',
    furniture: [{
      id: 'table-1',
      x: 5,
      y: 5,
      typeId: 1,
      whiteboard: [],
      seats: Array.from({ length: seatCount }, (_, index) => ({
        occupied: index < occupied,
        observation: index < occupied ? 'occupied' : 'unoccupied',
        activity: []
      }))
    }]
  });
  const surveys = [
    makeSurvey('previous-1', '2026-01-02T14:15:00.000Z', 2),
    makeSurvey('previous-2', '2026-01-01T14:10:00.000Z', 4),
    makeSurvey('outside-window', '2026-01-01T12:00:00.000Z', 1),
    makeSurvey('reference', '2026-01-02T15:00:00.000Z', 6, 6)
  ];
  const heatmap = buildFurnitureHeatmap(surveys, [
    { ftype: 1, name: 'Rectangle Table', seats: 4, image: '' }
  ]);
  assert.equal(heatmap.referenceSurvey.id, 'reference');
  assert.deepEqual(heatmap.comparisonSurveys.map(survey => survey.id), ['previous-1', 'previous-2']);
  assert.deepEqual(
    {
      name: heatmap.furniture[0].name,
      capacity: heatmap.furniture[0].capacity,
      seatCount: heatmap.furniture[0].seatCount,
      occupied: heatmap.furniture[0].occupied,
      extraSeats: heatmap.furniture[0].extraSeats,
      occupiedExcess: heatmap.furniture[0].occupiedExcess,
      previousAverage: heatmap.furniture[0].previousAverage,
      previousSamples: heatmap.furniture[0].previousSamples
    },
    {
      name: 'Rectangle Table',
      capacity: 4,
      seatCount: 6,
      occupied: 6,
      extraSeats: 2,
      occupiedExcess: 2,
      previousAverage: 3,
      previousSamples: 2
    }
  );
});

test('furniture heatmap matches similar times across midnight and skips invalid timestamps', () => {
  const survey = (id, createdAt, occupied) => ({
    id,
    title: id,
    surveyor: 'Surveyor',
    createdAt,
    floorId: 1,
    floorName: 'Floor 1',
    furniture: [{
      id: 'chair-1',
      x: 5,
      y: 5,
      typeId: 1,
      whiteboard: [],
      seats: [{ occupied, observation: occupied ? 'occupied' : 'unoccupied', activity: [] }]
    }]
  });
  const heatmap = buildFurnitureHeatmap([
    survey('previous', '2026-01-01T23:30:00.000Z', 1),
    survey('invalid', 'not-a-date', 0),
    survey('reference', '2026-01-02T00:15:00.000Z', 0)
  ], [{ ftype: 1, name: 'Chair', seats: 1, image: '' }]);
  assert.deepEqual(heatmap.comparisonSurveys.map(item => item.id), ['previous']);
  assert.equal(heatmap.furniture[0].previousAverage, 1);
});
