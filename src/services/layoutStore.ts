import type {
  FurnitureItem,
  Outlet,
  Region
} from './spaceUseService';
import { createId } from './createId.ts';
import { getSnapshot, notify, requireBackend } from '../data/store.ts';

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
  outlets?: Outlet[];
};

export type LayoutIdentity = Pick<LayoutDocument, 'buildingId' | 'buildingName' | 'floorStableId'>;

function withIdentity(layout: LayoutDocument, identity?: LayoutIdentity): LayoutDocument {
  return identity
    ? { ...structuredClone(layout), ...identity }
    : structuredClone(layout);
}

export function loadPublishedLayout(
  _floorName: string,
  identity?: LayoutIdentity
): LayoutDocument | undefined {
  if (!identity?.floorStableId) return undefined;
  const saved = getSnapshot().layouts[identity.floorStableId]?.published;
  return saved ? withIdentity(saved, identity) : undefined;
}

export function loadEditableLayout(
  floorName: string,
  regions: Region[],
  furniture: FurnitureItem[],
  identity?: LayoutIdentity
): LayoutDocument {
  const saved = identity?.floorStableId
    ? getSnapshot().layouts[identity.floorStableId]
    : undefined;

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

function requireFloorId(layout: LayoutDocument): string {
  if (!layout.floorStableId) throw new Error('This layout is not attached to a floor.');
  return layout.floorStableId;
}

export async function saveLayoutDraft(
  layout: LayoutDocument
): Promise<LayoutDocument> {
  const floorId = requireFloorId(layout);
  const updated: LayoutDocument = {
    ...structuredClone(layout),
    status: 'draft',
    updatedAt: new Date().toISOString()
  };

  await requireBackend().saveLayoutDraft(floorId, updated);
  const layouts = getSnapshot().layouts;
  layouts[floorId] = { ...layouts[floorId], draft: updated };
  notify();
  return updated;
}

export async function publishLayout(
  layout: LayoutDocument
): Promise<LayoutDocument> {
  const floorId = requireFloorId(layout);
  const published = await requireBackend().publishLayout(floorId, {
    ...structuredClone(layout),
    id: createId(),
    status: 'published',
    updatedAt: new Date().toISOString()
  });

  getSnapshot().layouts[floorId] = { published };
  notify();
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
