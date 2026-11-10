import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAnalytics } from '../src/services/analyticsService.ts';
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
  const analytics = buildAnalytics([survey], () => []);
  assert.deepEqual(
    { occupied: analytics.total.occupied, observed: analytics.total.observed, unobserved: analytics.total.unobserved, seats: analytics.total.seats, rate: analytics.total.rate },
    { occupied: 1, observed: 3, unobserved: 1, seats: 4, rate: 33 }
  );
  assert.equal(analytics.seats.length, 4);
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
  const analytics = buildAnalytics([survey], () => []);
  assert.equal(analytics.total.rate, null);
  assert.equal(analytics.total.observed, 0);
  assert.equal(analytics.seats.length, 1);
  assert.equal(analytics.seats[0].rate, null);
});
