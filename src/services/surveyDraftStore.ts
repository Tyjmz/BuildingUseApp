import type { Survey } from './spaceUseService';
import { getSnapshot, requireBackend } from '../data/store.ts';

export type SurveyDraft = {
  schemaVersion: 1;
  survey: Survey;
  surveyProgressByFloor: Record<string, Survey>;
  updatedAt: string;
};

export type SurveyDraftInput = Omit<SurveyDraft, 'updatedAt'>;

function isSurvey(value: unknown): value is Survey {
  if (!value || typeof value !== 'object') return false;
  const survey = value as Partial<Survey>;
  return typeof survey.id === 'string' &&
    typeof survey.surveyor === 'string' &&
    typeof survey.createdAt === 'string' &&
    (typeof survey.floorId === 'number' || typeof survey.floorId === 'string') &&
    typeof survey.floorName === 'string' &&
    (!survey.regions || Array.isArray(survey.regions)) &&
    (!survey.extraOccupantsByFurniture ||
      (typeof survey.extraOccupantsByFurniture === 'object' &&
        !Array.isArray(survey.extraOccupantsByFurniture) &&
        Object.values(survey.extraOccupantsByFurniture)
          .every(count => Number.isInteger(count) && count > 0))) &&
    Array.isArray(survey.furniture) &&
    survey.furniture.every((item) => {
      if (!item || typeof item !== 'object') return false;
      const furniture = item as Partial<Survey['furniture'][number]>;
      return typeof furniture.id === 'string' &&
        typeof furniture.x === 'number' &&
        typeof furniture.y === 'number' &&
        Array.isArray(furniture.seats) &&
        furniture.seats.every((seat) => seat && typeof seat.occupied === 'boolean' && Array.isArray(seat.activity));
    });
}

export function isSurveyDraft(stored: unknown): stored is SurveyDraft {
  if (!stored || typeof stored !== 'object') return false;
  const draft = stored as Partial<SurveyDraft>;
  return draft.schemaVersion === 1 &&
    isSurvey(draft.survey) &&
    Boolean(draft.surveyProgressByFloor) &&
    typeof draft.surveyProgressByFloor === 'object' &&
    !Array.isArray(draft.surveyProgressByFloor) &&
    Object.values(draft.surveyProgressByFloor as Record<string, unknown>).every(isSurvey) &&
    typeof draft.updatedAt === 'string';
}

/** The signed-in user's own draft; drafts are private per user and never shared. */
export function getSurveyDraft(): SurveyDraft | null {
  const stored = getSnapshot().draft;
  return isSurveyDraft(stored) ? structuredClone(stored) : null;
}

// Draft writes run one at a time so a late autosave cannot resurrect a draft that was just discarded.
let draftQueue: Promise<unknown> = Promise.resolve();
function enqueueDraftWrite<T>(write: () => Promise<T>): Promise<T> {
  const result = draftQueue.then(write, write);
  draftQueue = result.catch(() => undefined);
  return result;
}

export async function saveSurveyDraft(draft: SurveyDraftInput): Promise<SurveyDraft> {
  const backend = requireBackend();
  const snapshot = getSnapshot();
  const saved: SurveyDraft = {
    ...structuredClone(draft),
    updatedAt: new Date().toISOString()
  };
  await enqueueDraftWrite(() => {
    if (getSnapshot() !== snapshot) throw new Error('The session changed before the draft could be saved.');
    return backend.saveDraft(saved);
  });
  snapshot.draft = saved;
  return saved;
}

export async function clearSurveyDraft(): Promise<void> {
  const backend = requireBackend();
  const snapshot = getSnapshot();
  await enqueueDraftWrite(() => {
    if (getSnapshot() !== snapshot) throw new Error('The session changed before the draft could be removed.');
    return backend.clearDraft();
  });
  snapshot.draft = null;
}
