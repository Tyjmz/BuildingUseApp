import legacyFurnitureData from '../data/furniture.json' with { type: 'json' };

export const FURNITURE_SHAPES = [
  'rectangle',
  'square',
  'circle',
  'oval',
  'triangle',
  'L-shape'
] as const;

export const DEFAULT_FURNITURE_COLOR = '#ffffff';
export type FurnitureShape = typeof FURNITURE_SHAPES[number];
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
const STORAGE_KEY_PREFIX = 'spaceuse.furnitureCatalog.v2.';
const OLD_STORAGE_KEY = 'spaceuse.furnitureCatalog.v1';
const LIBRARY_MIGRATION_KEY = `spaceuse.furnitureCatalog.libraryMigration.v1.${CURRENT_LIBRARY_WORKSPACE_ID}`;
const LIBRARY_SHAPE_MIGRATION_KEY = `spaceuse.furnitureCatalog.libraryShapeMigration.v1.${CURRENT_LIBRARY_WORKSPACE_ID}`;
const IMAGE_DB_NAME = 'spaceuse.furnitureCatalog.images';
const IMAGE_STORE_NAME = 'images';

type LegacyFurnitureType = {
  ftype: number;
  name: string;
  seats: number;
};

export const DEFAULT_FOOTPRINTS: Record<FurnitureShape, CatalogDimensions> = {
  rectangle: { widthCm: 120, depthCm: 60 },
  square: { widthCm: 75, depthCm: 75 },
  circle: { widthCm: 90, depthCm: 90 },
  oval: { widthCm: 120, depthCm: 75 },
  triangle: { widthCm: 90, depthCm: 90 },
  'L-shape': { widthCm: 120, depthCm: 90 }
};

export function getDefaultFootprint(shape: FurnitureShape): CatalogDimensions {
  return { ...DEFAULT_FOOTPRINTS[shape] };
}

export function listFurnitureCatalogItems(
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): FurnitureCatalogItem[] {
  if (workspaceId === CURRENT_LIBRARY_WORKSPACE_ID) {
    migrateLibraryCatalogOnce();
    migrateLibraryCatalogToStandardShapesOnce();
  }
  return readWorkspaceItems(workspaceId);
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

export function createFurnitureCatalogItem(
  input: FurnitureCatalogInput,
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): FurnitureCatalogItem {
  const clean = validateInput(input);
  const now = new Date().toISOString();
  const items = listFurnitureCatalogItems(workspaceId);
  const item: FurnitureCatalogItem = {
    ...clean,
    id: crypto.randomUUID(),
    ftype: nextTypeId(items),
    active: true,
    createdAt: now,
    updatedAt: now
  };
  writeItems(workspaceId, [...items, item]);
  return item;
}

export function updateFurnitureCatalogItem(
  id: string,
  input: FurnitureCatalogInput,
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): FurnitureCatalogItem {
  const items = listFurnitureCatalogItems(workspaceId);
  const previous = items.find(item => item.id === id && item.active);
  if (!previous) throw new Error('The furniture item is no longer active.');

  const clean = validateInput(input);
  const now = new Date().toISOString();
  // Legacy revisions have no lineage metadata, so alias same-name history only when unambiguous.
  const sameNameVersions = items.filter(item =>
    item.name.trim().toLocaleLowerCase() === previous.name.trim().toLocaleLowerCase()
  );
  const aliasesFtypes = sameNameVersions.filter(item => item.ftype !== previous.ftype);
  const updated: FurnitureCatalogItem = {
    ...clean,
    id: crypto.randomUUID(),
    ftype: nextTypeId(items),
    supersedesFtype: previous.ftype,
    ...(sameNameVersions.filter(item => item.active).length === 1 && aliasesFtypes.length
      ? { aliasesFtypes: [...new Set([previous.ftype, ...aliasesFtypes.map(item => item.ftype)])] }
      : {}),
    active: true,
    createdAt: now,
    updatedAt: now
  };

  writeItems(workspaceId, [
    ...items.map(item => item.id === id
      ? { ...item, active: false, updatedAt: now }
      : item),
    updated
  ]);
  return updated;
}

export function archiveFurnitureCatalogItem(
  id: string,
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): void {
  const items = listFurnitureCatalogItems(workspaceId);
  const item = items.find(candidate => candidate.id === id && candidate.active);
  if (!item) throw new Error('The furniture item is no longer active.');
  const now = new Date().toISOString();
  writeItems(workspaceId, items.map(candidate => candidate.id === id
    ? { ...candidate, active: false, updatedAt: now }
    : candidate));
}

function readWorkspaceItems(workspaceId: string): FurnitureCatalogItem[] {
  const parsed: unknown = JSON.parse(localStorage.getItem(storageKey(workspaceId)) ?? '[]');
  if (!Array.isArray(parsed)) {
    throw new Error('The saved furniture catalog is not a valid list.');
  }
  return parsed.filter(isCatalogItem);
}

function migrateLibraryCatalogOnce(): void {
  if (localStorage.getItem(LIBRARY_MIGRATION_KEY) === 'complete') return;

  const existing = readWorkspaceItems(CURRENT_LIBRARY_WORKSPACE_ID);
  const migratedLegacyEntries = readOldCatalogItems();
  const now = new Date().toISOString();
  const builtIns = (legacyFurnitureData as LegacyFurnitureType[]).map(type => {
    return {
      id: `library-legacy-furniture-${type.ftype}`,
      ftype: type.ftype,
      name: type.name,
      shape: legacyShape(type.ftype),
      color: DEFAULT_FURNITURE_COLOR,
      capacity: type.seats,
      active: true,
      createdAt: now,
      updatedAt: now
    } satisfies FurnitureCatalogItem;
  });

  const merged: FurnitureCatalogItem[] = [...existing];
  for (const candidate of [...builtIns, ...migratedLegacyEntries]) {
    if (merged.some(item => item.id === candidate.id || item.ftype === candidate.ftype)) continue;
    merged.push(candidate);
  }
  writeItems(CURRENT_LIBRARY_WORKSPACE_ID, merged);
  localStorage.setItem(LIBRARY_MIGRATION_KEY, 'complete');
}

function migrateLibraryCatalogToStandardShapesOnce(): void {
  if (localStorage.getItem(LIBRARY_SHAPE_MIGRATION_KEY) === 'complete') return;

  let changed = false;
  const items = readWorkspaceItems(CURRENT_LIBRARY_WORKSPACE_ID).map(item => {
    if (!item.mapIcon && item.color) return item;
    changed = true;
    const standardItem = {
      ...item,
      color: item.color ?? DEFAULT_FURNITURE_COLOR
    };
    delete standardItem.mapIcon;
    return standardItem;
  });

  if (changed) writeItems(CURRENT_LIBRARY_WORKSPACE_ID, items);
  localStorage.setItem(LIBRARY_SHAPE_MIGRATION_KEY, 'complete');
}

function readOldCatalogItems(): FurnitureCatalogItem[] {
  const raw = localStorage.getItem(OLD_STORAGE_KEY);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('The earlier furniture catalog is not a valid list.');
  return parsed.filter(isCatalogItem);
}

function legacyShape(ftype: number): FurnitureShape {
  if ([3, 17].includes(ftype)) return 'L-shape';
  if ([4, 5, 14, 15].includes(ftype)) return 'circle';
  if (ftype === 6) return 'oval';
  if ([11, 12, 13, 19].includes(ftype)) return 'square';
  return 'rectangle';
}

function validateInput(input: FurnitureCatalogInput): Omit<FurnitureCatalogItem,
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

function nextTypeId(items: FurnitureCatalogItem[]): number {
  return Math.max(999, ...items.map(item => item.ftype)) + 1;
}

function isCatalogItem(value: unknown): value is FurnitureCatalogItem {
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

function storageKey(workspaceId: string): string {
  if (!workspaceId.trim()) throw new Error('A workspace ID is required for catalog storage.');
  return `${STORAGE_KEY_PREFIX}${encodeURIComponent(workspaceId)}`;
}

function writeItems(workspaceId: string, items: FurnitureCatalogItem[]): void {
  localStorage.setItem(storageKey(workspaceId), JSON.stringify(items));
}

function openImageDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('This browser does not support local photo storage.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IMAGE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IMAGE_STORE_NAME)) {
        request.result.createObjectStore(IMAGE_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local photo storage.'));
  });
}

export async function saveFurnitureCatalogImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
  const id = crypto.randomUUID();
  const database = await openImageDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(IMAGE_STORE_NAME, 'readwrite');
      transaction.objectStore(IMAGE_STORE_NAME).add({ id, blob: file });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save the catalog photo.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Catalog photo save was canceled.'));
    });
  } finally {
    database.close();
  }
  return id;
}

export async function loadFurnitureCatalogImage(imageKey: string): Promise<string | null> {
  const database = await openImageDatabase();
  try {
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const request = database.transaction(IMAGE_STORE_NAME, 'readonly')
        .objectStore(IMAGE_STORE_NAME)
        .get(imageKey);
      request.onsuccess = () => resolve(request.result?.blob ?? null);
      request.onerror = () => reject(request.error ?? new Error('Could not load the catalog photo.'));
    });
    return blob ? URL.createObjectURL(blob) : null;
  } finally {
    database.close();
  }
}
