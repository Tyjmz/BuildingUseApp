import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAnalytics,
  buildAreaReadings,
  buildFurnitureHeatmap
} from '../src/services/analyticsService.ts';
import {
  adjustSurveyItemOccupancy,
  countSeatObservations,
  getSeatObservation,
  setSeatObservation,
  toggleSeatObservation,
  toggleSeatObservationRange
} from '../src/services/seatObservation.ts';
import { summarizeSurvey } from '../src/services/spaceUseService.ts';

test('seat toggle marks available seats occupied and occupied seats unoccupied', () => {
  const seat = { occupied: false, activity: [] };
  const occupied = toggleSeatObservation(seat);
  assert.equal(getSeatObservation(occupied), 'occupied');
  assert.equal(occupied.occupied, true);
  assert.equal(getSeatObservation(toggleSeatObservation(occupied)), 'unoccupied');
  assert.equal(getSeatObservation(toggleSeatObservation(
    setSeatObservation(seat, 'not-observed')
  )), 'occupied');
});

test('seat selection toggles occupancy for all seats through the selected seat', () => {
  const seats = Array.from({ length: 4 }, () => ({
    occupied: false,
    observation: 'not-observed',
    activity: []
  }));

  const occupiedThroughSeatThree = toggleSeatObservationRange(seats, 2);
  assert.deepEqual(
    occupiedThroughSeatThree.map(getSeatObservation),
    ['occupied', 'occupied', 'occupied', 'not-observed']
  );

  const unoccupiedThroughSeatThree = toggleSeatObservationRange(
    occupiedThroughSeatThree,
    2
  );
  assert.deepEqual(
    unoccupiedThroughSeatThree.map(getSeatObservation),
    ['unoccupied', 'unoccupied', 'unoccupied', 'not-observed']
  );
});

test('occupied-seat controls preserve capacity and track survey-only over-capacity occupants', () => {
  const createSeat = () => ({ occupied: false, observation: 'not-observed', activity: [] });
  const seats = [
    setSeatObservation(createSeat(), 'occupied'),
    setSeatObservation(createSeat(), 'unoccupied'),
    createSeat(),
    setSeatObservation(createSeat(), 'unoccupied')
  ];

  const incremented = adjustSurveyItemOccupancy(seats, 0, 1);
  assert.equal(incremented.seats.length, 4);
  assert.equal(countSeatObservations(incremented.seats).occupied, 2);
  assert.equal(getSeatObservation(incremented.seats[1]), 'occupied');
  assert.equal(getSeatObservation(incremented.seats[2]), 'not-observed');
  assert.equal(incremented.extraOccupants, 0);
  assert.equal(getSeatObservation(seats[2]), 'not-observed');

  const full = Array.from({ length: 3 }, () =>
    setSeatObservation(createSeat(), 'occupied')
  );
  const overCapacity = adjustSurveyItemOccupancy(full, 0, 1);
  assert.equal(overCapacity.seats.length, 3);
  assert.equal(countSeatObservations(overCapacity.seats).occupied, 3);
  assert.equal(overCapacity.extraOccupants, 1);

  const incrementedOverCapacity = adjustSurveyItemOccupancy(
    overCapacity.seats,
    overCapacity.extraOccupants,
    1
  );
  assert.equal(incrementedOverCapacity.extraOccupants, 2);
  const decrementedOverCapacity = adjustSurveyItemOccupancy(
    incrementedOverCapacity.seats,
    incrementedOverCapacity.extraOccupants,
    -1
  );
  assert.equal(decrementedOverCapacity.seats.length, 3);
  assert.equal(decrementedOverCapacity.extraOccupants, 1);
  assert.equal(countSeatObservations(decrementedOverCapacity.seats).occupied, 3);
});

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

test('analytics measures occupancy against total available seat capacity', () => {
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
    { occupied: 1, observed: 3, unobserved: 1, seats: 4, rate: 25 }
  );
  assert.equal(analytics.floors[0].rate, 25);
  assert.equal(analytics.seats.length, 4);
  assert.equal(analytics.furniture[0].id, 'Floor 1|table-1');
  assert.equal(analytics.furniture[0].name, 'Rectangle Table');
  assert.ok(analytics.seats.some(seat => seat.name === 'Rectangle Table · Seat 1'));
});

test('saved survey occupancy uses all available seats rather than only observed seats', () => {
  const survey = {
    id: 'survey-partial-observations',
    title: 'Partial observations',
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
      seats: Array.from({ length: 209 }, (_, index) => ({
        occupied: index < 67,
        observation: index < 67 ? 'occupied' : 'not-observed',
        activity: []
      }))
    }]
  };

  const summary = summarizeSurvey(survey);

  assert.equal(summary.occupied, 67);
  assert.equal(summary.observed, 67);
  assert.equal(summary.seats, 209);
  assert.equal(summary.occupancy, 32);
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
  assert.equal(analytics.furniture[0].rate, null);
});

test('analytics includes survey areas that have no furniture readings', () => {
  const region = {
    id: 'quiet-room',
    name: 'Quiet room',
    room: 'Room 1',
    points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  };
  const survey = {
    id: 'survey-empty-area',
    title: 'No area readings',
    surveyor: 'Surveyor',
    createdAt: '2026-01-01T00:00:00.000Z',
    floorId: 1,
    floorName: 'Floor 1',
    regions: [region],
    furniture: []
  };

  const analytics = buildAnalytics([survey], () => []);

  assert.equal(analytics.areas.length, 1);
  assert.equal(analytics.areas[0].name, 'Quiet room');
  assert.equal(analytics.areas[0].observed, 0);
  assert.equal(analytics.areas[0].rate, null);
});

test('analytics includes survey-only occupants without increasing available seat capacity', () => {
  const survey = {
    id: 'survey-over-capacity',
    title: 'Over capacity',
    surveyor: 'Surveyor',
    createdAt: '2026-01-01T00:00:00.000Z',
    floorId: 1,
    floorName: 'Floor 1',
    extraOccupantsByFurniture: { 'table-1': 3 },
    furniture: [{
      id: 'table-1',
      x: 5,
      y: 5,
      typeId: 1,
      whiteboard: [],
      seats: Array.from({ length: 3 }, () => ({
        occupied: true,
        observation: 'occupied',
        activity: []
      }))
    }]
  };
  const analytics = buildAnalytics([survey], () => [], [
    { ftype: 1, name: 'Study table' }
  ]);
  assert.equal(analytics.total.occupied, 6);
  assert.equal(analytics.total.seats, 3);
  assert.equal(analytics.total.rate, 200);
  assert.equal(analytics.furniture[0].occupied, 6);
  assert.equal(analytics.furniture[0].seats, 3);
  assert.equal(analytics.furniture[0].name, 'Study table');
  assert.equal(analytics.seats[0].name, 'Study table · Seat 1');
});

test('area readings use the smallest overlapping region and include survey-only occupants', () => {
  const outer = {
    id: 'outer',
    name: 'Main room',
    room: 'Main',
    points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }]
  };
  const inner = {
    id: 'inner',
    name: 'Quiet corner',
    room: 'Corner',
    points: [{ x: 3, y: 3 }, { x: 10, y: 3 }, { x: 10, y: 10 }, { x: 3, y: 10 }]
  };
  const survey = {
    id: 'survey-area-readings',
    title: 'Area readings',
    surveyor: 'Surveyor',
    createdAt: '2026-01-01T00:00:00.000Z',
    floorId: 1,
    floorName: 'Floor 1',
    regions: [outer, inner],
    extraOccupantsByFurniture: { 'table-1': 3 },
    furniture: [
      {
        id: 'table-1',
        x: 5,
        y: 5,
        typeId: 1,
        whiteboard: [],
        seats: Array.from({ length: 3 }, () => ({
          occupied: true,
          observation: 'occupied',
          activity: []
        }))
      },
      {
        id: 'chair-1',
        x: 15,
        y: 15,
        typeId: 2,
        whiteboard: [],
        seats: [{ occupied: false, observation: 'unoccupied', activity: [] }]
      },
      {
        id: 'table-2',
        x: 6,
        y: 6,
        typeId: 10,
        whiteboard: [],
        seats: [
          { occupied: true, observation: 'occupied', activity: [] },
          { occupied: false, observation: 'unoccupied', activity: [] }
        ]
      }
    ]
  };

  const readings = buildAreaReadings(
    [survey],
    'inner',
    () => [],
    [
      { ftype: 1, name: 'Study table', catalogTypeId: 1 },
      { ftype: 10, name: 'Study table', catalogTypeId: 1 },
      { ftype: 2, name: 'Study chair', catalogTypeId: 2 }
    ]
  );

  assert.equal(readings.length, 1);
  assert.equal(readings[0].name, 'Study table');
  assert.equal(readings[0].occupied, 7);
  assert.equal(readings[0].seats, 5);
  assert.equal(readings[0].samples, 2);
  assert.equal(readings[0].rate, 140);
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

test('furniture heatmap includes survey-only occupants when flagging capacity', () => {
  const survey = {
    id: 'over-capacity',
    title: 'Over capacity',
    surveyor: 'Surveyor',
    createdAt: '2026-01-02T14:15:00.000Z',
    floorId: 1,
    floorName: 'Floor 1',
    extraOccupantsByFurniture: { 'table-1': 3 },
    furniture: [{
      id: 'table-1',
      x: 5,
      y: 5,
      typeId: 1,
      whiteboard: [],
      seats: Array.from({ length: 3 }, () => ({
        occupied: true,
        observation: 'occupied',
        activity: []
      }))
    }]
  };
  const heatmap = buildFurnitureHeatmap([survey], [
    { ftype: 1, name: 'Study table', seats: 3, image: '' }
  ]);

  assert.equal(heatmap.furniture[0].occupied, 6);
  assert.equal(heatmap.furniture[0].occupiedExcess, 3);
});
