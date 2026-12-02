import { createId } from './createId.ts';
import { getFloors, removeSavedFurnitureLayoutsForFloors, SAVED_LAYOUTS_KEY } from './spaceUseService.ts';
import type { Floor } from './spaceUseService.ts';
import { LAYOUTS_STORAGE_KEY, removeLayoutsForFloors } from './layoutStore.ts';

export type Building = { id: string; name: string };
export type ManagedFloor = Floor;

export const DEFAULT_BUILDING_ID = 'cal-poly-humboldt-library';
export const MAX_FLOOR_PLAN_BYTES = 10 * 1024 * 1024;
export const FLOOR_PLAN_SIZE_LABEL = '10 MB';

const STORAGE_KEY = 'spaceuse.buildings.v1';
const DATABASE_NAME = 'spaceuse.floorplans';
const STORE_NAME = 'images';

type WorkspaceStore = {
  schemaVersion: 1;
  buildings: Building[];
  floors: ManagedFloor[];
  deletedBuildingIds: string[];
  deletedFloorIds: string[];
};

function builtInBuilding(): Building {
  return { id: DEFAULT_BUILDING_ID, name: 'Cal Poly Humboldt Library' };
}

function builtInFloors(): ManagedFloor[] {
  return getFloors();
}

function readWorkspace(): WorkspaceStore {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) {
    const initial: WorkspaceStore = {
      schemaVersion: 1,
      buildings: [builtInBuilding()],
      floors: builtInFloors(),
      deletedBuildingIds: [],
      deletedFloorIds: []
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
    return initial;
  }

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Building data could not be read. No stored data was changed.');
  }
  if (
    !value ||
    typeof value !== 'object' ||
    (value as Partial<WorkspaceStore>).schemaVersion !== 1 ||
    !Array.isArray((value as Partial<WorkspaceStore>).buildings) ||
    !Array.isArray((value as Partial<WorkspaceStore>).floors)
  ) {
    throw new Error('Building data has an unsupported format. No stored data was changed.');
  }

  const store = value as WorkspaceStore;
  let changed = false;
  if (!Array.isArray(store.deletedBuildingIds)) {
    store.deletedBuildingIds = [];
    changed = true;
  }
  if (!Array.isArray(store.deletedFloorIds)) {
    store.deletedFloorIds = [];
    changed = true;
  }
  if (
    !store.buildings.some(building => building.id === DEFAULT_BUILDING_ID) &&
    !store.deletedBuildingIds.includes(DEFAULT_BUILDING_ID)
  ) {
    store.buildings.push(builtInBuilding());
    changed = true;
  }
  const knownFloorIds = new Set(store.floors.map(floor => floor.stableId));
  for (const floor of builtInFloors()) {
    if (
      !knownFloorIds.has(floor.stableId) &&
      !store.deletedFloorIds.includes(floor.stableId)
    ) {
      store.floors.push(floor);
      changed = true;
    }
  }
  if (changed) localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  return store;
}

export function getBuildings(): Building[] {
  return structuredClone(readWorkspace().buildings);
}

export function getBuildingFloors(buildingId: string): ManagedFloor[] {
  const store = readWorkspace();
  const building = store.buildings.find(item => item.id === buildingId);
  if (!building) return [];
  return structuredClone(
    store.floors.filter(floor => floor.buildingId === buildingId)
  );
}

export function createBuilding(name: string): Building {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error('Enter a building name.');
  const store = readWorkspace();
  const building = { id: createId(), name: normalizedName };
  store.buildings.push(building);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  return building;
}

function openFloorPlanDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('This browser does not support IndexedDB file storage.'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open floor plan storage.'));
    request.onblocked = () => reject(new Error('Floor plan storage is busy in another tab. Close it and retry.'));
  });
}

async function storeFloorPlan(id: string, file: File): Promise<void> {
  const database = await openFloorPlanDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put({ id, blob: file });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save the floor plan file.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Floor plan file storage was cancelled.'));
    });
  } finally {
    database.close();
  }
}

async function deleteFloorPlan(id: string): Promise<void> {
  const database = await openFloorPlanDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not clean up an unused floor plan file.'));
    });
  } finally {
    database.close();
  }
}

async function loadFloorPlan(id: string): Promise<Blob | undefined> {
  const database = await openFloorPlanDatabase();
  try {
    return await new Promise<Blob | undefined>((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly')
        .objectStore(STORE_NAME)
        .get(id);
      request.onsuccess = () => resolve(request.result?.blob as Blob | undefined);
      request.onerror = () => reject(request.error ?? new Error('Could not load the floor plan file.'));
    });
  } finally {
    database.close();
  }
}

async function removeFloorPlanBlobs(floors: ManagedFloor[]): Promise<void> {
  const ids = floors.flatMap(floor => floor.imageBlobId ? [floor.imageBlobId] : []);
  if (!ids.length) return;
  const database = await openFloorPlanDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const objectStore = transaction.objectStore(STORE_NAME);
      for (const id of ids) objectStore.delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not delete uploaded floor plan files.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Floor plan deletion was cancelled.'));
    });
  } finally {
    database.close();
  }
}

async function persistDeletedRecords(
  store: WorkspaceStore,
  floors: ManagedFloor[]
): Promise<void> {
  const storageKeys = [STORAGE_KEY, LAYOUTS_STORAGE_KEY, SAVED_LAYOUTS_KEY];
  const previousValues = storageKeys.map(key => [key, localStorage.getItem(key)] as const);
  try {
    removeLayoutsForFloors(floors.map(floor => ({
      buildingId: floor.buildingId,
      buildingName: floor.buildingName,
      floorStableId: floor.stableId,
      floorName: floor.name
    })));
    removeSavedFurnitureLayoutsForFloors(floors);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    await removeFloorPlanBlobs(floors);
  } catch (error) {
    const rollbackErrors: string[] = [];
    for (const [key, value] of previousValues) {
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      } catch {
        rollbackErrors.push(key);
      }
    }
    if (rollbackErrors.length) {
      throw new Error(
        `Deletion failed and could not restore local data for: ${rollbackErrors.join(', ')}.`
      );
    }
    throw error;
  }
}

export async function deleteBuildingFloor(
  buildingId: string,
  floorStableId: string
): Promise<void> {
  const store = readWorkspace();
  const floor = store.floors.find(item =>
    item.buildingId === buildingId && item.stableId === floorStableId
  );
  if (!store.buildings.some(item => item.id === buildingId) || !floor) {
    throw new Error('The selected floor no longer exists.');
  }
  store.floors = store.floors.filter(item => item.stableId !== floorStableId);
  if (!store.deletedFloorIds.includes(floorStableId)) {
    store.deletedFloorIds.push(floorStableId);
  }
  await persistDeletedRecords(store, [floor]);
}

export async function deleteBuilding(buildingId: string): Promise<void> {
  const store = readWorkspace();
  const building = store.buildings.find(item => item.id === buildingId);
  if (!building) throw new Error('The selected building no longer exists.');
  const floors = store.floors.filter(item => item.buildingId === buildingId);
  store.buildings = store.buildings.filter(item => item.id !== buildingId);
  store.floors = store.floors.filter(item => item.buildingId !== buildingId);
  if (!store.deletedBuildingIds.includes(buildingId)) {
    store.deletedBuildingIds.push(buildingId);
  }
  for (const floor of floors) {
    if (!store.deletedFloorIds.includes(floor.stableId)) {
      store.deletedFloorIds.push(floor.stableId);
    }
  }
  await persistDeletedRecords(store, floors);
}

function extensionOf(filename: string): string {
  return filename.split('.').pop()?.toLowerCase() ?? '';
}

async function validateFloorPlan(file: File): Promise<void> {
  if (!file.size) throw new Error('The selected file is empty.');
  if (file.size > MAX_FLOOR_PLAN_BYTES) {
    throw new Error(`Floor plans must be ${FLOOR_PLAN_SIZE_LABEL} or smaller.`);
  }

  const extension = extensionOf(file.name);
  const expectedType = extension === 'svg'
    ? 'image/svg+xml'
    : extension === 'png'
      ? 'image/png'
      : extension === 'jpg' || extension === 'jpeg'
        ? 'image/jpeg'
        : null;
  if (!expectedType) {
    throw new Error('Unsupported file type. Choose an SVG, PNG, or JPEG image; PDF is not supported.');
  }
  if (file.type && file.type !== expectedType) {
    throw new Error('The file extension and image type do not match. Choose a valid SVG, PNG, or JPEG file.');
  }

  if (extension === 'svg') {
    const text = await file.text();
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
      throw new Error('This SVG contains unsupported document declarations.');
    }
    const document = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (
      document.querySelector('parsererror') ||
      document.documentElement.localName !== 'svg' ||
      document.querySelector('script, foreignObject')
    ) {
      throw new Error('The selected SVG is invalid or contains unsupported content.');
    }
    return;
  }

  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file);
      const valid = bitmap.width > 0 && bitmap.height > 0;
      bitmap.close();
      if (!valid) throw new Error();
    } else {
      const url = URL.createObjectURL(file);
      try {
        await new Promise<void>((resolve, reject) => {
          const image = new Image();
          image.onload = () => image.naturalWidth && image.naturalHeight
            ? resolve()
            : reject(new Error());
          image.onerror = () => reject(new Error());
          image.src = url;
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  } catch {
    throw new Error('The selected image is invalid or cannot be decoded.');
  }
}

export async function addBuildingFloor(
  buildingId: string,
  name: string,
  file: File
): Promise<ManagedFloor> {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error('Enter a floor name.');
  const workspace = readWorkspace();
  const building = workspace.buildings.find(item => item.id === buildingId);
  if (!building) throw new Error('Select an active building before adding a floor.');
  if (workspace.floors.some(floor =>
    floor.buildingId === buildingId &&
    floor.name.trim().toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
  )) {
    throw new Error('This building already has a floor with that name.');
  }
  await validateFloorPlan(file);

  const id = createId();
  await storeFloorPlan(id, file);
  const floor: ManagedFloor = {
    id,
    stableId: id,
    buildingId,
    buildingName: building.name,
    name: normalizedName,
    image: '',
    imageBlobId: id,
    isBuiltIn: false
  };
  try {
    workspace.floors.push(floor);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
  } catch (error) {
    await deleteFloorPlan(id);
    throw error;
  }
  return floor;
}

export async function resolveFloorPlan(floor: ManagedFloor): Promise<string> {
  if (floor.imageBlobId) {
    const blob = await loadFloorPlan(floor.imageBlobId);
    if (!blob) throw new Error(`The uploaded floor plan for ${floor.name} is missing from this browser.`);
    return URL.createObjectURL(blob);
  }
  if (!floor.image) throw new Error(`No floor plan is configured for ${floor.name}.`);
  return floor.image;
}
