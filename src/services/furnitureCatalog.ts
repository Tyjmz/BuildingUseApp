import { createId } from './createId.ts';
import { getSnapshot, notify, requireBackend } from '../data/store.ts';
import type { NewCatalogItem } from '../data/backend.ts';

export const FURNITURE_SHAPES = [
  'rectangle',
  'square',
  'circle',
  'half-circle',
  'oval',
  'half-oval',
  'triangle',
  'L-shape',
  'U-shape',
  'arc',
  'bench',
  'workstation-cluster',
  'cog',
  'star'
] as const;

export const DEFAULT_FURNITURE_COLOR = '#ffffff';
export const CATALOG_PHOTO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const MAX_CATALOG_PHOTO_BYTES = 5 * 1024 * 1024;
export type FurnitureShape = typeof FURNITURE_SHAPES[number];
export const FURNITURE_SHAPE_LABELS: Record<FurnitureShape, string> = {
  rectangle: 'Rectangle',
  square: 'Square',
  circle: 'Circle',
  'half-circle': 'Half circle',
  oval: 'Oval',
  'half-oval': 'Half oval',
  triangle: 'Triangle',
  'L-shape': 'L-shape',
  'U-shape': 'U-shape',
  arc: 'Curved / arc',
  bench: 'Bench',
  'workstation-cluster': 'Workstation cluster',
  cog: 'Cog',
  star: 'Star'
};
export type CatalogDimensions = { widthCm: number; depthCm: number };
export type FurnitureMapIcon = { src: string; width: number; height: number };
export type FurnitureCatalogItem = {
  id: string;
  ftype: number;
  name: string;
  shape: FurnitureShape;
  color?: string;
  capacity: number;
  modelNumber?: string;
  dimensionsCm?: CatalogDimensions;
  mapIcon?: FurnitureMapIcon;
  imageKey?: string;
  supersedesFtype?: number;
  aliasesFtypes?: number[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type FurnitureCatalogInput = {
  name: string;
  shape: FurnitureShape;
  color?: string;
  capacity: number;
  modelNumber?: string;
  dimensionsCm?: CatalogDimensions;
  mapIcon?: FurnitureMapIcon;
  imageKey?: string;
};

export const CURRENT_LIBRARY_WORKSPACE_ID = 'cal-poly-humboldt-library';

export const DEFAULT_FOOTPRINTS: Record<FurnitureShape, CatalogDimensions> = {
  rectangle: { widthCm: 120, depthCm: 60 },
  square: { widthCm: 75, depthCm: 75 },
  circle: { widthCm: 90, depthCm: 90 },
  'half-circle': { widthCm: 90, depthCm: 45 },
  oval: { widthCm: 120, depthCm: 75 },
  'half-oval': { widthCm: 120, depthCm: 38 },
  triangle: { widthCm: 90, depthCm: 90 },
  'L-shape': { widthCm: 120, depthCm: 90 },
  'U-shape': { widthCm: 180, depthCm: 120 },
  arc: { widthCm: 150, depthCm: 75 },
  bench: { widthCm: 150, depthCm: 45 },
  'workstation-cluster': { widthCm: 160, depthCm: 160 },
  cog: { widthCm: 120, depthCm: 120 },
  star: { widthCm: 120, depthCm: 120 }
};

export function getDefaultFootprint(shape: FurnitureShape): CatalogDimensions {
  return { ...DEFAULT_FOOTPRINTS[shape] };
}

/** Reads the shared catalog loaded after sign-in; active and archived definitions are both returned. */
export function listFurnitureCatalogItems(
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): FurnitureCatalogItem[] {
  return structuredClone(getSnapshot().catalog[workspaceId] ?? []);
}

export function getLatestFurnitureCatalogDefinition(
  item: FurnitureCatalogItem,
  items: FurnitureCatalogItem[]
): FurnitureCatalogItem {
  const replacementsByTypeId = new Map(
    items.flatMap(candidate => [
      ...(candidate.supersedesFtype === undefined
        ? []
        : [[candidate.supersedesFtype, candidate] as const]),
      ...(candidate.aliasesFtypes ?? []).map(typeId => [typeId, candidate] as const)
    ])
  );
  let current = item;
  const visited = new Set<number>([item.ftype]);
  while (replacementsByTypeId.has(current.ftype)) {
    const replacement = replacementsByTypeId.get(current.ftype);
    if (!replacement || visited.has(replacement.ftype)) break;
    current = replacement;
    visited.add(current.ftype);
  }
  return current;
}

function workspaceItems(workspaceId: string): FurnitureCatalogItem[] {
  const catalog = getSnapshot().catalog;
  return catalog[workspaceId] ?? (catalog[workspaceId] = []);
}

/** Adds an item; the database assigns the next furniture type number so concurrent editors cannot collide. */
export async function createFurnitureCatalogItem(
  input: FurnitureCatalogInput,
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): Promise<FurnitureCatalogItem> {
  const clean = validateInput(input);
  const now = new Date().toISOString();
  const item: NewCatalogItem = {
    ...clean,
    id: createId(),
    active: true,
    createdAt: now,
    updatedAt: now
  };
  const stored = await requireBackend().insertCatalogItem(workspaceId, item);
  if (!stored) throw new Error('The furniture item could not be saved.');
  workspaceItems(workspaceId).push(stored);
  notify();
  return structuredClone(stored);
}

export async function updateFurnitureCatalogItem(
  id: string,
  input: FurnitureCatalogInput,
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): Promise<FurnitureCatalogItem> {
  const items = workspaceItems(workspaceId);
  const previous = items.find(item => item.id === id && item.active);
  if (!previous) throw new Error('The furniture item is no longer active.');

  const clean = validateInput(input);
  const now = new Date().toISOString();
  // Legacy revisions have no lineage metadata, so alias same-name history only when unambiguous.
  const sameNameVersions = items.filter(item =>
    item.name.trim().toLocaleLowerCase() === previous.name.trim().toLocaleLowerCase()
  );
  const aliasesFtypes = sameNameVersions.filter(item => item.ftype !== previous.ftype);
  const replacement: NewCatalogItem = {
    ...clean,
    id: createId(),
    supersedesFtype: previous.ftype,
    ...(sameNameVersions.filter(item => item.active).length === 1 && aliasesFtypes.length
      ? { aliasesFtypes: [...new Set([previous.ftype, ...aliasesFtypes.map(item => item.ftype)])] }
      : {}),
    active: true,
    createdAt: now,
    updatedAt: now
  };

  const backend = requireBackend();
  const stored = await backend.insertCatalogItem(workspaceId, replacement);
  if (!stored) throw new Error('The furniture item could not be saved.');
  items.push(stored);
  notify();
  const retired = { ...previous, active: false, updatedAt: now };
  await backend.updateCatalogItem(workspaceId, retired);
  items[items.findIndex(item => item.id === id)] = retired;
  notify();
  return structuredClone(stored);
}

export async function archiveFurnitureCatalogItem(
  id: string,
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): Promise<void> {
  const items = workspaceItems(workspaceId);
  const item = items.find(candidate => candidate.id === id && candidate.active);
  if (!item) throw new Error('The furniture item is no longer active.');
  const retired = { ...item, active: false, updatedAt: new Date().toISOString() };
  await requireBackend().updateCatalogItem(workspaceId, retired);
  items[items.findIndex(candidate => candidate.id === id)] = retired;
  notify();
}

export async function deleteFurnitureCatalogItem(
  item: FurnitureCatalogItem,
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): Promise<void> {
  if (item.active) throw new Error('Archive this furniture item before permanently deleting it.');
  await requireBackend().deleteCatalogItem(workspaceId, item);
  const items = workspaceItems(workspaceId);
  const index = items.findIndex(candidate => candidate.id === item.id);
  if (index >= 0) items.splice(index, 1);
  notify();
}

export function validateInput(input: FurnitureCatalogInput): Omit<FurnitureCatalogItem,
  'id' | 'ftype' | 'active' | 'createdAt' | 'updatedAt'> {
  const name = input.name.trim();
  if (!name) throw new Error('Enter an item name.');
  if (!FURNITURE_SHAPES.includes(input.shape)) throw new Error('Choose a supported map shape.');
  if (!Number.isInteger(input.capacity) || input.capacity < 1) {
    throw new Error('Seating capacity must be a positive whole number.');
  }
  const dimensions = input.dimensionsCm;
  if (dimensions && (
    !Number.isFinite(dimensions.widthCm) || dimensions.widthCm <= 0 ||
    !Number.isFinite(dimensions.depthCm) || dimensions.depthCm <= 0
  )) {
    throw new Error('Both real-world dimensions must be positive.');
  }

  const modelNumber = input.modelNumber?.trim();
  const color = (input.color ?? DEFAULT_FURNITURE_COLOR).trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(color)) throw new Error('Choose a valid item color.');
  return {
    name,
    shape: input.shape,
    color,
    capacity: input.capacity,
    ...(modelNumber ? { modelNumber } : {}),
    ...(dimensions ? { dimensionsCm: { ...dimensions } } : {}),
    ...(input.mapIcon ? { mapIcon: { ...input.mapIcon } } : {}),
    ...(input.imageKey ? { imageKey: input.imageKey } : {})
  };
}

export function isCatalogItem(value: unknown): value is FurnitureCatalogItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<FurnitureCatalogItem>;
  return typeof item.id === 'string' &&
    typeof item.ftype === 'number' &&
    typeof item.name === 'string' &&
    FURNITURE_SHAPES.includes(item.shape as FurnitureShape) &&
    (item.color === undefined || (
      typeof item.color === 'string' && /^#[0-9a-f]{6}$/i.test(item.color)
    )) &&
    Number.isInteger(item.capacity) &&
    Number(item.capacity) > 0 &&
    (!item.mapIcon || (
      typeof item.mapIcon.src === 'string' &&
      Number.isFinite(item.mapIcon.width) &&
      Number.isFinite(item.mapIcon.height)
    )) &&
    (item.supersedesFtype === undefined || Number.isInteger(item.supersedesFtype)) &&
    (item.aliasesFtypes === undefined || (
      Array.isArray(item.aliasesFtypes) &&
      item.aliasesFtypes.every(typeId => Number.isInteger(typeId))
    )) &&
    typeof item.active === 'boolean' &&
    typeof item.createdAt === 'string' &&
    typeof item.updatedAt === 'string';
}

export function validateCatalogPhoto(file: Blob): void {
  if (!(CATALOG_PHOTO_TYPES as readonly string[]).includes(file.type)) {
    throw new Error('Choose a PNG, JPEG, or WebP photo.');
  }
  if (file.size > MAX_CATALOG_PHOTO_BYTES) {
    throw new Error('Catalog photos must be 5 MB or smaller.');
  }
}

export async function saveFurnitureCatalogImage(file: File): Promise<string> {
  validateCatalogPhoto(file);
  const key = createId();
  await requireBackend().uploadCatalogPhoto(key, file);
  return key;
}

export async function loadFurnitureCatalogImage(imageKey: string): Promise<string | null> {
  const blob = await requireBackend().downloadCatalogPhoto(imageKey);
  return blob ? URL.createObjectURL(blob) : null;
}
