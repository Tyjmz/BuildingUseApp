import type { DataBackend, Snapshot } from '../data/backend.ts';
import { createId } from '../services/createId.ts';
import { MAX_CATALOG_PHOTO_BYTES, CATALOG_PHOTO_TYPES, CURRENT_LIBRARY_WORKSPACE_ID } from '../services/furnitureCatalog.ts';
import type { FurnitureCatalogItem } from '../services/furnitureCatalog.ts';
import { MAX_FLOOR_PLAN_BYTES, DEFAULT_BUILDING_ID } from '../services/buildingStore.ts';
import type { Building, ManagedFloor } from '../services/buildingStore.ts';
import type { LayoutDocument } from '../services/layoutStore.ts';
import { getRegions } from '../services/spaceUseService.ts';
import type { FurnitureItem, Survey } from '../services/spaceUseService.ts';
import type { SurveyDraft } from '../services/surveyDraftStore.ts';
import { floorPlanContentType, floorPlanExtension, floorPlanStoragePath } from '../data/rowMapping.ts';
import { isBuiltInCatalogItem, isBuiltInLegacyFloor } from './legacyData.ts';
import type { LegacyData } from './legacyData.ts';

export type ItemKind = 'building' | 'floor' | 'catalogPhoto' | 'catalogItem' | 'layout' | 'survey' | 'draft';
export type PlanAction = 'create' | 'archive' | 'exists' | 'builtin' | 'skip';

type Base = { id: string; label: string; action: PlanAction; reason?: string };
export type PlanItem =
  | (Base & { kind: 'building'; building: Building })
  | (Base & { kind: 'floor'; floor?: ManagedFloor; file?: Blob })
  | (Base & { kind: 'catalogPhoto'; key: string; file: Blob })
  | (Base & { kind: 'catalogItem'; item: FurnitureCatalogItem })
  | (Base & { kind: 'layout'; floorId: string; status: 'draft' | 'published'; layout?: LayoutDocument })
  | (Base & { kind: 'survey'; survey: Survey })
  | (Base & { kind: 'draft'; draft: SurveyDraft });

export type ImportPlan = {
  items: PlanItem[];
  /** Old furniture type number -> new number, for items whose number was already taken. */
  ftypeRemap: Record<number, number>;
  warnings: string[];
};

export type KindCounts = Record<PlanAction | 'failed', number>;
export type ImportReport = {
  byKind: Record<ItemKind, KindCounts>;
  failures: Array<{ kind: ItemKind; label: string; message: string }>;
};

type KnownFloor = { stableId: string; name: string; buildingId: string; buildingName: string; isBuiltIn: boolean };

function remapFurniture(items: FurnitureItem[], remap: Record<number, number>): FurnitureItem[] {
  return items.map(item => remap[item.typeId] === undefined ? item : { ...item, typeId: remap[item.typeId] });
}

function remapSurvey(survey: Survey, remap: Record<number, number>): Survey {
  return { ...survey, furniture: remapFurniture(survey.furniture, remap) };
}

function nameKey(buildingId: string, name: string): string {
  return `${buildingId}\u0000${name.trim().toLowerCase()}`;
}

function planCatalog(
  data: LegacyData,
  server: Snapshot,
  isAdmin: boolean,
  items: PlanItem[],
  warnings: string[]
): Record<number, number> {
  const serverItems = server.catalog[CURRENT_LIBRARY_WORKSPACE_ID] ?? [];
  const serverById = new Map(serverItems.map(item => [item.id, item]));
  const reserved = new Set<number>([
    ...serverItems.map(item => item.ftype),
    ...data.catalogItems.map(item => item.ftype)
  ]);
  const taken = new Set(serverItems.map(item => item.ftype));
  const remap: Record<number, number> = {};
  let counter = Math.max(999, ...reserved);

  const photos: PlanItem[] = [];
  const catalog: PlanItem[] = [];
  const pending: Array<{ item: FurnitureCatalogItem; ftype: number }> = [];

  for (const item of data.catalogItems) {
    const existing = serverById.get(item.id);
    if (existing && existing.ftype !== item.ftype) {
      remap[item.ftype] = existing.ftype;
    }
    if (isBuiltInCatalogItem(item) || existing) {
      const archive = existing?.active && !item.active;
      if (!existing) continue;
      catalog.push({
        kind: 'catalogItem', id: item.id, label: item.name, item: existing,
        action: archive ? (isAdmin ? 'archive' : 'skip') : isBuiltInCatalogItem(item) ? 'builtin' : 'exists',
        ...(archive && !isAdmin ? { reason: 'Only administrators can change the catalog.' } : {})
      });
      continue;
    }
    if (!isAdmin) {
      catalog.push({
        kind: 'catalogItem', id: item.id, label: item.name, item, action: 'skip',
        reason: 'Only administrators can import catalog items.'
      });
      continue;
    }
    let ftype = item.ftype;
    if (taken.has(ftype)) {
      do counter += 1; while (reserved.has(counter) || taken.has(counter));
      ftype = counter;
      remap[item.ftype] = ftype;
    }
    taken.add(ftype);
    pending.push({ item, ftype });
  }

  for (const { item, ftype } of pending) {
    const prepared: FurnitureCatalogItem = {
      ...item,
      ftype,
      ...(item.supersedesFtype !== undefined
        ? { supersedesFtype: remap[item.supersedesFtype] ?? item.supersedesFtype }
        : {}),
      ...(item.aliasesFtypes ? { aliasesFtypes: item.aliasesFtypes.map(value => remap[value] ?? value) } : {})
    };
    if (prepared.imageKey) {
      const photo = data.catalogPhotos[prepared.imageKey];
      const type = photo?.blob.type;
      if (!photo) {
        warnings.push(`"${item.name}": its photo was missing from the old storage and was not imported.`);
        delete prepared.imageKey;
      } else if (!(CATALOG_PHOTO_TYPES as readonly string[]).includes(type) || photo.blob.size > MAX_CATALOG_PHOTO_BYTES) {
        warnings.push(`"${item.name}": its photo is not a PNG/JPEG/WebP up to 5 MB and was not imported.`);
        delete prepared.imageKey;
      } else {
        photos.push({
          kind: 'catalogPhoto', id: prepared.imageKey, label: `Photo for ${item.name}`,
          key: prepared.imageKey, file: photo.blob, action: 'create'
        });
      }
    }
    catalog.push({ kind: 'catalogItem', id: item.id, label: item.name, item: prepared, action: 'create' });
  }

  items.push(...photos, ...catalog);
  if (!isAdmin && data.catalogItems.some(item => !isBuiltInCatalogItem(item) && !serverById.has(item.id))) {
    warnings.push('Layouts or surveys that use custom catalog items may show them as generic until an administrator imports the catalog.');
  }
  return remap;
}

/** Works out, without writing anything, what an import would create, skip, or leave alone. */
export function planImport(data: LegacyData, server: Snapshot, options: { isAdmin: boolean }): ImportPlan {
  const items: PlanItem[] = [];
  const warnings = [...data.warnings];

  const buildingIds = new Set(server.buildings.map(building => building.id));
  const buildingNames = new Map(server.buildings.map(building => [building.id, building.name]));
  for (const building of data.buildings) {
    if (building.id === DEFAULT_BUILDING_ID) {
      items.push({ kind: 'building', id: building.id, label: building.name, building, action: 'builtin' });
    } else if (buildingIds.has(building.id)) {
      items.push({ kind: 'building', id: building.id, label: building.name, building, action: 'exists' });
    } else {
      items.push({ kind: 'building', id: building.id, label: building.name, building, action: 'create' });
      buildingIds.add(building.id);
      buildingNames.set(building.id, building.name);
    }
  }

  const floorIds = new Set(server.floors.map(floor => floor.stableId));
  const floorNames = new Set(server.floors.map(floor => nameKey(floor.buildingId, floor.name)));
  const known = new Map<string, KnownFloor>(server.floors.map(floor => [floor.stableId, floor]));
  for (const floor of data.floors) {
    const label = `${floor.buildingName} · ${floor.name}`;
    if (isBuiltInLegacyFloor(floor)) continue;
    const skip = (reason: string): void => {
      items.push({ kind: 'floor', id: floor.stableId, label, action: 'skip', reason });
    };
    if (floorIds.has(floor.stableId)) {
      items.push({ kind: 'floor', id: floor.stableId, label, action: 'exists' });
      continue;
    }
    if (!buildingIds.has(floor.buildingId)) {
      skip('Its building was not found.');
      continue;
    }
    const file = floor.imageBlobId ? data.floorPlanFiles[floor.imageBlobId] : undefined;
    if (!file) {
      skip('The uploaded floor plan file is missing from the old storage.');
      continue;
    }
    const extension = floorPlanExtension(file.blob.type, file.name);
    if (!['svg', 'png', 'jpg'].includes(extension)) {
      skip('Only SVG, PNG, and JPEG floor plans can be imported.');
      continue;
    }
    if (!file.blob.size || file.blob.size > MAX_FLOOR_PLAN_BYTES) {
      skip('The floor plan file is empty or larger than 10 MB.');
      continue;
    }
    if (floorNames.has(nameKey(floor.buildingId, floor.name))) {
      skip('That building already has a floor with this name.');
      continue;
    }
    const buildingName = buildingNames.get(floor.buildingId) ?? floor.buildingName;
    const path = floorPlanStoragePath(floor.buildingId, floor.stableId, extension);
    const planned: ManagedFloor = {
      id: floor.stableId,
      stableId: floor.stableId,
      buildingId: floor.buildingId,
      buildingName,
      name: floor.name,
      image: '',
      imagePath: path,
      isBuiltIn: false
    };
    items.push({
      kind: 'floor', id: floor.stableId, label, floor: planned, action: 'create',
      file: new Blob([file.blob], { type: floorPlanContentType(path) })
    });
    floorIds.add(floor.stableId);
    floorNames.add(nameKey(floor.buildingId, floor.name));
    known.set(floor.stableId, planned);
  }

  const remap = planCatalog(data, server, options.isAdmin, items, warnings);

  const resolveFloorId = (key: string): string | undefined => {
    const colon = key.indexOf(':');
    if (colon > 0) return key.slice(colon + 1);
    return [...known.values()].find(floor => floor.isBuiltIn && floor.name === key)?.stableId;
  };

  const layoutKeys = Object.keys(data.layoutsV2).sort(
    (left, right) => Number(right.includes(':')) - Number(left.includes(':'))
  );
  const seenLayouts = new Set<string>();
  const floorsWithLegacyLayout = new Set<string>();
  for (const key of layoutKeys) {
    const floorId = resolveFloorId(key);
    const entry = data.layoutsV2[key];
    for (const status of ['draft', 'published'] as const) {
      const layout = entry?.[status];
      if (!layout) continue;
      const label = `${status === 'draft' ? 'Draft' : 'Published'} layout · ${layout.floorName ?? key}`;
      const id = `${status}:${floorId ?? key}`;
      const floor = floorId ? known.get(floorId) : undefined;
      if (!floorId || !floor) {
        items.push({ kind: 'layout', id, label, floorId: floorId ?? key, status, layout, action: 'skip', reason: 'Its floor was not found.' });
        continue;
      }
      if (seenLayouts.has(id)) continue;
      seenLayouts.add(id);
      floorsWithLegacyLayout.add(floorId);
      const exists = Boolean(server.layouts[floorId]?.[status]);
      items.push({
        kind: 'layout', id, label, floorId, status, action: exists ? 'exists' : 'create',
        layout: {
          ...layout,
          floorName: floor.name,
          buildingId: floor.buildingId,
          buildingName: floor.buildingName,
          floorStableId: floorId,
          furniture: remapFurniture(layout.furniture ?? [], remap)
        }
      });
    }
  }

  for (const [key, furniture] of Object.entries(data.layoutsV1)) {
    const floorId = resolveFloorId(key);
    const floor = floorId ? known.get(floorId) : undefined;
    const label = `Earlier layout · ${floor?.name ?? key}`;
    const id = `v1:${floorId ?? key}`;
    if (!floorId || !floor) {
      items.push({ kind: 'layout', id, label, floorId: floorId ?? key, status: 'draft', action: 'skip', reason: 'Its floor was not found.' });
      continue;
    }
    if (floorsWithLegacyLayout.has(floorId) || server.layouts[floorId]?.draft || server.layouts[floorId]?.published) {
      items.push({ kind: 'layout', id, label, floorId, status: 'draft', action: 'skip', reason: 'A newer layout already exists for this floor.' });
      continue;
    }
    floorsWithLegacyLayout.add(floorId);
    items.push({
      kind: 'layout', id, label, floorId, status: 'draft', action: 'create',
      layout: {
        schemaVersion: 2,
        id: createId(),
        floorName: floor.name,
        buildingId: floor.buildingId,
        buildingName: floor.buildingName,
        floorStableId: floorId,
        version: 0,
        status: 'draft',
        updatedAt: new Date().toISOString(),
        regions: floor.isBuiltIn ? getRegions(floor.name) : [],
        furniture: remapFurniture(furniture, remap)
      }
    });
  }

  const serverSurveyIds = new Set(server.surveys.map(survey => survey.id));
  for (const survey of data.surveys) {
    items.push({
      kind: 'survey', id: survey.id, label: survey.title, survey: remapSurvey(survey, remap),
      action: serverSurveyIds.has(survey.id) ? 'exists' : 'create'
    });
  }

  if (data.draft) {
    items.push({
      kind: 'draft', id: 'draft', label: `Unfinished survey · ${data.draft.survey.floorName}`,
      action: server.draft ? 'exists' : 'create',
      ...(server.draft ? { reason: 'You already have a draft saved in the shared workspace.' } : {}),
      draft: {
        ...data.draft,
        survey: remapSurvey(data.draft.survey, remap),
        surveyProgressByFloor: Object.fromEntries(
          Object.entries(data.draft.surveyProgressByFloor).map(([key, survey]) => [key, remapSurvey(survey, remap)])
        )
      }
    });
  }

  return { items, ftypeRemap: remap, warnings };
}

export function countPlan(plan: ImportPlan): Record<ItemKind, KindCounts> {
  const kinds: ItemKind[] = ['building', 'floor', 'catalogPhoto', 'catalogItem', 'layout', 'survey', 'draft'];
  const empty = (): KindCounts => ({ create: 0, archive: 0, exists: 0, builtin: 0, skip: 0, failed: 0 });
  const counts = Object.fromEntries(kinds.map(kind => [kind, empty()])) as Record<ItemKind, KindCounts>;
  for (const item of plan.items) counts[item.kind][item.action] += 1;
  return counts;
}

/** Applies a plan. Nothing is deleted or overwritten; records that already exist are left untouched. */
export async function executeImport(
  plan: ImportPlan,
  backend: DataBackend,
  onProgress?: (message: string) => void
): Promise<ImportReport> {
  const byKind = countPlan(plan);
  const failures: ImportReport['failures'] = [];
  const todo = plan.items.filter(item => item.action === 'create' || item.action === 'archive');

  for (const [index, item] of todo.entries()) {
    onProgress?.(`Importing ${index + 1} of ${todo.length}: ${item.label}`);
    try {
      let result: 'created' | 'exists' | 'archived' = 'created';
      switch (item.kind) {
        case 'building':
          result = await backend.insertBuilding(item.building, true);
          break;
        case 'floor':
          if (!item.floor || !item.file) throw new Error('Missing floor plan data.');
          result = await backend.insertFloor(item.floor, item.file, true);
          break;
        case 'catalogPhoto':
          result = await backend.uploadCatalogPhoto(item.key, item.file, true);
          break;
        case 'catalogItem':
          if (item.action === 'archive') {
            await backend.updateCatalogItem(CURRENT_LIBRARY_WORKSPACE_ID, {
              ...item.item, active: false, updatedAt: new Date().toISOString()
            });
            result = 'archived';
          } else {
            result = (await backend.insertCatalogItem(CURRENT_LIBRARY_WORKSPACE_ID, item.item, true)) ? 'created' : 'exists';
          }
          break;
        case 'layout':
          if (!item.layout) throw new Error('Missing layout data.');
          if (item.status === 'published') await backend.publishLayout(item.floorId, item.layout);
          else result = await backend.saveLayoutDraft(item.floorId, item.layout, true);
          break;
        case 'survey':
          result = await backend.upsertSurvey(item.survey, true);
          break;
        case 'draft':
          result = await backend.saveDraft(item.draft, true);
          break;
      }
      if (result === 'exists') {
        byKind[item.kind][item.action] -= 1;
        byKind[item.kind].exists += 1;
      }
    } catch (error) {
      byKind[item.kind][item.action] -= 1;
      byKind[item.kind].failed += 1;
      failures.push({
        kind: item.kind,
        label: item.label,
        message: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }
  return { byKind, failures };
}

/** After importing, everything that was meant to be imported must now exist on the server. */
export function verifyImport(data: LegacyData, serverAfter: Snapshot, options: { isAdmin: boolean }): PlanItem[] {
  return planImport(data, serverAfter, options).items.filter(
    item => item.action === 'create' || item.action === 'archive'
  );
}
