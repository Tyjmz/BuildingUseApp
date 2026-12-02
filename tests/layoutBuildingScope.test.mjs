import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadEditableLayout,
  loadPublishedLayout,
  saveLayoutDraft
} from '../src/services/layoutStore.ts';

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
}

test('legacy Library layouts load with stable identity without replacing legacy data', () => {
  const original = JSON.stringify({
    'Floor 1': {
      published: {
        schemaVersion: 2,
        id: 'legacy-layout',
        floorName: 'Floor 1',
        version: 3,
        status: 'published',
        updatedAt: '2026-01-01T00:00:00.000Z',
        regions: [],
        furniture: []
      }
    }
  });
  globalThis.localStorage = memoryStorage({ 'spaceuse.layouts.v2': original });

  const layout = loadPublishedLayout('Floor 1', {
    buildingId: 'cal-poly-humboldt-library',
    buildingName: 'Cal Poly Humboldt Library',
    floorStableId: 'library-floor-1'
  });

  assert.equal(layout?.id, 'legacy-layout');
  assert.equal(layout?.buildingId, 'cal-poly-humboldt-library');
  assert.equal(layout?.floorStableId, 'library-floor-1');
  assert.equal(globalThis.localStorage.getItem('spaceuse.layouts.v2'), original);
});

test('same-named floors in other buildings use separate saved layout keys', () => {
  globalThis.localStorage = memoryStorage();
  const identity = {
    buildingId: 'building-2',
    buildingName: 'Second Building',
    floorStableId: 'floor-2'
  };
  const layout = loadEditableLayout('Floor 1', [], [], identity);
  saveLayoutDraft(layout);

  const stored = JSON.parse(globalThis.localStorage.getItem('spaceuse.layouts.v2'));
  assert.equal(stored['building-2:floor-2'].draft.buildingName, 'Second Building');
  assert.equal(stored['Floor 1'], undefined);
  assert.equal(loadPublishedLayout('Floor 1', identity), undefined);
});
