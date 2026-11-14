import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearSurveyDraft,
  getSurveyDraft,
  saveSurveyDraft
} from '../src/services/surveyDraftStore.ts';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
}

test('survey drafts round-trip independently and can be discarded', () => {
  globalThis.localStorage = memoryStorage();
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

  const saved = saveSurveyDraft(input);
  assert.equal(saved.survey.surveyor, 'Casey Surveyor');
  assert.equal(getSurveyDraft()?.survey.id, 'survey-1');
  assert.equal(getSurveyDraft()?.survey.extraOccupantsByFurniture?.['table-1'], 2);
  assert.equal(globalThis.localStorage.getItem('spaceuse.surveys.v1'), null);
  clearSurveyDraft();
  assert.equal(getSurveyDraft(), null);
});

test('invalid stored drafts are not offered for recovery', () => {
  globalThis.localStorage = memoryStorage();
  globalThis.localStorage.setItem('spaceuse.surveyDraft.v1', '{');
  assert.equal(getSurveyDraft(), null);
});
