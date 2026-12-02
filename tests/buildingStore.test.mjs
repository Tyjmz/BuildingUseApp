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

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
}

test('workspace initialization keeps one Library and its three stable built-in floors', () => {
  globalThis.localStorage = memoryStorage();

  const initial = getBuildings();
  const reopened = getBuildings();
  const libraries = reopened.filter(building => building.id === DEFAULT_BUILDING_ID);
  const floors = getBuildingFloors(DEFAULT_BUILDING_ID);

  assert.equal(libraries.length, 1);
  assert.equal(initial[0].name, 'Cal Poly Humboldt Library');
  assert.deepEqual(floors.map(floor => floor.stableId), [
    'library-floor-1',
    'library-floor-2',
    'library-floor-3'
  ]);
});

test('deleting floors and buildings removes layouts but keeps survey snapshots', async () => {
  globalThis.localStorage = memoryStorage();
  const firstFloor = getBuildingFloors(DEFAULT_BUILDING_ID)[0];
  globalThis.localStorage.setItem('spaceuse.surveys.v1', '[{"id":"historical-survey"}]');
  globalThis.localStorage.setItem('spaceuse.layouts.v2', JSON.stringify({
    [`${DEFAULT_BUILDING_ID}:${firstFloor.stableId}`]: { published: { id: 'scoped-layout' } },
    'Floor 1': { published: { id: 'legacy-layout' } },
    'Floor 2': { published: { id: 'other-floor-layout' } }
  }));
  globalThis.localStorage.setItem('spaceuse.layouts.v1', JSON.stringify({
    [`${DEFAULT_BUILDING_ID}:${firstFloor.stableId}`]: [],
    'Floor 1': [],
    'Floor 2': []
  }));

  await deleteBuildingFloor(DEFAULT_BUILDING_ID, firstFloor.stableId);
  assert.equal(getBuildingFloors(DEFAULT_BUILDING_ID).length, 2);
  assert.equal(globalThis.localStorage.getItem('spaceuse.surveys.v1'), '[{"id":"historical-survey"}]');
  assert.equal(JSON.parse(globalThis.localStorage.getItem('spaceuse.layouts.v2'))['Floor 1'], undefined);
  assert.equal(JSON.parse(globalThis.localStorage.getItem('spaceuse.layouts.v2'))['Floor 2'].published.id, 'other-floor-layout');
  assert.equal(JSON.parse(globalThis.localStorage.getItem('spaceuse.layouts.v1'))['Floor 1'], undefined);

  const secondBuilding = createBuilding('Science Building');
  await deleteBuilding(DEFAULT_BUILDING_ID);
  assert.deepEqual(getBuildings().map(building => building.id), [secondBuilding.id]);
  assert.equal(getBuildingFloors(DEFAULT_BUILDING_ID).length, 0);
  assert.equal(JSON.parse(globalThis.localStorage.getItem('spaceuse.layouts.v2'))['Floor 2'], undefined);
  assert.equal(getBuildings().some(building => building.id === DEFAULT_BUILDING_ID), false);
});
