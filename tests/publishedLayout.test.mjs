import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPublishedLayoutToSurvey } from '../src/services/spaceUseService.ts';

test('published layout updates survey geometry while retaining observations for matching furniture', () => {
  const survey = {
    id: 'survey-1',
    title: 'Floor 1',
    surveyor: 'Casey Surveyor',
    createdAt: '2026-01-01T00:00:00.000Z',
    floorId: 1,
    floorName: 'Floor 1',
    layoutId: 'old-layout',
    layoutVersion: 1,
    regions: [{ id: 'old-region', name: 'Old area', room: '', points: [] }],
    furniture: [{
      id: 'table-1',
      x: 10,
      y: 10,
      typeId: 1,
      whiteboard: ['existing note'],
      roomOccupants: 2,
      seats: [{ occupied: true, observation: 'occupied', activity: ['working'] }]
    }, {
      id: 'removed-table',
      x: 20,
      y: 20,
      typeId: 1,
      whiteboard: [],
      seats: []
    }],
    extraOccupantsByFurniture: { 'table-1': 1, 'removed-table': 3 }
  };
  const layout = {
    id: 'new-layout',
    version: 2,
    regions: [{ id: 'new-region', name: 'New area', room: '', points: [] }],
    furniture: [{
      id: 'table-1',
      x: 30,
      y: 30,
      typeId: 2,
      rotation: 90,
      whiteboard: [],
      seats: [
        { occupied: false, observation: 'not-observed', activity: [] },
        { occupied: false, observation: 'not-observed', activity: [] }
      ]
    }, {
      id: 'added-table',
      x: 40,
      y: 40,
      typeId: 1,
      whiteboard: [],
      seats: []
    }]
  };

  const updated = applyPublishedLayoutToSurvey(survey, layout);

  assert.equal(updated.layoutId, 'new-layout');
  assert.equal(updated.layoutVersion, 2);
  assert.deepEqual(updated.regions, layout.regions);
  assert.deepEqual(updated.furniture.map(item => item.id), ['table-1', 'added-table']);
  assert.equal(updated.furniture[0].x, 30);
  assert.equal(updated.furniture[0].rotation, 90);
  assert.equal(updated.furniture[0].seats[0].observation, 'occupied');
  assert.deepEqual(updated.furniture[0].seats[0].activity, ['working']);
  assert.deepEqual(updated.furniture[0].seats[1], layout.furniture[0].seats[1]);
  assert.deepEqual(updated.furniture[0].whiteboard, ['existing note']);
  assert.equal(updated.furniture[0].roomOccupants, 2);
  assert.deepEqual(updated.extraOccupantsByFurniture, { 'table-1': 1 });
  assert.deepEqual(survey.regions, [{ id: 'old-region', name: 'Old area', room: '', points: [] }]);
});
