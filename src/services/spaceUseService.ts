import { loadPublishedLayout } from './layoutStore.ts';
import areaData from '../data/areas.json' with { type: 'json' };
import defaultLayout from '../data/default-layout.json' with { type: 'json' };
import { getSnapshot, notify, requireBackend } from '../data/store.ts';
import { getSeatObservation, setSeatObservation } from './seatObservation.ts';
import type { SeatObservation } from './seatObservation.ts';
import {
  CURRENT_LIBRARY_WORKSPACE_ID,
  getLatestFurnitureCatalogDefinition,
  listFurnitureCatalogItems
} from './furnitureCatalog.ts';
import type {
  CatalogDimensions,
  FurnitureMapIcon,
  FurnitureShape
} from './furnitureCatalog.ts';

/** The application uses these small, stable interfaces so screens do not depend on file formats. */
export type Floor = {
  id: number | string;
  stableId: string;
  buildingId: string;
  buildingName: string;
  name: string;
  image: string;
  imagePath?: string;
  isBuiltIn: boolean;
};
export type Region = { id: string; name: string; room: string; points: { x: number; y: number }[] };
export type SeatRecord = { occupied: boolean; observation?: SeatObservation; activity: string[] };
export type FurnitureItem = { id: string; x: number; y: number; typeId: number; rotation?: number; hasOutletAccess?: boolean; seats: SeatRecord[]; roomOccupants?: number; whiteboard: string[] };
export type Outlet = { id: string; x: number; y: number; status: 'usable' | 'not-working' | 'unknown' };

export function rotateFurnitureItem(item: FurnitureItem, degrees: -90 | 90): FurnitureItem {
  return { ...item, rotation: (((item.rotation ?? 0) + degrees) % 360 + 360) % 360 };
}
export type Survey = {
  id: string;
  title: string;
  surveyor: string;
  createdAt: string;
  floorId: number | string;
  floorName: string;
  buildingId?: string;
  buildingName?: string;
  floorStableId?: string;
  furniture: FurnitureItem[];
  extraOccupantsByFurniture?: Record<string, number>;

  // Stage 2: Historical layout snapshot
  layoutId?: string;
  layoutVersion?: number;
  regions?: Region[];
  outlets?: Outlet[];
};

export function applyPublishedLayoutToSurvey(
  survey: Survey,
  layout: {
    id: string;
    version: number;
    regions: Region[];
    furniture: FurnitureItem[];
    outlets?: Outlet[];
  }
): Survey {
  const existingFurniture = new Map(
    survey.furniture.map(item => [item.id, item])
  );
  const furniture = synchronizeFurnitureSeatCounts(layout.furniture.map(item => {
    const existing = existingFurniture.get(item.id);
    if (!existing) return structuredClone(item);

    const mergedSeats = item.seats.map((seat, index) =>
      structuredClone(existing.seats[index] ?? seat)
    );
    if (existing.seats.length > item.seats.length) {
      mergedSeats.push(...existing.seats.slice(item.seats.length).map(seat => structuredClone(seat)));
    }

    return {
      ...structuredClone(item),
      seats: mergedSeats,
      ...(existing.hasOutletAccess !== undefined || item.hasOutletAccess !== undefined
        ? { hasOutletAccess: existing.hasOutletAccess ?? item.hasOutletAccess }
        : {}),
      roomOccupants: existing.roomOccupants ?? item.roomOccupants,
      whiteboard: structuredClone(existing.whiteboard ?? item.whiteboard)
    };
  }), true);
  const furnitureIds = new Set(furniture.map(item => item.id));
  const extraOccupantsByFurniture = Object.fromEntries(
    Object.entries(survey.extraOccupantsByFurniture ?? {})
      .filter(([id]) => furnitureIds.has(id))
  );

  return {
    ...survey,
    layoutId: layout.id,
    layoutVersion: layout.version,
    regions: structuredClone(layout.regions),
    outlets: structuredClone(layout.outlets),
    furniture,
    extraOccupantsByFurniture
  };
}

export type FurnitureType = {
  ftype: number;
  name: string;
  seats: number;
  image: string;
  shape?: FurnitureShape;
  color?: string;
  dimensionsCm?: CatalogDimensions;
  mapIcon?: FurnitureMapIcon;
  isActive?: boolean;
  catalogTypeId?: number;
};

function ensureUniqueFurnitureIds(items: FurnitureItem[]): FurnitureItem[] {
  const usedIds = new Set<string>();
  return items.map((item, index) => {
    let id = item.id;
    let suffix = index + 1;
    while (usedIds.has(id)) {
      id = `${item.id}-${suffix++}`;
    }
    usedIds.add(id);
    return id === item.id ? item : { ...item, id };
  });
}

/** Converts the original keyed area JSON into arrays that are simple to render as map polygons. */
export function getRegions(floorName: string): Region[] {
  const allAreas = (areaData as { Areas: Record<string, Record<string, any>> }).Areas;
  return Object.entries(allAreas[floorName] ?? {}).map(([id, area]) => ({
    id, name: area.name, room: area.facilities_id,
    // In the legacy file v_x is the vertical map coordinate (Leaflet latitude) and v_y is horizontal.
    points: Object.values(area.points).map((point: any) => ({ x: point.v_y, y: point.v_x })),
  }));
}

/** Reads the active and archived definitions from one workspace-scoped catalog. */
export function getFurnitureTypes(
  workspaceId = CURRENT_LIBRARY_WORKSPACE_ID
): FurnitureType[] {
  const items = listFurnitureCatalogItems(workspaceId);
  return items.map(item => {
    const definition = getLatestFurnitureCatalogDefinition(item, items);
    return {
      ftype: item.ftype,
      name: definition.name,
      seats: definition.capacity,
      image: '',
      shape: definition.shape,
      color: definition.color,
      dimensionsCm: definition.dimensionsCm,
      mapIcon: definition.mapIcon,
      isActive: item.active,
      catalogTypeId: definition.ftype
    };
  });
}

export function synchronizeFurnitureSeatCounts(
  furniture: FurnitureItem[],
  preserveOverflow = false
): FurnitureItem[] {
  const types = getFurnitureTypes();
  const typesById = new Map(types.map(type => [type.ftype, type]));
  const capacityById = new Map(
    types.flatMap(type => [
      [type.ftype, type.seats],
      [type.catalogTypeId ?? type.ftype, type.seats]
    ] as [number, number][])
  );

  return furniture.map(item => {
    const type = typesById.get(item.typeId);
    const capacity = type?.seats ?? capacityById.get(item.typeId) ?? item.seats.length;
    const overflow = preserveOverflow && item.seats.length > capacity
      ? item.seats.slice(capacity).map(seat => structuredClone(seat))
      : [];
    const seats = Array.from({ length: capacity }, (_, index) => {
      const existing = item.seats[index];
      return existing
        ? structuredClone(existing)
        : { occupied: false, observation: 'not-observed' as const, activity: [] };
    });
    seats.push(...overflow);

    return { ...structuredClone(item), seats };
  });
}

/** Builds a usable starting furniture layout by converting the supplied example layout. */
export function getInitialFurniture(floorName: string): FurnitureItem[] {
  const layout = defaultLayout as Record<string, any>;
  const definitionsByTypeId = new Map(
    getFurnitureTypes().map(type => [type.ftype, type])
  );
  const items = Object.values(layout[floorName] ?? {}).map((item: any) => {
    // Some legacy layout records omit furniture type; use a standard table as a safe visual fallback.
    const requestedTypeId = Number(item.ftype) || 1;
    const definition = definitionsByTypeId.get(requestedTypeId);
    const typeId = definition ? requestedTypeId : 1;
    return {
      id: `f-${item.fid}`, x: Number(item.x), y: Number(item.y), typeId,
      seats: Array.from({ length: definition?.seats ?? 1 }, () => ({ occupied: false, observation: 'not-observed' as const, activity: [] })),
      whiteboard: [],
    };
  });
  return ensureUniqueFurnitureIds(items);
}

/** Returns the shared surveys loaded from the backend, newest first. */
export function getSavedSurveys(): Survey[] {
  return getSnapshot().surveys.filter(isSurveyRecord).map(normalizeSurvey);
}

export function isSurveyRecord(value: unknown): value is Survey {
  if (!value || typeof value !== 'object') return false;
  const survey = value as Partial<Survey>;
  return typeof survey.id === 'string' &&
    typeof survey.title === 'string' &&
    typeof survey.surveyor === 'string' &&
    typeof survey.createdAt === 'string' &&
    (typeof survey.floorId === 'number' || typeof survey.floorId === 'string') &&
    typeof survey.floorName === 'string' &&
    Array.isArray(survey.furniture);
}

export function normalizeSurvey(survey: Survey): Survey {
  const furnitureIds = new Set(survey.furniture.map(item => item.id));
  const extraOccupantsByFurniture = Object.fromEntries(
    Object.entries(survey.extraOccupantsByFurniture ?? {}).filter(
      ([itemId, count]) =>
        furnitureIds.has(itemId) && Number.isInteger(count) && count > 0
    )
  );

  const normalizedFurniture = survey.furniture
    .filter((item) => item && typeof item.id === 'string' && Array.isArray(item.seats))
    .map((item) => ({
      ...item,
      whiteboard: Array.isArray(item.whiteboard) ? item.whiteboard : [],
      seats: item.seats
        .filter((seat) => seat && typeof seat.occupied === 'boolean')
        .map((seat) => {
          const normalized = {
            ...seat,
            activity: Array.isArray(seat.activity) ? seat.activity : []
          };
          return setSeatObservation(normalized, getSeatObservation(seat));
        })
    }));

  return {
    ...survey,
    extraOccupantsByFurniture:
      Object.keys(extraOccupantsByFurniture).length > 0
        ? extraOccupantsByFurniture
        : undefined,
    furniture: synchronizeFurnitureSeatCounts(normalizedFurniture, true)
  };
}

/** Stores one completed floor survey, replacing an existing copy with the same ID. */
export async function saveSurvey(survey: Survey): Promise<Survey[]> {
  const normalized = normalizeSurvey(survey);
  await requireBackend().upsertSurvey(normalized);
  const snapshot = getSnapshot();
  snapshot.surveys = [normalized, ...snapshot.surveys.filter(saved => saved.id !== normalized.id)];
  notify();
  return getSavedSurveys();
}

/** Imports surveys exported by this application and ignores records with an incompatible shape. */
export async function importSurveys(jsonText: string): Promise<Survey[]> {
  const decoded: unknown = JSON.parse(jsonText);
  const candidates = Array.isArray(decoded) ? decoded : [decoded];
  const incoming = candidates.filter(isSurveyRecord).map(normalizeSurvey);
  for (const survey of incoming) await saveSurvey(survey);
  return getSavedSurveys();
}

/** Creates the default survey data structure for a newly started floor observation. */
export function createSurvey(surveyor: string, floor: Floor, furniture: FurnitureItem[]): Survey {
  const now = new Date();
  const catalogFurniture = synchronizeFurnitureSeatCounts(structuredClone(furniture));
  return {
    id: `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    title: `${floor.name} · ${now.toLocaleDateString()}`,
    surveyor, createdAt: now.toISOString(), floorId: floor.id, floorName: floor.name,
    buildingId: floor.buildingId,
    buildingName: floor.buildingName,
    floorStableId: floor.stableId,
    furniture: catalogFurniture.map((item) => ({
      ...item,
        seats: item.seats.map((seat) =>
          setSeatObservation({ ...seat, activity: [] }, 'not-observed')
        )
    })),
  };
}

/** Calculates summary counts consistently for dashboard cards, saved surveys, and analysis. */
export function summarizeSurvey(survey: Survey) {
  const seats = survey.furniture.flatMap((item) => item.seats);
  const observed = seats.filter((seat) => getSeatObservation(seat) !== 'not-observed').length;
  const occupied = seats.filter((seat) => getSeatObservation(seat) === 'occupied').length;
  const roomOccupants = survey.furniture.reduce((sum, item) => sum + Number(item.roomOccupants ?? 0), 0);
  const extraOccupants = survey.furniture.reduce(
    (sum, item) => sum + Number(survey.extraOccupantsByFurniture?.[item.id] ?? 0),
    0
  );
  const occupants = occupied + roomOccupants + extraOccupants;
  return {
    furnitureCount: survey.furniture.length,
    seats: seats.length,
    observed,
    occupied: occupants,
    occupancy: observed && seats.length
      ? Math.round((occupants / seats.length) * 100)
      : null
  };
}

/** Triggers a browser download while keeping export mechanics outside screen components. */
export function downloadSurvey(survey: Survey, format: 'json' | 'csv' = 'json'): void {
  const normalizedSurvey = normalizeSurvey(survey);
  const furnitureNamesByTypeId = new Map(
    getFurnitureTypes().map(type => [type.ftype, type.name])
  );
  const rows = survey.furniture.flatMap((item) => item.seats.map((seat, index) => ({
    survey: survey.title, surveyor: survey.surveyor, floor: survey.floorName, furnitureId: item.id,
    building: survey.buildingName ?? '', buildingId: survey.buildingId ?? '',
    floorStableId: survey.floorStableId ?? '',
    furniture: furnitureNamesByTypeId.get(item.typeId) ?? 'Furniture',
    seat: index + 1,
    observation: getSeatObservation(seat),
    observed: getSeatObservation(seat) !== 'not-observed',
    occupied: getSeatObservation(seat) === 'occupied',
    activities: seat.activity.join('; '),
  })));
  const text = format === 'json' ? JSON.stringify(normalizedSurvey, null, 2) : [Object.keys(rows[0] ?? { survey: '', surveyor: '', building: '', buildingId: '', floor: '', floorStableId: '', furnitureId: '', furniture: '', seat: '', observation: '', observed: '', occupied: '', activities: '' }).join(','), ...rows.map((row) => Object.values(row).map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))].join('\n');
  const blob = new Blob([text], { type: format === 'json' ? 'application/json' : 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = `${survey.title.replace(/[^a-z0-9]+/gi, '-')}.${format}`;
  link.click(); URL.revokeObjectURL(link.href);
}


export function getActiveFloorLayout(floor: Floor) {
  const identity = {
    buildingId: floor.buildingId,
    buildingName: floor.buildingName,
    floorStableId: floor.stableId
  };
  const published = loadPublishedLayout(floor.name, identity);

  if (published) {
    return {
      layoutId: published.id,
      layoutVersion: published.version,
      regions: structuredClone(published.regions),
      furniture: structuredClone(published.furniture),
      outlets: structuredClone(published.outlets)
    };
  }

  return {
    layoutId: undefined,
    layoutVersion: undefined,
    regions: floor.isBuiltIn ? getRegions(floor.name) : [],
    outlets: undefined,
    furniture: structuredClone(
      floor.isBuiltIn ? getInitialFurniture(floor.name) : []
    )
  };
}
