import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPublishedLayoutToSurvey, createSurvey, getActiveFloorLayout, getSavedSurveys, saveSurvey } from '../src/services/spaceUseService.ts';
import { loadEditableLayout, publishLayout, saveLayoutDraft } from '../src/services/layoutStore.ts';
import { getSnapshot, hydrate } from '../src/data/store.ts';
import { useBackend } from './helpers.mjs';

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
      hasOutletAccess: false,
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
      hasOutletAccess: true,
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
  assert.equal(updated.furniture[0].hasOutletAccess, false);
  assert.equal(updated.furniture[0].seats[0].observation, 'occupied');
  assert.deepEqual(updated.furniture[0].seats[0].activity, ['working']);
  assert.deepEqual(updated.furniture[0].seats[1], layout.furniture[0].seats[1]);
  assert.deepEqual(updated.furniture[0].whiteboard, ['existing note']);
  assert.equal(updated.furniture[0].roomOccupants, 2);
  assert.deepEqual(updated.extraOccupantsByFurniture, { 'table-1': 1 });
  assert.deepEqual(survey.regions, [{ id: 'old-region', name: 'Old area', room: '', points: [] }]);
});

test('outlet and furniture access data survive layout and survey persistence without changing history', async () => {
  const backend = await useBackend();
  const floor = getSnapshot().floors.find(item => item.stableId === 'library-floor-1');
  const identity = { buildingId: floor.buildingId, buildingName: floor.buildingName, floorStableId: floor.stableId };
  const legacy = loadEditableLayout(floor.name, [], [], identity);
  assert.equal(legacy.outlets, undefined);
  const outlets = [
    { id: 'a', x: 10, y: 20, status: 'usable' },
    { id: 'b', x: 30, y: 40, status: 'not-working' },
    { id: 'c', x: 50, y: 60, status: 'unknown' }
  ];
  const furniture = [{
    id: 'table-1',
    x: 25,
    y: 35,
    typeId: 1,
    hasOutletAccess: true,
    whiteboard: [],
    seats: []
  }];
  await saveLayoutDraft({ ...legacy, furniture, outlets });
  await hydrate();
  assert.deepEqual(loadEditableLayout(floor.name, [], [], identity).outlets, outlets);
  assert.equal(loadEditableLayout(floor.name, [], [], identity).furniture[0].hasOutletAccess, true);
  const published = await publishLayout(loadEditableLayout(floor.name, [], [], identity));
  const active = getActiveFloorLayout(floor);
  const survey = applyPublishedLayoutToSurvey(createSurvey('Sam', floor, []), published);
  assert.deepEqual(active.outlets, outlets);
  assert.equal(active.furniture[0].hasOutletAccess, true);
  assert.equal(survey.furniture[0].hasOutletAccess, true);
  await saveSurvey(survey);
  await publishLayout({ ...published, outlets: [] });
  await hydrate();
  assert.deepEqual(getSavedSurveys()[0].outlets, outlets);
  assert.equal(getSavedSurveys()[0].furniture[0].hasOutletAccess, true);
  assert.deepEqual(backend.state.surveys[0].outlets, outlets);
  assert.deepEqual(getActiveFloorLayout(floor).outlets, []);
  const updated = applyPublishedLayoutToSurvey(survey, {
    ...published,
    outlets: undefined,
    furniture: published.furniture.map(item => ({ ...item, hasOutletAccess: false }))
  });
  assert.equal(updated.outlets, undefined);
  assert.equal(updated.furniture[0].hasOutletAccess, true);
  assert.deepEqual(survey.outlets, outlets);
});
