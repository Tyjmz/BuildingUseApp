import assert from 'node:assert/strict';
import test from 'node:test';
import {
  archiveFurnitureCatalogItem,
  createFurnitureCatalogItem,
  getDefaultFootprint,
  getLatestFurnitureCatalogDefinition,
  listFurnitureCatalogItems,
  updateFurnitureCatalogItem
} from '../src/services/furnitureCatalog.ts';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
}

test('catalog items are versioned and archived definitions remain available', () => {
  const workspaceId = 'catalog-unit-test';
  globalThis.localStorage = memoryStorage({
    'spaceuse.layouts.v2': '{"Floor 1":{"published":{"furniture":[]}}}',
    'spaceuse.surveys.v1': '[{"id":"saved-survey"}]'
  });
  const first = createFurnitureCatalogItem({
    name: 'Reading table',
    shape: 'rectangle',
    capacity: 4
  }, workspaceId);
  const updated = updateFurnitureCatalogItem(first.id, {
    name: 'Reading table',
    shape: 'oval',
    capacity: 6,
    dimensionsCm: { widthCm: 150, depthCm: 80 }
  }, workspaceId);

  assert.notEqual(updated.id, first.id);
  assert.notEqual(updated.ftype, first.ftype);
  assert.deepEqual(
    listFurnitureCatalogItems(workspaceId).map(item => [item.ftype, item.active, item.shape]),
    [[first.ftype, false, 'rectangle'], [updated.ftype, true, 'oval']]
  );
  archiveFurnitureCatalogItem(updated.id, workspaceId);
  assert.equal(listFurnitureCatalogItems(workspaceId).every(item => !item.active), true);
  assert.deepEqual(listFurnitureCatalogItems('new-institution'), []);
  assert.equal(globalThis.localStorage.getItem('spaceuse.layouts.v2'), '{"Floor 1":{"published":{"furniture":[]}}}');
  assert.equal(globalThis.localStorage.getItem('spaceuse.surveys.v1'), '[{"id":"saved-survey"}]');
});

test('placed type IDs resolve to the latest catalog appearance across revisions', () => {
  globalThis.localStorage = memoryStorage();
  const workspaceId = 'catalog-map-sync-test';
  const first = createFurnitureCatalogItem({
    name: 'Reading table',
    shape: 'rectangle',
    color: '#ffffff',
    capacity: 4
  }, workspaceId);
  const second = updateFurnitureCatalogItem(first.id, {
    name: 'Reading table',
    shape: 'oval',
    color: '#123456',
    capacity: 6
  }, workspaceId);
  updateFurnitureCatalogItem(second.id, {
    name: 'Reading table',
    shape: 'circle',
    color: '#abcdef',
    capacity: 8
  }, workspaceId);

  const items = listFurnitureCatalogItems(workspaceId);
  const resolved = getLatestFurnitureCatalogDefinition(
    items.find(item => item.ftype === first.ftype),
    items
  );

  assert.equal(resolved.shape, 'circle');
  assert.equal(resolved.color, '#abcdef');
  assert.equal(resolved.capacity, 8);
});

test('updating a legacy catalog revision links older same-name placements', () => {
  const workspaceId = 'catalog-legacy-map-sync-test';
  const storageKey = `spaceuse.furnitureCatalog.v2.${encodeURIComponent(workspaceId)}`;
  globalThis.localStorage = memoryStorage({
    [storageKey]: JSON.stringify([
      {
        id: 'legacy-table-v1',
        ftype: 1000,
        name: 'Collaboration Station',
        shape: 'circle',
        color: '#ffffff',
        capacity: 2,
        active: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z'
      },
      {
        id: 'legacy-table-v2',
        ftype: 1001,
        name: 'Collaboration Station',
        shape: 'square',
        color: '#ffffff',
        capacity: 2,
        active: true,
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z'
      }
    ])
  });

  updateFurnitureCatalogItem('legacy-table-v2', {
    name: 'Collaboration Station',
    shape: 'square',
    color: '#ff0000',
    capacity: 2
  }, workspaceId);

  const items = listFurnitureCatalogItems(workspaceId);
  const resolved = getLatestFurnitureCatalogDefinition(
    items.find(item => item.ftype === 1000),
    items
  );
  assert.equal(resolved.color, '#ff0000');
});

test('catalog validates seating and dimensions and provides consistent shape defaults', () => {
  globalThis.localStorage = memoryStorage();
  assert.throws(() => createFurnitureCatalogItem({
    name: 'Zero seat item',
    shape: 'square',
    capacity: 0
  }, 'catalog-validation-test'), /positive whole number/);
  assert.throws(() => createFurnitureCatalogItem({
    name: 'Invalid footprint',
    shape: 'circle',
    capacity: 1,
    dimensionsCm: { widthCm: 90, depthCm: 0 }
  }, 'catalog-validation-test'), /dimensions must be positive/);
  assert.throws(() => createFurnitureCatalogItem({
    name: 'Invalid color',
    shape: 'circle',
    capacity: 1,
    color: 'blue'
  }, 'catalog-validation-test'), /valid item color/);
  const coloredItem = createFurnitureCatalogItem({
    name: 'Colored chair',
    shape: 'square',
    capacity: 1,
    color: '#AABBCC'
  }, 'catalog-validation-test');
  assert.equal(coloredItem.color, '#aabbcc');
  assert.deepEqual(getDefaultFootprint('circle'), { widthCm: 90, depthCm: 90 });
});

test('library built-ins migrate once with stable types and standard map shapes', () => {
  const priorCustom = {
    id: 'existing-local-item',
    ftype: 1000,
    name: 'Legacy custom item',
    shape: 'square',
    capacity: 2,
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };
  globalThis.localStorage = memoryStorage({
    'spaceuse.furnitureCatalog.v1': JSON.stringify([priorCustom])
  });

  const migrated = listFurnitureCatalogItems();
  const repeated = listFurnitureCatalogItems();
  assert.equal(migrated.length, 24);
  assert.equal(repeated.length, 24);
  assert.deepEqual(
    migrated.slice(0, 3).map(item => [item.ftype, item.name, item.capacity]),
    [[1, 'Rectangle Table', 4], [2, 'Long Rectangle Table', 6], [3, 'Curved Counter', 2]]
  );
  assert.equal(migrated[0].mapIcon, undefined);
  assert.equal(migrated[0].color, '#ffffff');
  assert.equal(migrated[0].imageKey, undefined);
  assert.equal(migrated.find(item => item.ftype === 1000)?.id, priorCustom.id);
  archiveFurnitureCatalogItem('library-legacy-furniture-1');
  const archived = listFurnitureCatalogItems().find(item => item.ftype === 1);
  assert.equal(archived?.active, false);
  assert.equal(archived?.mapIcon, undefined);
  assert.deepEqual(listFurnitureCatalogItems('new-institution'), []);

  globalThis.localStorage.setItem(
    'spaceuse.furnitureCatalog.v2.cal-poly-humboldt-library',
    '[]'
  );
  assert.deepEqual(listFurnitureCatalogItems(), []);
});

test('existing library icon definitions convert once without changing legacy type IDs', () => {
  const legacyDefinition = {
    id: 'library-legacy-furniture-3',
    ftype: 3,
    name: 'Curved Counter',
    shape: 'L-shape',
    capacity: 2,
    mapIcon: { src: '/assets/icons/curved_counter.svg', width: 20, height: 16 },
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  };
  globalThis.localStorage = memoryStorage({
    'spaceuse.furnitureCatalog.libraryMigration.v1.cal-poly-humboldt-library': 'complete',
    'spaceuse.furnitureCatalog.v2.cal-poly-humboldt-library': JSON.stringify([legacyDefinition])
  });

  const migrated = listFurnitureCatalogItems();
  const repeated = listFurnitureCatalogItems();
  assert.equal(migrated.length, 1);
  assert.equal(repeated.length, 1);
  assert.equal(migrated[0].id, legacyDefinition.id);
  assert.equal(migrated[0].ftype, legacyDefinition.ftype);
  assert.equal(migrated[0].shape, 'L-shape');
  assert.equal(migrated[0].mapIcon, undefined);
  assert.equal(migrated[0].color, '#ffffff');
  assert.deepEqual(repeated, migrated);
});
