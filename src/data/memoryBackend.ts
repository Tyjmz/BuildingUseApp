import type { DataBackend, FloorLayouts, NewCatalogItem, SaveResult, Snapshot } from './backend.ts';
import { emptySnapshot } from './store.ts';
import { libraryBuilding, libraryCatalogItems, libraryFloors, LIBRARY_WORKSPACE_ID } from './seed.ts';
import type { Building, ManagedFloor } from '../services/buildingStore.ts';
import type { FurnitureCatalogItem } from '../services/furnitureCatalog.ts';
import type { LayoutDocument } from '../services/layoutStore.ts';
import type { Survey } from '../services/spaceUseService.ts';
import type { SurveyDraft } from '../services/surveyDraftStore.ts';

export type MemoryBackendOptions = {
  /** Mirrors the database seed rows (library building, floors, and legacy catalog). Default true. */
  seeded?: boolean;
  /** Non-admin users cannot delete buildings/floors or write the catalog, as in RLS. Default true. */
  admin?: boolean;
};

/** A test double that follows the same rules as the Supabase schema (uniqueness, admin-only writes). */
export function createMemoryBackend(options: MemoryBackendOptions = {}): DataBackend & {
  state: Snapshot;
  floorFiles: Map<string, Blob>;
  catalogPhotos: Map<string, Blob>;
} {
  const admin = options.admin ?? true;
  const state = emptySnapshot();
  const floorFiles = new Map<string, Blob>();
  const catalogPhotos = new Map<string, Blob>();
  if (options.seeded ?? true) {
    state.buildings.push(libraryBuilding());
    state.floors.push(...libraryFloors());
    state.catalog[LIBRARY_WORKSPACE_ID] = libraryCatalogItems();
  }

  const requireAdmin = () => {
    if (!admin) throw new Error('Only administrators can do that.');
  };
  const clone = <T,>(value: T): T => structuredClone(value);

  return {
    state,
    floorFiles,
    catalogPhotos,
    async loadAll() {
      return clone(state);
    },
    async loadSurveys() {
      return clone(state.surveys);
    },
    async insertBuilding(building: Building, ifMissing = false): Promise<SaveResult> {
      if (state.buildings.some(item => item.id === building.id)) {
        if (ifMissing) return 'exists';
        throw new Error('This building already exists.');
      }
      state.buildings.push(clone(building));
      return 'created';
    },
    async insertFloor(floor: ManagedFloor, file?: Blob, ifMissing = false): Promise<SaveResult> {
      if (!state.buildings.some(item => item.id === floor.buildingId)) {
        throw new Error('The building no longer exists.');
      }
      if (state.floors.some(item => item.stableId === floor.stableId)) {
        if (ifMissing) return 'exists';
        throw new Error('This floor already exists.');
      }
      if (state.floors.some(item =>
        item.buildingId === floor.buildingId &&
        item.name.trim().toLowerCase() === floor.name.trim().toLowerCase()
      )) {
        if (ifMissing) return 'exists';
        throw new Error('This building already has a floor with that name.');
      }
      if (file && floor.imagePath) floorFiles.set(floor.imagePath, file);
      state.floors.push(clone(floor));
      return 'created';
    },
    async deleteBuilding(buildingId: string) {
      requireAdmin();
      const doomed = state.floors.filter(floor => floor.buildingId === buildingId);
      state.buildings = state.buildings.filter(item => item.id !== buildingId);
      state.floors = state.floors.filter(floor => floor.buildingId !== buildingId);
      for (const floor of doomed) {
        delete state.layouts[floor.stableId];
        if (floor.imagePath) floorFiles.delete(floor.imagePath);
      }
    },
    async deleteFloor(floorId: string) {
      requireAdmin();
      const floor = state.floors.find(item => item.stableId === floorId);
      state.floors = state.floors.filter(item => item.stableId !== floorId);
      delete state.layouts[floorId];
      if (floor?.imagePath) floorFiles.delete(floor.imagePath);
    },
    async downloadFloorPlan(path: string) {
      return floorFiles.get(path) ?? null;
    },
    async saveLayoutDraft(floorId: string, layout: LayoutDocument, ifMissing = false): Promise<SaveResult> {
      const current: FloorLayouts = state.layouts[floorId] ?? {};
      if (ifMissing && current.draft) return 'exists';
      state.layouts[floorId] = { ...current, draft: clone(layout) };
      return 'created';
    },
    async publishLayout(floorId: string, layout: LayoutDocument) {
      const current = state.layouts[floorId];
      const published: LayoutDocument = {
        ...clone(layout),
        version: (current?.published?.version ?? 0) + 1,
        status: 'published'
      };
      state.layouts[floorId] = { published };
      return clone(published);
    },
    async upsertSurvey(survey: Survey, ifMissing = false): Promise<SaveResult> {
      const index = state.surveys.findIndex(item => item.id === survey.id);
      if (index >= 0) {
        if (ifMissing) return 'exists';
        state.surveys[index] = clone(survey);
        return 'created';
      }
      state.surveys.unshift(clone(survey));
      return 'created';
    },
    async saveDraft(draft: SurveyDraft, ifMissing = false): Promise<SaveResult> {
      if (ifMissing && state.draft) return 'exists';
      state.draft = clone(draft);
      return 'created';
    },
    async clearDraft() {
      state.draft = null;
    },
    async insertCatalogItem(
      workspaceId: string,
      item: NewCatalogItem,
      ifMissing = false
    ): Promise<FurnitureCatalogItem | null> {
      requireAdmin();
      const items = state.catalog[workspaceId] ?? (state.catalog[workspaceId] = []);
      if (items.some(candidate => candidate.id === item.id)) {
        if (ifMissing) return null;
        throw new Error('This catalog item already exists.');
      }
      const ftype = item.ftype ?? Math.max(999, ...items.map(candidate => candidate.ftype)) + 1;
      if (items.some(candidate => candidate.ftype === ftype)) {
        throw new Error('That furniture type number is already in use.');
      }
      const stored = { ...clone(item), ftype } as FurnitureCatalogItem;
      items.push(stored);
      return clone(stored);
    },
    async updateCatalogItem(workspaceId: string, item: FurnitureCatalogItem) {
      requireAdmin();
      const items = state.catalog[workspaceId] ?? [];
      const index = items.findIndex(candidate => candidate.id === item.id);
      if (index < 0) throw new Error('The furniture item no longer exists.');
      items[index] = clone(item);
    },
    async deleteCatalogItem(workspaceId: string, item: FurnitureCatalogItem) {
      requireAdmin();
      if (item.active) throw new Error('Archive this furniture item before permanently deleting it.');
      const items = state.catalog[workspaceId] ?? [];
      const index = items.findIndex(candidate => candidate.id === item.id && !candidate.active);
      if (index < 0) throw new Error('The furniture item no longer exists.');
      items.splice(index, 1);
      if (item.imageKey) catalogPhotos.delete(item.imageKey);
    },
    async uploadCatalogPhoto(key: string, file: Blob, ifMissing = false): Promise<SaveResult> {
      requireAdmin();
      if (catalogPhotos.has(key)) {
        if (ifMissing) return 'exists';
        throw new Error('This photo already exists.');
      }
      catalogPhotos.set(key, file);
      return 'created';
    },
    async downloadCatalogPhoto(key: string) {
      return catalogPhotos.get(key) ?? null;
    }
  };
}
