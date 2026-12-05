import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createBuilding,
  deleteBuilding,
  deleteBuildingFloor,
  DEFAULT_BUILDING_ID,
  getBuildingFloors,
  getBuildings
} from '../src/services/buildingStore.ts';
import { loadPublishedLayout, publishLayout } from '../src/services/layoutStore.ts';
import { getSavedSurveys, saveSurvey } from '../src/services/spaceUseService.ts';
import { getSnapshot } from '../src/data/store.ts';
import { useBackend } from './helpers.mjs';

const survey = {
  id: 'historical-survey',
  title: 'Floor 1',
  surveyor: 'Casey',
  createdAt: '2026-01-01T00:00:00.000Z',
  floorId: 1,
  floorName: 'Floor 1',
  floorStableId: 'library-floor-1',
  buildingId: DEFAULT_BUILDING_ID,
  furniture: []
};

function layoutFor(floor) {
  return {
    schemaVersion: 2,
    id: `layout-${floor.stableId}`,
    floorName: floor.name,
    buildingId: floor.buildingId,
    floorStableId: floor.stableId,
    version: 0,
    status: 'draft',
    updatedAt: '2026-01-01T00:00:00.000Z',
    regions: [],
    furniture: []
  };
}

test('the shared workspace starts with one Library and its three stable built-in floors', async () => {
  await useBackend();

  const libraries = getBuildings().filter(building => building.id === DEFAULT_BUILDING_ID);
  const floors = getBuildingFloors(DEFAULT_BUILDING_ID);

  assert.equal(libraries.length, 1);
  assert.equal(libraries[0].name, 'Cal Poly Humboldt Library');
  assert.deepEqual(floors.map(floor => floor.stableId), [
    'library-floor-1',
    'library-floor-2',
    'library-floor-3'
  ]);
  assert.equal(floors[0].image, '/assets/floorplans/libraryfloor1.svg');
  assert.equal(floors[0].isBuiltIn, true);
});

test('deleting floors and buildings removes layouts but keeps survey snapshots', async () => {
  await useBackend();
  const [first, second] = getBuildingFloors(DEFAULT_BUILDING_ID);
  await saveSurvey(survey);
  await publishLayout(layoutFor(first));
  await publishLayout(layoutFor(second));

  await deleteBuildingFloor(DEFAULT_BUILDING_ID, first.stableId);
  assert.equal(getBuildingFloors(DEFAULT_BUILDING_ID).length, 2);
  assert.equal(getSnapshot().layouts[first.stableId], undefined);
  assert.ok(loadPublishedLayout(second.name, { buildingId: second.buildingId, floorStableId: second.stableId }));

  const other = await createBuilding('Science Building');
  await deleteBuilding(DEFAULT_BUILDING_ID);
  assert.deepEqual(getBuildings().map(building => building.id), [other.id]);
  assert.equal(getBuildingFloors(DEFAULT_BUILDING_ID).length, 0);
  assert.equal(getSnapshot().layouts[second.stableId], undefined);
  assert.deepEqual(getSavedSurveys().map(item => item.id), ['historical-survey']);
});

test('non-admins cannot delete and the local view is left unchanged', async () => {
  await useBackend({ admin: false });
  const [first] = getBuildingFloors(DEFAULT_BUILDING_ID);

  await assert.rejects(deleteBuildingFloor(DEFAULT_BUILDING_ID, first.stableId), /administrators/);
  await assert.rejects(deleteBuilding(DEFAULT_BUILDING_ID), /administrators/);
  assert.equal(getBuildingFloors(DEFAULT_BUILDING_ID).length, 3);
  assert.equal(getBuildings().length, 1);

  const created = await createBuilding('  Annex  ');
  assert.equal(created.name, 'Annex');
  await assert.rejects(createBuilding('   '), /Enter a building name/);
});
