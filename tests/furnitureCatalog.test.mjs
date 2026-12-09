import assert from 'node:assert/strict';
import test from 'node:test';
import {
  archiveFurnitureCatalogItem,
  createFurnitureCatalogItem,
  deleteFurnitureCatalogItem,
  getDefaultFootprint,
  getLatestFurnitureCatalogDefinition,
  listFurnitureCatalogItems,
  saveFurnitureCatalogImage,
  updateFurnitureCatalogItem
} from '../src/services/furnitureCatalog.ts';
import { useBackend } from './helpers.mjs';

test('the seeded library catalog keeps its stable type numbers and standard shapes', async () => {
  await useBackend();
  const items = listFurnitureCatalogItems();
  assert.equal(items.length, 23);
  assert.deepEqual(
    items.slice(0, 3).map(item => [item.ftype, item.name, item.capacity, item.shape]),
    [[1, 'Rectangle Table', 4, 'rectangle'], [2, 'Long Rectangle Table', 6, 'rectangle'], [3, 'Curved Counter', 2, 'L-shape']]
  );
  assert.equal(items.every(item => item.color === '#ffffff' && item.mapIcon === undefined), true);
});

test('archived catalog definitions can be permanently deleted', async () => {
  const workspaceId = 'catalog-delete-test';
  await useBackend();
  const item = await createFurnitureCatalogItem({
    name: 'Temporary table',
    shape: 'rectangle',
    capacity: 4
  }, workspaceId);

  await assert.rejects(
    deleteFurnitureCatalogItem(item, workspaceId),
    /Archive this furniture item/
  );
  await archiveFurnitureCatalogItem(item.id, workspaceId);
  await deleteFurnitureCatalogItem(
    listFurnitureCatalogItems(workspaceId).find(candidate => candidate.id === item.id),
    workspaceId
  );
  assert.equal(listFurnitureCatalogItems(workspaceId).length, 0);
});

test('catalog items are versioned and archived definitions remain available', async () => {
  const workspaceId = 'catalog-unit-test';
  await useBackend();
  const first = await createFurnitureCatalogItem({ name: 'Reading table', shape: 'rectangle', capacity: 4 }, workspaceId);
  const updated = await updateFurnitureCatalogItem(first.id, {
    name: 'Reading table',
    shape: 'oval',
    capacity: 6,
    dimensionsCm: { widthCm: 150, depthCm: 80 }
  }, workspaceId);

  assert.equal(first.ftype, 1000);
  assert.notEqual(updated.id, first.id);
  assert.equal(updated.ftype, 1001);
  assert.deepEqual(
    listFurnitureCatalogItems(workspaceId).map(item => [item.ftype, item.active, item.shape]),
    [[first.ftype, false, 'rectangle'], [updated.ftype, true, 'oval']]
  );
  await archiveFurnitureCatalogItem(updated.id, workspaceId);
  assert.equal(listFurnitureCatalogItems(workspaceId).every(item => !item.active), true);
  assert.deepEqual(listFurnitureCatalogItems('new-institution'), []);
});

test('new map shapes can be saved and reloaded as catalog definitions', async () => {
  const backend = await useBackend();
  for (const shape of ['U-shape', 'arc', 'bench', 'workstation-cluster', 'cog', 'star', 'half-circle', 'half-oval']) {
    const item = await createFurnitureCatalogItem({ name: `Test ${shape}`, shape, capacity: 2 });
    assert.equal(item.shape, shape);
    assert.equal(backend.state.catalog['cal-poly-humboldt-library'].find(saved => saved.id === item.id).shape, shape);
    const footprint = getDefaultFootprint(shape);
    assert(footprint.widthCm > 0 && footprint.depthCm > 0);
  }
});

test('placed type IDs resolve to the latest catalog appearance across revisions', async () => {
  const workspaceId = 'catalog-map-sync-test';
  await useBackend();
  const first = await createFurnitureCatalogItem({ name: 'Reading table', shape: 'rectangle', color: '#ffffff', capacity: 4 }, workspaceId);
  const second = await updateFurnitureCatalogItem(first.id, { name: 'Reading table', shape: 'oval', color: '#123456', capacity: 6 }, workspaceId);
  await updateFurnitureCatalogItem(second.id, { name: 'Reading table', shape: 'circle', color: '#abcdef', capacity: 8 }, workspaceId);

  const items = listFurnitureCatalogItems(workspaceId);
  const resolved = getLatestFurnitureCatalogDefinition(items.find(item => item.ftype === first.ftype), items);

  assert.equal(resolved.shape, 'circle');
  assert.equal(resolved.color, '#abcdef');
  assert.equal(resolved.capacity, 8);
});

test('catalog validates seating and dimensions and provides consistent shape defaults', async () => {
  await useBackend();
  const workspace = 'catalog-validation-test';
  await assert.rejects(createFurnitureCatalogItem({ name: 'Zero seat item', shape: 'square', capacity: 0 }, workspace), /positive whole number/);
  await assert.rejects(createFurnitureCatalogItem({
    name: 'Invalid footprint', shape: 'circle', capacity: 1, dimensionsCm: { widthCm: 90, depthCm: 0 }
  }, workspace), /dimensions must be positive/);
  await assert.rejects(createFurnitureCatalogItem({ name: 'Invalid color', shape: 'circle', capacity: 1, color: 'blue' }, workspace), /valid item color/);
  const colored = await createFurnitureCatalogItem({ name: 'Colored chair', shape: 'square', capacity: 1, color: '#AABBCC' }, workspace);
  assert.equal(colored.color, '#aabbcc');
  assert.deepEqual(getDefaultFootprint('circle'), { widthCm: 90, depthCm: 90 });
});

test('only administrators can change the catalog or upload photos', async () => {
  await useBackend({ admin: false });
  await assert.rejects(createFurnitureCatalogItem({ name: 'Nope', shape: 'square', capacity: 1 }), /administrators/);
  await assert.rejects(archiveFurnitureCatalogItem('library-legacy-furniture-1'), /administrators/);
  assert.equal(listFurnitureCatalogItems().find(item => item.ftype === 1).active, true);
  await assert.rejects(saveFurnitureCatalogImage(new Blob(['x'], { type: 'image/png' })), /administrators/);
});

test('catalog photos are limited to the types and size the storage bucket accepts', async () => {
  await useBackend();
  await assert.rejects(saveFurnitureCatalogImage(new Blob(['<svg/>'], { type: 'image/svg+xml' })), /PNG, JPEG, or WebP/);
  await assert.rejects(
    saveFurnitureCatalogImage(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' })),
    /5 MB/
  );
  const key = await saveFurnitureCatalogImage(new Blob(['png'], { type: 'image/png' }));
  assert.equal(typeof key, 'string');
});
