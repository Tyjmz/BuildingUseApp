import assert from 'node:assert/strict';
import test from 'node:test';
import {
  loadEditableLayout,
  loadPublishedLayout,
  publishLayout,
  saveLayoutDraft
} from '../src/services/layoutStore.ts';
import { getSnapshot, hydrate } from '../src/data/store.ts';
import { useBackend } from './helpers.mjs';
import { createSurvey, getSavedSurveys, rotateFurnitureItem, saveSurvey, importSurveys } from '../src/services/spaceUseService.ts';

const identity = (floorStableId, buildingId = 'cal-poly-humboldt-library') => ({
  buildingId,
  buildingName: 'Library',
  floorStableId
});

test('published layouts load with the floor identity attached', async () => {
  const backend = await useBackend();
  backend.state.layouts['library-floor-1'] = {
    published: {
      schemaVersion: 2,
      id: 'shared-layout',
      floorName: 'Floor 1',
      version: 3,
      status: 'published',
      updatedAt: '2026-01-01T00:00:00.000Z',
      regions: [],
      furniture: []
    }
  };
  await hydrate();

  const layout = loadPublishedLayout('Floor 1', identity('library-floor-1'));
  assert.equal(layout?.id, 'shared-layout');
  assert.equal(layout?.buildingId, 'cal-poly-humboldt-library');
  assert.equal(layout?.floorStableId, 'library-floor-1');
  assert.equal(loadPublishedLayout('Floor 1', undefined), undefined);
});

test('drafts and published layouts are scoped to the floor, not its display name', async () => {
  await useBackend();
  const second = identity('library-floor-2');
  const draft = await saveLayoutDraft(loadEditableLayout('Floor 1', [], [], second));

  assert.equal(draft.status, 'draft');
  assert.equal(getSnapshot().layouts['library-floor-2'].draft.floorStableId, 'library-floor-2');
  assert.equal(getSnapshot().layouts['library-floor-1'], undefined);
  assert.equal(loadPublishedLayout('Floor 1', identity('library-floor-1')), undefined);

  const published = await publishLayout(draft);
  assert.equal(published.version, 1);
  assert.equal(getSnapshot().layouts['library-floor-2'].draft, undefined);
  const next = await publishLayout(published);
  assert.equal(next.version, 2);
  assert.equal(loadEditableLayout('Floor 2', [], [], second).id, next.id);
});

test('a layout that is not attached to a floor cannot be saved', async () => {
  await useBackend();
  const detached = loadEditableLayout('Floor 1', [], []);
  await assert.rejects(saveLayoutDraft(detached), /not attached to a floor/);
});

test('individual rotation survives draft, publish, survey save and JSON import', async () => {
  await useBackend();
  const original = {
    id: 'item-1', x: 10, y: 20, typeId: 1,
    seats: [{ occupied: false, activity: [] }], whiteboard: []
  };
  const other = { ...original, id: 'item-2' };
  const rotated = rotateFurnitureItem(original, -90);
  assert.equal(rotated.rotation, 270);
  assert.equal(rotateFurnitureItem(rotated, 90).rotation, 0);
  assert.equal(original.rotation, undefined);
  const layout = loadEditableLayout('Floor 1', [], [rotated, other], identity('library-floor-1'));
  await saveLayoutDraft(layout);
  assert.equal(loadEditableLayout('Floor 1', [], [], identity('library-floor-1')).furniture[0].rotation, 270);
  await publishLayout(layout);
  const published = loadPublishedLayout('Floor 1', identity('library-floor-1'));
  assert.equal(published.furniture[0].rotation, 270);
  assert.equal(published.furniture[1].rotation, undefined);
  const floor = getSnapshot().floors.find(item => item.stableId === 'library-floor-1');
  const survey = createSurvey('Surveyor', floor, published.furniture);
  await saveSurvey(survey);
  assert.equal(getSavedSurveys()[0].furniture[0].rotation, 270);
  await importSurveys(JSON.stringify({ ...survey, id: 'imported-survey' }));
  assert.equal(getSavedSurveys().find(item => item.id === 'imported-survey').furniture[0].rotation, 270);
  assert.equal(getSavedSurveys().find(item => item.id === 'imported-survey').furniture[1].rotation, undefined);
});
