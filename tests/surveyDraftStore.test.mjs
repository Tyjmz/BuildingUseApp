import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearSurveyDraft,
  getSurveyDraft,
  saveSurveyDraft
} from '../src/services/surveyDraftStore.ts';
import { getSnapshot } from '../src/data/store.ts';
import { useBackend } from './helpers.mjs';

const input = {
  schemaVersion: 1,
  survey: {
    id: 'survey-1',
    title: 'Floor 1',
    surveyor: 'Casey Surveyor',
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
    }],
    extraOccupantsByFurniture: { 'table-1': 2 }
  },
  surveyProgressByFloor: {}
};

test('survey drafts round-trip through the backend, stay out of shared surveys, and can be discarded', async () => {
  const backend = await useBackend();

  const saved = await saveSurveyDraft(input);
  assert.equal(saved.survey.surveyor, 'Casey Surveyor');
  assert.equal(getSurveyDraft()?.survey.id, 'survey-1');
  assert.equal(getSurveyDraft()?.survey.extraOccupantsByFurniture?.['table-1'], 2);
  assert.equal(backend.state.draft.survey.id, 'survey-1');
  assert.deepEqual(backend.state.surveys, []);

  await clearSurveyDraft();
  assert.equal(getSurveyDraft(), null);
  assert.equal(backend.state.draft, null);
});

test('invalid stored drafts are not offered for recovery', async () => {
  await useBackend();
  getSnapshot().draft = { schemaVersion: 1, survey: {} };
  assert.equal(getSurveyDraft(), null);
});

test('a discard queued after an autosave wins, so the draft is not resurrected', async () => {
  const backend = await useBackend();
  const first = saveSurveyDraft(input);
  const second = saveSurveyDraft(input);
  const clear = clearSurveyDraft();
  await Promise.all([first, second, clear]);
  assert.equal(backend.state.draft, null);
  assert.equal(getSurveyDraft(), null);
});
