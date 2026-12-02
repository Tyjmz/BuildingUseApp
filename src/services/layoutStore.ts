
import type {
  FurnitureItem,
  Region
} from './spaceUseService';
import { createId } from './createId.ts';

export type LayoutDocument = {
  schemaVersion: 2;
  id: string;
  floorName: string;
  buildingId?: string;
  buildingName?: string;
  floorStableId?: string;
  version: number;
  status: 'draft' | 'published';
  updatedAt: string;
  regions: Region[];
  furniture: FurnitureItem[];
};

type FloorLayouts = {
  draft?: LayoutDocument;
  published?: LayoutDocument;
};

type LayoutStore = Record<string, FloorLayouts>;
export type LayoutIdentity = Pick<LayoutDocument, 'buildingId' | 'buildingName' | 'floorStableId'>;

export const LAYOUTS_STORAGE_KEY = 'spaceuse.layouts.v2';

function readStore(): LayoutStore {
  const raw = localStorage.getItem(LAYOUTS_STORAGE_KEY);
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error();
    }
    return value as LayoutStore;
  } catch {
    throw new Error('Saved layouts could not be read. No stored layout data was changed.');
  }
}

function writeStore(store: LayoutStore): void {
  localStorage.setItem(
    LAYOUTS_STORAGE_KEY,
    JSON.stringify(store)
  );
}

export function removeLayoutsForFloors(
  floors: Array<LayoutIdentity & { floorName: string }>
): void {
  const store = readStore();
  for (const floor of floors) {
    const key = scopedKey(floor);
    if (key) delete store[key];
    if (floor.floorStableId?.startsWith('library-floor-')) {
      delete store[floor.floorName];
    }
  }
  writeStore(store);
}

function scopedKey(identity?: LayoutIdentity): string | undefined {
  if (!identity?.buildingId || !identity.floorStableId) return undefined;
  return `${identity.buildingId}:${identity.floorStableId}`;
}

function legacyKey(floorName: string, identity?: LayoutIdentity): string {
  return identity?.floorStableId?.startsWith('library-floor-')
    ? floorName
    : '';
}

function withIdentity(layout: LayoutDocument, identity?: LayoutIdentity): LayoutDocument {
  return identity
    ? { ...structuredClone(layout), ...identity }
    : structuredClone(layout);
}

export function loadPublishedLayout(
  floorName: string,
  identity?: LayoutIdentity
): LayoutDocument | undefined {
  const store = readStore();
  const scoped = scopedKey(identity);
  const legacy = legacyKey(floorName, identity);
  const saved = (scoped ? store[scoped] : undefined)?.published
    ?? (legacy ? store[legacy]?.published : undefined)
    ?? (!scoped ? store[floorName]?.published : undefined);
  return saved ? withIdentity(saved, identity) : undefined;
}

export function loadEditableLayout(
  floorName: string,
  regions: Region[],
  furniture: FurnitureItem[],
  identity?: LayoutIdentity
): LayoutDocument {
  const store = readStore();
  const key = scopedKey(identity);
  const legacy = legacyKey(floorName, identity);
  const saved = (key ? store[key] : undefined)
    ?? (legacy ? store[legacy] : undefined)
    ?? (!key ? store[floorName] : undefined);

  if (saved?.draft) {
    return withIdentity(saved.draft, identity);
  }

  if (saved?.published) {
    return withIdentity(saved.published, identity);
  }

  return {
    schemaVersion: 2,
    id: createId(),
    floorName,
    ...identity,
    version: 0,
    status: 'draft',
    updatedAt: new Date().toISOString(),
    regions: structuredClone(regions),
    furniture: structuredClone(furniture)
  };
}

export function saveLayoutDraft(
  layout: LayoutDocument
): LayoutDocument {
  const store = readStore();

  const updated: LayoutDocument = {
    ...structuredClone(layout),
    status: 'draft',
    updatedAt: new Date().toISOString()
  };

  const key = scopedKey(layout) ?? layout.floorName;
  store[key] = {
    ...store[key],
    draft: updated
  };

  writeStore(store);
  return updated;
}

export function publishLayout(
  layout: LayoutDocument
): LayoutDocument {
  const store = readStore();

  const key = scopedKey(layout) ?? layout.floorName;
  const oldKey = legacyKey(layout.floorName, layout);
  const nextVersion =
    ((store[key] ?? store[oldKey] ?? store[layout.floorName])?.published?.version ?? 0) + 1;

  const published: LayoutDocument = {
    ...structuredClone(layout),
    id: createId(),
    version: nextVersion,
    status: 'published',
    updatedAt: new Date().toISOString()
  };

  store[key] = {
    published
  };

  writeStore(store);
  return published;
}

export function downloadLayout(
  layout: LayoutDocument
): void {
  const blob = new Blob(
    [JSON.stringify(layout, null, 2)],
    { type: 'application/json' }
  );

  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${layout.floorName}-layout.json`;
  link.click();

  URL.revokeObjectURL(url);
}
