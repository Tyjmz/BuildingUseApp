import { assetUrl } from '../services/assetUrl.ts';
import type { Building, ManagedFloor } from '../services/buildingStore.ts';
import type { FurnitureCatalogItem } from '../services/furnitureCatalog.ts';
import type { LayoutDocument } from '../services/layoutStore.ts';
import type { Survey } from '../services/spaceUseService.ts';
import type { NewCatalogItem } from './backend.ts';

export type BuildingRow = { id: string; name: string };
export type FloorRow = {
  id: string;
  building_id: string;
  name: string;
  is_built_in: boolean;
  legacy_id: number | null;
  static_image: string | null;
  image_path: string | null;
};
export type CatalogRow = {
  id: string;
  workspace_id: string;
  ftype: number;
  name: string;
  shape: FurnitureCatalogItem['shape'];
  color: string | null;
  capacity: number;
  model_number: string | null;
  dimensions_cm: FurnitureCatalogItem['dimensionsCm'] | null;
  map_icon: FurnitureCatalogItem['mapIcon'] | null;
  image_key: string | null;
  supersedes_ftype: number | null;
  aliases_ftypes: number[] | null;
  active: boolean;
  created_at: string;
  updated_at: string;
};

export function buildingFromRow(row: BuildingRow): Building {
  return { id: row.id, name: row.name };
}

export function floorFromRow(row: FloorRow, buildingName: string): ManagedFloor {
  return {
    id: row.legacy_id ?? row.id,
    stableId: row.id,
    buildingId: row.building_id,
    buildingName,
    name: row.name,
    image: row.static_image ? assetUrl(row.static_image) : '',
    ...(row.image_path ? { imagePath: row.image_path } : {}),
    isBuiltIn: row.is_built_in
  };
}

export function floorToRow(floor: ManagedFloor) {
  return {
    id: floor.stableId,
    building_id: floor.buildingId,
    name: floor.name,
    is_built_in: floor.isBuiltIn,
    image_path: floor.imagePath ?? null,
    static_image: null as string | null
  };
}

export function catalogFromRow(row: CatalogRow): FurnitureCatalogItem {
  return {
    id: row.id,
    ftype: row.ftype,
    name: row.name,
    shape: row.shape,
    ...(row.color ? { color: row.color } : {}),
    capacity: row.capacity,
    ...(row.model_number ? { modelNumber: row.model_number } : {}),
    ...(row.dimensions_cm ? { dimensionsCm: row.dimensions_cm } : {}),
    ...(row.map_icon ? { mapIcon: row.map_icon } : {}),
    ...(row.image_key ? { imageKey: row.image_key } : {}),
    ...(row.supersedes_ftype !== null ? { supersedesFtype: row.supersedes_ftype } : {}),
    ...(row.aliases_ftypes?.length ? { aliasesFtypes: row.aliases_ftypes } : {}),
    active: row.active,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function catalogToRow(workspaceId: string, item: NewCatalogItem) {
  return {
    id: item.id,
    workspace_id: workspaceId,
    ...(item.ftype === undefined ? {} : { ftype: item.ftype }),
    name: item.name,
    shape: item.shape,
    color: item.color ?? null,
    capacity: item.capacity,
    model_number: item.modelNumber ?? null,
    dimensions_cm: item.dimensionsCm ?? null,
    map_icon: item.mapIcon ?? null,
    image_key: item.imageKey ?? null,
    supersedes_ftype: item.supersedesFtype ?? null,
    aliases_ftypes: item.aliasesFtypes ?? null,
    active: item.active,
    created_at: item.createdAt,
    updated_at: item.updatedAt
  };
}

export function surveyToRow(survey: Survey) {
  return {
    id: survey.id,
    building_id: survey.buildingId ?? null,
    floor_id: survey.floorStableId ?? String(survey.floorId),
    floor_stable_id: survey.floorStableId ?? null,
    title: survey.title,
    surveyor_name: survey.surveyor,
    created_at: survey.createdAt,
    layout_id: survey.layoutId ?? null,
    layout_version: survey.layoutVersion ?? null,
    data: survey
  };
}

/** Draft layouts use a deterministic row id so saving the draft is a plain upsert on the primary key. */
export function draftLayoutRowId(floorId: string): string {
  return `draft:${floorId}`;
}

export function layoutToDraftRow(floorId: string, layout: LayoutDocument) {
  return {
    id: draftLayoutRowId(floorId),
    floor_id: floorId,
    status: 'draft' as const,
    version: layout.version,
    data: layout
  };
}

const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/svg+xml': 'svg',
  'image/png': 'png',
  'image/jpeg': 'jpg'
};

export function floorPlanExtension(contentType: string, filename = ''): string {
  const fromType = EXTENSION_BY_TYPE[contentType];
  if (fromType) return fromType;
  const fromName = filename.split('.').pop()?.toLowerCase() ?? '';
  return fromName === 'jpeg' ? 'jpg' : fromName;
}

export function floorPlanContentType(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase();
  if (extension === 'svg') return 'image/svg+xml';
  if (extension === 'png') return 'image/png';
  return 'image/jpeg';
}

export function floorPlanStoragePath(buildingId: string, floorId: string, extension: string): string {
  return `${buildingId}/${floorId}.${extension}`;
}
