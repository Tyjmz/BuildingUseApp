import { createId } from './createId.ts';
import type { Floor } from './spaceUseService.ts';
import { getSnapshot, notify, requireBackend } from '../data/store.ts';
import { floorPlanExtension, floorPlanStoragePath } from '../data/rowMapping.ts';

export type Building = { id: string; name: string };
export type ManagedFloor = Floor;

export const DEFAULT_BUILDING_ID = 'cal-poly-humboldt-library';
export const MAX_FLOOR_PLAN_BYTES = 10 * 1024 * 1024;
export const FLOOR_PLAN_SIZE_LABEL = '10 MB';

export function getBuildings(): Building[] {
  return structuredClone(getSnapshot().buildings);
}

export function getBuildingFloors(buildingId: string): ManagedFloor[] {
  const snapshot = getSnapshot();
  if (!snapshot.buildings.some(item => item.id === buildingId)) return [];
  return structuredClone(
    snapshot.floors.filter(floor => floor.buildingId === buildingId)
  );
}

export async function createBuilding(name: string): Promise<Building> {
  const normalizedName = name.trim();
  if (!normalizedName) throw new Error('Enter a building name.');
  const building = { id: createId(), name: normalizedName };
  await requireBackend().insertBuilding(building);
  getSnapshot().buildings.push(building);
  notify();
  return structuredClone(building);
}

function forgetFloors(floorIds: Set<string>): void {
  const snapshot = getSnapshot();
  snapshot.floors = snapshot.floors.filter(floor => !floorIds.has(floor.stableId));
  for (const id of floorIds) delete snapshot.layouts[id];
}

export async function deleteBuildingFloor(
  buildingId: string,
  floorStableId: string
): Promise<void> {
  const snapshot = getSnapshot();
  const floor = snapshot.floors.find(item =>
    item.buildingId === buildingId && item.stableId === floorStableId
  );
  if (!snapshot.buildings.some(item => item.id === buildingId) || !floor) {
    throw new Error('The selected floor no longer exists.');
  }
  await requireBackend().deleteFloor(floorStableId);
  forgetFloors(new Set([floorStableId]));
  notify();
}

export async function deleteBuilding(buildingId: string): Promise<void> {
  const snapshot = getSnapshot();
  if (!snapshot.buildings.some(item => item.id === buildingId)) {
    throw new Error('The selected building no longer exists.');
  }
  await requireBackend().deleteBuilding(buildingId);
  forgetFloors(new Set(
    snapshot.floors.filter(floor => floor.buildingId === buildingId).map(floor => floor.stableId)
  ));
  snapshot.buildings = snapshot.buildings.filter(item => item.id !== buildingId);
  notify();
}

function extensionOf(filename: string): string {
  return filename.split('.').pop()?.toLowerCase() ?? '';
}

/** Rejects files the floor-plans bucket would not accept, before any upload is attempted. */
export async function validateFloorPlan(file: File): Promise<void> {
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
  const snapshot = getSnapshot();
  const building = snapshot.buildings.find(item => item.id === buildingId);
  if (!building) throw new Error('Select an active building before adding a floor.');
  if (snapshot.floors.some(floor =>
    floor.buildingId === buildingId &&
    floor.name.trim().toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
  )) {
    throw new Error('This building already has a floor with that name.');
  }
  await validateFloorPlan(file);

  const id = createId();
  const floor: ManagedFloor = {
    id,
    stableId: id,
    buildingId,
    buildingName: building.name,
    name: normalizedName,
    image: '',
    imagePath: floorPlanStoragePath(buildingId, id, floorPlanExtension(file.type, file.name)),
    isBuiltIn: false
  };
  await requireBackend().insertFloor(floor, file);
  snapshot.floors.push(floor);
  notify();
  return structuredClone(floor);
}

/** Returns a URL for the floor plan; uploaded plans are downloaded from private storage as blob URLs. */
export async function resolveFloorPlan(floor: ManagedFloor): Promise<string> {
  if (floor.imagePath) {
    const blob = await requireBackend().downloadFloorPlan(floor.imagePath);
    if (!blob) throw new Error(`The uploaded floor plan for ${floor.name} could not be loaded.`);
    return URL.createObjectURL(blob);
  }
  if (!floor.image) throw new Error(`No floor plan is configured for ${floor.name}.`);
  return floor.image;
}
