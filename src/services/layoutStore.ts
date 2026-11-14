
import type {
  FurnitureItem,
  Region
} from './spaceUseService';
import { createId } from './createId.ts';

export type LayoutDocument = {
  schemaVersion: 2;
  id: string;
  floorName: string;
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

const STORAGE_KEY = 'spaceuse.layouts.v2';

function readStore(): LayoutStore {
  try {
    return JSON.parse(
      localStorage.getItem(STORAGE_KEY) || '{}'
    ) as LayoutStore;
  } catch {
    return {};
  }
}

function writeStore(store: LayoutStore): void {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(store)
  );
}

export function loadPublishedLayout(
  floorName: string
): LayoutDocument | undefined {
  return readStore()[floorName]?.published;
}

export function loadEditableLayout(
  floorName: string,
  regions: Region[],
  furniture: FurnitureItem[]
): LayoutDocument {
  const saved = readStore()[floorName];

  if (saved?.draft) {
    return structuredClone(saved.draft);
  }

  if (saved?.published) {
    return structuredClone(saved.published);
  }

  return {
    schemaVersion: 2,
    id: createId(),
    floorName,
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

  store[layout.floorName] = {
    ...store[layout.floorName],
    draft: updated
  };

  writeStore(store);
  return updated;
}

export function publishLayout(
  layout: LayoutDocument
): LayoutDocument {
  const store = readStore();

  const nextVersion =
    (store[layout.floorName]?.published?.version ?? 0) + 1;

  const published: LayoutDocument = {
    ...structuredClone(layout),
    id: createId(),
    version: nextVersion,
    status: 'published',
    updatedAt: new Date().toISOString()
  };

  store[layout.floorName] = {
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
