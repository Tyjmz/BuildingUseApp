import legacyFurnitureData from './furniture.json' with { type: 'json' };
import floorPlanData from './floorplans.json' with { type: 'json' };
import { assetUrl } from '../services/assetUrl.ts';
import { DEFAULT_FURNITURE_COLOR } from '../services/furnitureCatalog.ts';
import type { Building, ManagedFloor } from '../services/buildingStore.ts';
import type { FurnitureCatalogItem, FurnitureShape } from '../services/furnitureCatalog.ts';

// These mirror the rows seeded by supabase/migrations/0001_schema.sql.
export const LIBRARY_BUILDING_ID = 'cal-poly-humboldt-library';
export const LIBRARY_WORKSPACE_ID = 'cal-poly-humboldt-library';

export function libraryBuilding(): Building {
  return { id: LIBRARY_BUILDING_ID, name: 'Cal Poly Humboldt Library' };
}

export function libraryFloors(): ManagedFloor[] {
  return (floorPlanData as { id: number; name: string }[])
    .filter(floor => /^Floor [123]$/.test(floor.name))
    .map(floor => ({
      id: floor.id,
      stableId: `library-floor-${floor.id}`,
      buildingId: LIBRARY_BUILDING_ID,
      buildingName: 'Cal Poly Humboldt Library',
      name: floor.name,
      image: assetUrl(`assets/floorplans/libraryfloor${floor.id}.svg`),
      isBuiltIn: true
    }));
}

export function legacyShape(ftype: number): FurnitureShape {
  if ([3, 17].includes(ftype)) return 'L-shape';
  if ([4, 5, 14, 15].includes(ftype)) return 'circle';
  if (ftype === 6) return 'oval';
  if ([11, 12, 13, 19].includes(ftype)) return 'square';
  return 'rectangle';
}

export function libraryCatalogItems(now = new Date().toISOString()): FurnitureCatalogItem[] {
  return (legacyFurnitureData as { ftype: number; name: string; seats: number }[]).map(type => ({
    id: `library-legacy-furniture-${type.ftype}`,
    ftype: type.ftype,
    name: type.name,
    shape: legacyShape(type.ftype),
    color: DEFAULT_FURNITURE_COLOR,
    capacity: type.seats,
    active: true,
    createdAt: now,
    updatedAt: now
  }));
}
