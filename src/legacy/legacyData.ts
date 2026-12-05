import type { FloorLayouts } from '../data/backend.ts';
import { DEFAULT_FURNITURE_COLOR, isCatalogItem } from '../services/furnitureCatalog.ts';
import type { FurnitureCatalogItem } from '../services/furnitureCatalog.ts';
import { isSurveyRecord, normalizeSurvey } from '../services/spaceUseService.ts';
import type { FurnitureItem, Survey } from '../services/spaceUseService.ts';
import { isSurveyDraft } from '../services/surveyDraftStore.ts';
import type { SurveyDraft } from '../services/surveyDraftStore.ts';
import type { Building } from '../services/buildingStore.ts';

export const LEGACY_KEYS = {
  buildings: 'spaceuse.buildings.v1',
  layoutsV2: 'spaceuse.layouts.v2',
  layoutsV1: 'spaceuse.layouts.v1',
  surveys: 'spaceuse.surveys.v1',
  draft: 'spaceuse.surveyDraft.v1',
  catalogPrefix: 'spaceuse.furnitureCatalog.v2.',
  catalogV1: 'spaceuse.furnitureCatalog.v1'
} as const;
export const LEGACY_LIBRARY_WORKSPACE_ID = 'cal-poly-humboldt-library';
export const LEGACY_FLOORPLAN_DB = 'spaceuse.floorplans';
export const LEGACY_CATALOG_IMAGE_DB = 'spaceuse.furnitureCatalog.images';

export type LegacyBlob = { blob: Blob; name?: string };

/** Raw contents of the old browser storage: spaceuse.* localStorage strings plus IndexedDB files. */
export type LegacyRaw = {
  localStorage: Record<string, string>;
  floorPlanFiles: Record<string, LegacyBlob>;
  catalogPhotos: Record<string, LegacyBlob>;
};

export type LegacyFloor = {
  id: number | string;
  stableId: string;
  buildingId: string;
  buildingName: string;
  name: string;
  isBuiltIn: boolean;
  imageBlobId?: string;
};

export type LegacyData = {
  buildings: Building[];
  floors: LegacyFloor[];
  layoutsV2: Record<string, FloorLayouts>;
  layoutsV1: Record<string, FurnitureItem[]>;
  surveys: Survey[];
  draft: SurveyDraft | null;
  catalogItems: FurnitureCatalogItem[];
  floorPlanFiles: Record<string, LegacyBlob>;
  catalogPhotos: Record<string, LegacyBlob>;
  warnings: string[];
};

function parseJson(raw: string | undefined): { present: boolean; value?: unknown; error?: boolean } {
  if (raw === undefined) return { present: false };
  try {
    return { present: true, value: JSON.parse(raw) };
  } catch {
    return { present: true, error: true };
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Parses the old storage without writing anywhere, so the original browser data is never altered. */
export function buildLegacyData(raw: LegacyRaw): LegacyData {
  const warnings: string[] = [];
  const storage = raw.localStorage;
  const data: LegacyData = {
    buildings: [],
    floors: [],
    layoutsV2: {},
    layoutsV1: {},
    surveys: [],
    draft: null,
    catalogItems: [],
    floorPlanFiles: raw.floorPlanFiles,
    catalogPhotos: raw.catalogPhotos,
    warnings
  };

  const buildings = parseJson(storage[LEGACY_KEYS.buildings]);
  if (buildings.error || (buildings.present && !isRecord(buildings.value))) {
    warnings.push('Building data could not be read and was skipped.');
  } else if (isRecord(buildings.value)) {
    const store = buildings.value;
    if (Array.isArray(store.buildings)) {
      data.buildings = store.buildings.filter((item): item is Building =>
        isRecord(item) && typeof item.id === 'string' && typeof item.name === 'string');
    }
    if (Array.isArray(store.floors)) {
      data.floors = store.floors.filter((item): item is LegacyFloor =>
        isRecord(item) && typeof item.stableId === 'string' &&
        typeof item.buildingId === 'string' && typeof item.name === 'string');
    }
  }

  const layoutsV2 = parseJson(storage[LEGACY_KEYS.layoutsV2]);
  if (layoutsV2.error || (layoutsV2.present && !isRecord(layoutsV2.value))) {
    warnings.push('Saved layouts could not be read and were skipped.');
  } else if (isRecord(layoutsV2.value)) {
    data.layoutsV2 = layoutsV2.value as Record<string, FloorLayouts>;
  }

  const layoutsV1 = parseJson(storage[LEGACY_KEYS.layoutsV1]);
  if (layoutsV1.error || (layoutsV1.present && !isRecord(layoutsV1.value))) {
    warnings.push('Earlier furniture layouts could not be read and were skipped.');
  } else if (isRecord(layoutsV1.value)) {
    data.layoutsV1 = Object.fromEntries(
      Object.entries(layoutsV1.value).filter(([, items]) => Array.isArray(items))
    ) as Record<string, FurnitureItem[]>;
  }

  const surveys = parseJson(storage[LEGACY_KEYS.surveys]);
  if (surveys.error || (surveys.present && !Array.isArray(surveys.value))) {
    warnings.push('Saved surveys could not be read and were skipped.');
  } else if (Array.isArray(surveys.value)) {
    const valid = surveys.value.filter(isSurveyRecord);
    if (valid.length < surveys.value.length) {
      warnings.push(`${surveys.value.length - valid.length} survey record(s) had an unsupported format and were skipped.`);
    }
    data.surveys = valid.map(normalizeSurvey);
  }

  const draft = parseJson(storage[LEGACY_KEYS.draft]);
  if (draft.present && !draft.error && isSurveyDraft(draft.value)) data.draft = draft.value;
  else if (draft.present && draft.value !== null) warnings.push('The saved survey draft could not be read and was skipped.');

  data.catalogItems = readLibraryCatalog(storage, warnings);
  return data;
}

function readLibraryCatalog(storage: Record<string, string>, warnings: string[]): FurnitureCatalogItem[] {
  let otherWorkspaceItems = 0;
  let current: FurnitureCatalogItem[] = [];
  for (const [key, value] of Object.entries(storage)) {
    if (!key.startsWith(LEGACY_KEYS.catalogPrefix)) continue;
    const parsed = parseJson(value);
    const items = Array.isArray(parsed.value) ? parsed.value.filter(isCatalogItem) : [];
    if (decodeURIComponent(key.slice(LEGACY_KEYS.catalogPrefix.length)) === LEGACY_LIBRARY_WORKSPACE_ID) {
      current = items;
    } else {
      otherWorkspaceItems += items.length;
    }
  }
  if (otherWorkspaceItems) {
    warnings.push(`${otherWorkspaceItems} catalog item(s) belong to other workspaces and were skipped.`);
  }

  const earlier = parseJson(storage[LEGACY_KEYS.catalogV1]);
  const merged = [...current];
  for (const candidate of Array.isArray(earlier.value) ? earlier.value.filter(isCatalogItem) : []) {
    if (merged.some(item => item.id === candidate.id || item.ftype === candidate.ftype)) continue;
    merged.push(candidate);
  }

  // Mirrors the old "standard shapes" migration: icon-based items become standard colored shapes.
  return merged.map(item => {
    if (!item.mapIcon && item.color) return item;
    const standard = { ...item, color: item.color ?? DEFAULT_FURNITURE_COLOR };
    delete standard.mapIcon;
    return standard;
  });
}

export type LegacySummary = {
  buildings: number;
  uploadedFloors: number;
  floorPlanFiles: number;
  layouts: number;
  earlierLayouts: number;
  surveys: number;
  catalogItems: number;
  catalogPhotos: number;
  hasDraft: boolean;
};

export function isBuiltInLegacyFloor(floor: Pick<LegacyFloor, 'stableId' | 'isBuiltIn'>): boolean {
  return floor.isBuiltIn || floor.stableId.startsWith('library-floor-');
}

export function isBuiltInCatalogItem(item: Pick<FurnitureCatalogItem, 'id'>): boolean {
  return item.id.startsWith('library-legacy-furniture-');
}

export function summarizeLegacy(data: LegacyData): LegacySummary {
  return {
    buildings: data.buildings.filter(building => building.id !== 'cal-poly-humboldt-library').length,
    uploadedFloors: data.floors.filter(floor => !isBuiltInLegacyFloor(floor)).length,
    floorPlanFiles: Object.keys(data.floorPlanFiles).length,
    layouts: Object.values(data.layoutsV2).reduce(
      (sum, entry) => sum + (entry?.draft ? 1 : 0) + (entry?.published ? 1 : 0), 0),
    earlierLayouts: Object.keys(data.layoutsV1).length,
    surveys: data.surveys.length,
    catalogItems: data.catalogItems.filter(item => !isBuiltInCatalogItem(item)).length,
    catalogPhotos: Object.keys(data.catalogPhotos).length,
    hasDraft: data.draft !== null
  };
}

export function hasLegacyData(summary: LegacySummary): boolean {
  return summary.buildings + summary.uploadedFloors + summary.layouts + summary.earlierLayouts +
    summary.surveys + summary.catalogItems + summary.catalogPhotos > 0 || summary.hasDraft;
}
