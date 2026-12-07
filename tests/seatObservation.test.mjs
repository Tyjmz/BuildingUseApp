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
  isOverCapacity,
  setSeatObservation,
  toggleSeatObservation,
  toggleSeatObservationAt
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

test('selecting an empty seat fills through it, while deselecting clears only that seat', () => {
  const seats = [
    setSeatObservation({ occupied: false, activity: [] }, 'occupied'),
    setSeatObservation({ occupied: false, activity: [] }, 'not-observed'),
    setSeatObservation({ occupied: false, activity: [] }, 'unoccupied'),
    setSeatObservation({ occupied: false, activity: [] }, 'unoccupied'),
    setSeatObservation({ occupied: false, activity: [] }, 'not-observed')
  ];

  const toggled = toggleSeatObservationAt(seats, 3);
  assert.deepEqual(
    toggled.map(getSeatObservation),
    ['occupied', 'occupied', 'occupied', 'occupied', 'not-observed']
  );
  assert.deepEqual(
    seats.map(getSeatObservation),
    ['occupied', 'not-observed', 'unoccupied', 'unoccupied', 'not-observed']
  );

  assert.deepEqual(
    toggleSeatObservationAt(toggled, 3).map(getSeatObservation),
    ['occupied', 'occupied', 'occupied', 'unoccupied', 'not-observed']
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

test('occupant controls add and remove overflow seats above catalog capacity', () => {
  const createSeat = () => ({
    occupied: false,
    observation: 'not-observed',
    activity: []
  });
  const seats = Array.from({ length: 2 }, () =>
    setSeatObservation(createSeat(), 'occupied')
  );

  const increased = adjustSurveyItemOccupancy(seats, 0, 1, 2, createSeat);
  assert.equal(increased.seats.length, 3);
  assert.equal(increased.extraOccupants, 0);
  assert.equal(countSeatObservations(increased.seats).occupied, 3);
  assert.equal(isOverCapacity(countSeatObservations(increased.seats).occupied, 2), true);

  const decreased = adjustSurveyItemOccupancy(increased.seats, 0, -1, 2, createSeat);
  assert.equal(decreased.seats.length, 2);
  assert.equal(countSeatObservations(decreased.seats).occupied, 2);
  assert.equal(decreased.extraOccupants, 0);

  const unoccupied = adjustSurveyItemOccupancy(decreased.seats, 0, -1, 2, createSeat);
  assert.equal(unoccupied.seats.length, 2);
  assert.equal(countSeatObservations(unoccupied.seats).occupied, 1);

  const withEmptyOverflowSeat = [
    ...increased.seats.slice(0, 2),
    setSeatObservation(increased.seats[2], 'unoccupied')
  ];
  const removedEmptyOverflow = adjustSurveyItemOccupancy(
    withEmptyOverflowSeat,
    0,
    -1,
    2,
    createSeat
  );
  assert.equal(removedEmptyOverflow.seats.length, 2);
  assert.equal(countSeatObservations(removedEmptyOverflow.seats).occupied, 1);
});

test('overcrowding starts above the furniture catalog capacity', () => {
  const catalogCapacity = 4;
  assert.equal(isOverCapacity(4, catalogCapacity), false);
  assert.equal(isOverCapacity(5, catalogCapacity), true);
  assert.equal(isOverCapacity(5, 6), false);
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

test('analytics separates observed-seat occupancy from observation coverage', () => {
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
  const analytics = buildAnalytics([survey], [{ ftype: 1, name: 'Rectangle Table', seats: 4, image: '' }]);
  assert.deepEqual(
    {
      occupied: analytics.total.occupied,
      observed: analytics.total.observed,
      unobserved: analytics.total.unobserved,
      seats: analytics.total.seats,
      rate: analytics.total.rate,
      coverage: analytics.total.coverage
    },
    { occupied: 1, observed: 3, unobserved: 1, seats: 4, rate: 33, coverage: 75 }
  );
  assert.equal(analytics.floors[0].rate, 33);
  assert.equal(analytics.floors[0].samples, 1);
  assert.equal(analytics.seats.length, 4);
  assert.equal(analytics.furniture[0].id, 'name:unknown:legacy:1:Floor 1|type:1');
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
  const analytics = buildAnalytics([survey], [{ ftype: 1, name: 'Rectangle Table', seats: 4, image: '' }]);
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

  const analytics = buildAnalytics([survey]);

  assert.equal(analytics.areas.length, 1);
  assert.equal(analytics.areas[0].name, 'Quiet room');
  assert.equal(analytics.areas[0].observed, 0);
  assert.equal(analytics.areas[0].rate, null);
});

test('analytics keeps room and additional occupants separate from seat usage', () => {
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
      roomOccupants: 2,
      whiteboard: [],
      seats: Array.from({ length: 3 }, () => ({
        occupied: true,
        observation: 'occupied',
        activity: []
      }))
    }]
  };
  const analytics = buildAnalytics([survey], [
    { ftype: 1, name: 'Study table' }
  ]);
  assert.equal(analytics.total.occupied, 3);
  assert.equal(analytics.total.seats, 3);
  assert.equal(analytics.total.observed, 3);
  assert.equal(analytics.total.rate, 100);
  assert.equal(analytics.total.roomOccupants, 2);
  assert.equal(analytics.total.extraOccupants, 3);
  assert.equal(analytics.furniture[0].occupied, 3);
  assert.equal(analytics.furniture[0].seats, 3);
  assert.equal(analytics.furniture[0].roomOccupants, 2);
  assert.equal(analytics.furniture[0].extraOccupants, 3);
  assert.equal(analytics.furniture[0].name, 'Study table');
  assert.equal(analytics.seats[0].name, 'Study table · Seat 1');
});

test('area readings choose the saved smallest region and count a session once per type', () => {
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
    [
      { ftype: 1, name: 'Study table', catalogTypeId: 1 },
      { ftype: 10, name: 'Study table', catalogTypeId: 1 },
      { ftype: 2, name: 'Study chair', catalogTypeId: 2 }
    ]
  );

  assert.equal(readings.length, 1);
  assert.equal(readings[0].name, 'Study table');
  assert.equal(readings[0].occupied, 4);
  assert.equal(readings[0].observed, 5);
  assert.equal(readings[0].seats, 5);
  assert.equal(readings[0].roomOccupants, 0);
  assert.equal(readings[0].extraOccupants, 3);
  assert.equal(readings[0].samples, 1);
  assert.equal(readings[0].rate, 80);
});

test('area and furniture-type analytics count distinct survey sessions, not items', () => {
  const region = {
    id: 'study-area',
    name: 'Study area',
    room: 'Room 2',
    points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }]
  };
  const makeSurvey = (id, firstOccupied, secondOccupied) => ({
    id,
    title: id,
    surveyor: 'Surveyor',
    createdAt: `2026-01-0${id.endsWith('1') ? '1' : '2'}T00:00:00.000Z`,
    floorId: 1,
    floorName: 'Floor 1',
    buildingId: 'building-1',
    floorStableId: 'floor-1',
    regions: [region],
    furniture: [
      { id: 'table-1', x: 5, y: 5, typeId: 1, whiteboard: [], seats: [{
        occupied: firstOccupied,
        observation: firstOccupied ? 'occupied' : 'unoccupied',
        activity: []
      }] },
      { id: 'table-2', x: 10, y: 10, typeId: 10, whiteboard: [], seats: [{
        occupied: secondOccupied,
        observation: secondOccupied ? 'occupied' : 'unoccupied',
        activity: []
      }] }
    ]
  });
  const surveys = [
    makeSurvey('survey-1', true, false),
    makeSurvey('survey-2', false, true)
  ];
  const analytics = buildAnalytics(surveys, [
    { ftype: 1, name: 'Study table', catalogTypeId: 1 },
    { ftype: 10, name: 'Study table revision', catalogTypeId: 1 }
  ]);
  const area = analytics.areas.find(item => item.name === 'Study area');

  assert.equal(analytics.furniture.length, 1);
  assert.equal(analytics.furniture[0].samples, 2);
  assert.equal(analytics.furniture[0].observed, 4);
  assert.equal(analytics.floors[0].samples, 2);
  assert.equal(analytics.total.samples, 2);
  assert.equal(area.samples, 2);
  assert.equal(area.observed, 4);
});

test('surveys without saved area data stay unassigned instead of using current regions', () => {
  const survey = {
    id: 'legacy-survey',
    title: 'Legacy survey',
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
      seats: [{ occupied: true, observation: 'occupied', activity: [] }]
    }]
  };
  const analytics = buildAnalytics([survey]);

  assert.equal(analytics.areas.length, 1);
  assert.equal(analytics.areas[0].name, 'Unassigned area');
  assert.equal(analytics.areas[0].rate, 100);
  assert.equal(analytics.areas[0].samples, 1);
});

test('furniture heatmap aggregates repeated observations only for matching saved item identity', () => {
  const makeSurvey = (id, createdAt, occupied, seatCount = 4) => ({
    id,
    title: id,
    surveyor: 'Surveyor',
    createdAt,
    floorId: 1,
    floorName: 'Floor 1',
    layoutId: 'published-layout-1',
    layoutVersion: 4,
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
    { ...makeSurvey('different-layout', '2026-01-02T14:30:00.000Z', 1), layoutId: 'published-layout-2' },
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
      occupied: heatmap.furniture[0].occupied,
      observed: heatmap.furniture[0].observed,
      seats: heatmap.furniture[0].seats,
      coverage: heatmap.furniture[0].coverage,
      rate: heatmap.furniture[0].rate,
      sessions: heatmap.furniture[0].sessions
    },
    {
      name: 'Rectangle Table',
      occupied: 12,
      observed: 14,
      seats: 14,
      coverage: 100,
      rate: 86,
      sessions: 3
    }
  );
});

test('furniture heatmap matches similar-time surveys across midnight with saved identity', () => {
  const survey = (id, createdAt, occupied) => ({
    id,
    title: id,
    surveyor: 'Surveyor',
    createdAt,
    floorId: 1,
    floorName: 'Floor 1',
    layoutId: 'published-layout',
    layoutVersion: 2,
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
  assert.equal(heatmap.furniture[0].sessions, 2);
  assert.equal(heatmap.furniture[0].rate, 50);
});

test('furniture heatmap does not pair surveys without reliable layout identity', () => {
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
    survey('previous', '2026-01-01T23:30:00.000Z', true),
    survey('reference', '2026-01-02T00:15:00.000Z', false)
  ], [{ ftype: 1, name: 'Chair', seats: 1, image: '' }]);

  assert.deepEqual(heatmap.comparisonSurveys, []);
  assert.equal(heatmap.furniture[0].sessions, 1);
  assert.equal(heatmap.furniture[0].rate, 0);
});

test('furniture heatmap keeps room and additional occupants separate', () => {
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

  assert.equal(heatmap.furniture[0].occupied, 3);
  assert.equal(heatmap.furniture[0].extraOccupants, 3);
  assert.equal(heatmap.furniture[0].sessions, 1);
});
