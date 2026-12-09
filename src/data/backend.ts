import type { Building, ManagedFloor } from '../services/buildingStore.ts';
import type { FurnitureCatalogItem } from '../services/furnitureCatalog.ts';
import type { LayoutDocument } from '../services/layoutStore.ts';
import type { Survey } from '../services/spaceUseService.ts';
import type { SurveyDraft } from '../services/surveyDraftStore.ts';

export type FloorLayouts = { draft?: LayoutDocument; published?: LayoutDocument };
export type NewCatalogItem = Omit<FurnitureCatalogItem, 'ftype'> & { ftype?: number };
export type SaveResult = 'created' | 'exists';

/** Everything the screens read synchronously; it is filled from the backend after sign-in. */
export type Snapshot = {
  buildings: Building[];
  floors: ManagedFloor[];
  layouts: Record<string, FloorLayouts>;
  surveys: Survey[];
  catalog: Record<string, FurnitureCatalogItem[]>;
  draft: SurveyDraft | null;
};

/**
 * Persistence used by the services. Methods taking `ifMissing` never overwrite an existing record
 * and report 'exists' instead, which keeps imports idempotent.
 */
export interface DataBackend {
  loadAll(): Promise<Snapshot>;
  loadSurveys(): Promise<Survey[]>;
  insertBuilding(building: Building, ifMissing?: boolean): Promise<SaveResult>;
  /** Uploads `file` to floor.imagePath (when given) and inserts the floor row. */
  insertFloor(floor: ManagedFloor, file?: Blob, ifMissing?: boolean): Promise<SaveResult>;
  deleteBuilding(buildingId: string): Promise<void>;
  deleteFloor(floorId: string): Promise<void>;
  downloadFloorPlan(path: string): Promise<Blob | null>;
  saveLayoutDraft(floorId: string, layout: LayoutDocument, ifMissing?: boolean): Promise<SaveResult>;
  publishLayout(floorId: string, layout: LayoutDocument): Promise<LayoutDocument>;
  upsertSurvey(survey: Survey, ifMissing?: boolean): Promise<SaveResult>;
  saveDraft(draft: SurveyDraft, ifMissing?: boolean): Promise<SaveResult>;
  clearDraft(): Promise<void>;
  /** Returns the stored item, or null when ifMissing was set and the id already exists. */
  insertCatalogItem(
    workspaceId: string,
    item: NewCatalogItem,
    ifMissing?: boolean
  ): Promise<FurnitureCatalogItem | null>;
  updateCatalogItem(workspaceId: string, item: FurnitureCatalogItem): Promise<void>;
  deleteCatalogItem(workspaceId: string, item: FurnitureCatalogItem): Promise<void>;
  uploadCatalogPhoto(key: string, file: Blob, ifMissing?: boolean): Promise<SaveResult>;
  downloadCatalogPhoto(key: string): Promise<Blob | null>;
}
