import type { Survey } from './spaceUseService';

export type SurveyDraft = {
  schemaVersion: 1;
  survey: Survey;
  surveyProgressByFloor: Record<string, Survey>;
  updatedAt: string;
};

export type SurveyDraftInput = Omit<SurveyDraft, 'updatedAt'>;

const SURVEY_DRAFT_KEY = 'spaceuse.surveyDraft.v1';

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

export function getSurveyDraft(): SurveyDraft | null {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SURVEY_DRAFT_KEY) ?? 'null');
    if (!stored || typeof stored !== 'object') return null;
    const draft = stored as Partial<SurveyDraft>;
    if (
      draft.schemaVersion !== 1 ||
      !isSurvey(draft.survey) ||
      !draft.surveyProgressByFloor ||
      typeof draft.surveyProgressByFloor !== 'object' ||
      Array.isArray(draft.surveyProgressByFloor) ||
      !Object.values(draft.surveyProgressByFloor).every(isSurvey) ||
      typeof draft.updatedAt !== 'string'
    ) return null;
    return draft as SurveyDraft;
  } catch {
    return null;
  }
}

export function saveSurveyDraft(draft: SurveyDraftInput): SurveyDraft {
  const saved: SurveyDraft = {
    ...structuredClone(draft),
    updatedAt: new Date().toISOString()
  };
  localStorage.setItem(SURVEY_DRAFT_KEY, JSON.stringify(saved));
  return saved;
}

export function clearSurveyDraft(): void {
  localStorage.removeItem(SURVEY_DRAFT_KEY);
}
