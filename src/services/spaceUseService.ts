import { loadPublishedLayout } from './layoutStore.ts';
import floorPlanData from '../data/floorplans.json' with { type: 'json' };
import areaData from '../data/areas.json' with { type: 'json' };
import defaultLayout from '../data/default-layout.json' with { type: 'json' };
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
  imageBlobId?: string;
  isBuiltIn: boolean;
};
export type Region = { id: string; name: string; room: string; points: { x: number; y: number }[] };
export type SeatRecord = { occupied: boolean; observation?: SeatObservation; activity: string[] };
export type FurnitureItem = { id: string; x: number; y: number; typeId: number; seats: SeatRecord[]; roomOccupants?: number; whiteboard: string[] };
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
};

export function applyPublishedLayoutToSurvey(
  survey: Survey,
  layout: {
    id: string;
    version: number;
    regions: Region[];
    furniture: FurnitureItem[];
  }
): Survey {
  const existingFurniture = new Map(
    survey.furniture.map(item => [item.id, item])
  );
  const furniture = layout.furniture.map(item => {
    const existing = existingFurniture.get(item.id);
    if (!existing) return structuredClone(item);

    return {
      ...structuredClone(item),
      seats: item.seats.map((seat, index) =>
        structuredClone(existing.seats[index] ?? seat)
      ),
      roomOccupants: existing.roomOccupants ?? item.roomOccupants,
      whiteboard: structuredClone(existing.whiteboard ?? item.whiteboard)
    };
  });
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

const SAVED_SURVEYS_KEY = 'spaceuse.surveys.v1';
export const SAVED_LAYOUTS_KEY = 'spaceuse.layouts.v1';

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

/** Returns the supported floors in the order provided by the original application data. */
export function getFloors(): Floor[] {
  return (floorPlanData as { id: number; name: string; image: string }[])
    .filter((floor) => /^Floor [123]$/.test(floor.name))
    .map(floor => ({
      ...floor,
      stableId: `library-floor-${floor.id}`,
      buildingId: 'cal-poly-humboldt-library',
      buildingName: 'Cal Poly Humboldt Library',
      image: `/assets/floorplans/libraryfloor${floor.id}.svg`,
      isBuiltIn: true
    }));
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
      seats: Array.from({ length: Number(item.num_seats ?? definition?.seats ?? 1) }, () => ({ occupied: false, observation: 'not-observed' as const, activity: [] })),
      whiteboard: [],
    };
  });
  return ensureUniqueFurnitureIds(items);
}

/** Reads saved surveys and safely falls back to an empty list if browser storage is unavailable. */
export function getSavedSurveys(): Survey[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SAVED_SURVEYS_KEY) ?? '[]');
    return Array.isArray(saved)
      ? saved.filter(isSurveyRecord).map(normalizeSurvey)
      : [];
  } catch { return []; }
}

function isSurveyRecord(value: unknown): value is Survey {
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

function normalizeSurvey(survey: Survey): Survey {
  const furnitureIds = new Set(survey.furniture.map(item => item.id));
  const extraOccupantsByFurniture = Object.fromEntries(
    Object.entries(survey.extraOccupantsByFurniture ?? {}).filter(
      ([itemId, count]) =>
        furnitureIds.has(itemId) && Number.isInteger(count) && count > 0
    )
  );

  return {
    ...survey,
    extraOccupantsByFurniture:
      Object.keys(extraOccupantsByFurniture).length > 0
        ? extraOccupantsByFurniture
        : undefined,
    furniture: survey.furniture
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
      }))
  };
}

/** Stores one completed floor survey, replacing an existing copy with the same ID. */
export function saveSurvey(survey: Survey): Survey[] {
  const normalized = normalizeSurvey(survey);
  const surveys = getSavedSurveys().filter((saved) => saved.id !== normalized.id);
  surveys.unshift(normalized);
  localStorage.setItem(SAVED_SURVEYS_KEY, JSON.stringify(surveys));
  return surveys;
}

/** Imports surveys exported by this application and ignores records with an incompatible shape. */
export function importSurveys(jsonText: string): Survey[] {
  const decoded: unknown = JSON.parse(jsonText);
  const candidates = Array.isArray(decoded) ? decoded : [decoded];
  const incoming = candidates.filter(isSurveyRecord).map(normalizeSurvey);
  const merged = [...incoming, ...getSavedSurveys().filter((saved) => !incoming.some((item) => item.id === saved.id))];
  localStorage.setItem(SAVED_SURVEYS_KEY, JSON.stringify(merged));
  return merged;
}

/** Reads optional custom floor layouts without coupling the app to a particular storage provider. */
export function getSavedLayouts(): Record<string, FurnitureItem[]> {
  try {
    const layouts = JSON.parse(localStorage.getItem(SAVED_LAYOUTS_KEY) ?? '{}') as Record<string, FurnitureItem[]>;
    return Object.fromEntries(Object.entries(layouts).map(([floorName, items]) => [floorName, ensureUniqueFurnitureIds(items)]));
  } catch { return {}; }
}

/** Persists a floor layout independently so changing its storage does not affect survey screens. */
export function saveLayout(floorName: string, furniture: FurnitureItem[]): void {
  const layouts = getSavedLayouts();
  layouts[floorName] = furniture;
  localStorage.setItem(SAVED_LAYOUTS_KEY, JSON.stringify(layouts));
}

export function getSavedFloorFurniture(floor: Floor): FurnitureItem[] | undefined {
  const saved = getSavedLayouts();
  const scoped = saved[`${floor.buildingId}:${floor.stableId}`];
  if (scoped) return scoped;
  return floor.isBuiltIn ? saved[floor.name] : undefined;
}

export function removeSavedFurnitureLayoutsForFloors(floors: Floor[]): void {
  const raw = localStorage.getItem(SAVED_LAYOUTS_KEY);
  if (!raw) return;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Saved furniture layouts could not be read; nothing was deleted.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Saved furniture layouts have an unsupported format; nothing was deleted.');
  }
  const layouts = value as Record<string, unknown>;
  for (const floor of floors) {
    delete layouts[`${floor.buildingId}:${floor.stableId}`];
    if (floor.isBuiltIn) delete layouts[floor.name];
  }
  localStorage.setItem(SAVED_LAYOUTS_KEY, JSON.stringify(layouts));
}

/** Creates the default survey data structure for a newly started floor observation. */
export function createSurvey(surveyor: string, floor: Floor, furniture: FurnitureItem[]): Survey {
  const now = new Date();
  return {
    id: `${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    title: `${floor.name} · ${now.toLocaleDateString()}`,
    surveyor, createdAt: now.toISOString(), floorId: floor.id, floorName: floor.name,
    buildingId: floor.buildingId,
    buildingName: floor.buildingName,
    floorStableId: floor.stableId,
    furniture: structuredClone(furniture).map((item) => ({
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
      furniture: structuredClone(published.furniture)
    };
  }

  return {
    layoutId: undefined,
    layoutVersion: undefined,
    regions: floor.isBuiltIn ? getRegions(floor.name) : [],
    furniture: structuredClone(
      getSavedFloorFurniture(floor) ??
      (floor.isBuiltIn ? getInitialFurniture(floor.name) : [])
    )
  };
}
