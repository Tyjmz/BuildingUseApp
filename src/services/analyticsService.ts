import type { Survey, Region, FurnitureType, FurnitureItem, Outlet } from './spaceUseService';
import { getSeatObservation } from './seatObservation.ts';

export type Usage = {
  id: string;
  name: string;
  floor: string;
  occupied: number;
  observed: number;
  unobserved: number;
  seats: number;
  rate: number | null;
  samples: number;
};

export type Analytics = {
  floors: Usage[];
  areas: Usage[];
  furniture: Usage[];
  seats: Usage[];
  activities: { name: string; count: number }[];
  total: Usage;
  surveyCount: number;
};

export type FurnitureHeatSpot = {
  id: string;
  name: string;
  x: number;
  y: number;
  capacity: number;
  seatCount: number;
  occupied: number;
  extraSeats: number;
  occupiedExcess: number;
  previousAverage: number | null;
  previousSamples: number;
};

export type FurnitureHeatmap = {
  referenceSurvey: Survey | null;
  comparisonSurveys: Survey[];
  furniture: FurnitureHeatSpot[];
};

export type OutletProximityBand = {
  id: 'near' | 'middle' | 'far';
  label: string;
  observedSeats: number;
  occupiedSeats: number;
  rate: number | null;
};

export type OutletProximity = {
  availability: 'no-surveys' | 'unavailable' | 'none' | 'no-usable-outlets' | 'malformed' | 'mixed' | 'available';
  totalSurveys: number;
  eligibleSurveys: number;
  missingSnapshotSurveys: number;
  knownEmptySurveys: number;
  noUsableOutletSurveys: number;
  malformedOutletSurveys: number;
  malformedOutlets: number;
  usableOutlets: number;
  notWorkingOutlets: number;
  unknownOutlets: number;
  totalOutlets: number;
  observedSeats: number;
  excludedObservedSeats: number;
  bands: OutletProximityBand[];
};

type UsageCounts = Pick<Usage, 'occupied' | 'observed' | 'unobserved'>;

type SurveyFilters = {
  floor: string | null;
  fromDate: string;
  toDate: string;
  fromTime: string;
  toTime: string;
};

export function getSurveyFloorScopeKey(
  survey: Pick<Survey, 'buildingId' | 'floorStableId' | 'floorId' | 'floorName'>
): string {
  return survey.buildingId && survey.floorStableId
    ? `${survey.buildingId}:${survey.floorStableId}`
    : survey.floorName;
}

export function getSurveyFloorLabel(
  survey: Pick<Survey, 'buildingName' | 'floorName' | 'floorId'>
): string {
  return survey.buildingName ? `${survey.buildingName} · ${survey.floorName}` : survey.floorName;
}

const calculateOccupancyRate = (occupants: number, seats: number) =>
  seats ? Math.round(100 * occupants / seats) : null;

function isOutletRecord(value: unknown): value is Outlet {
  if (!value || typeof value !== 'object') return false;
  const outlet = value as Partial<Outlet>;
  return typeof outlet.id === 'string' &&
    Number.isFinite(outlet.x) &&
    Number.isFinite(outlet.y) &&
    (outlet.status === 'usable' ||
      outlet.status === 'not-working' ||
      outlet.status === 'unknown');
}

function getMinutesAfterMidnight(time: string): number | undefined {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

function timeOfDayMinutes(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

function timeOfDayDistance(first: Date, second: Date): number {
  const difference = Math.abs(
    timeOfDayMinutes(first) - timeOfDayMinutes(second)
  );
  return Math.min(difference, 24 * 60 - difference);
}

export function filterSurveys(
  surveys: Survey[],
  filters: SurveyFilters
): Survey[] {
  const fromMinutes = getMinutesAfterMidnight(filters.fromTime);
  const toMinutes = getMinutesAfterMidnight(filters.toTime);

  return surveys.filter(survey => {
    const surveyDay = survey.createdAt.slice(0, 10);
    if (
      filters.floor &&
      filters.floor !== survey.floorName &&
      filters.floor !== getSurveyFloorScopeKey(survey)
    ) return false;
    if (filters.fromDate && surveyDay < filters.fromDate) return false;
    if (filters.toDate && surveyDay > filters.toDate) return false;
    if (fromMinutes === undefined && toMinutes === undefined) return true;

    const createdAt = new Date(survey.createdAt);
    if (Number.isNaN(createdAt.getTime())) return false;
    const surveyMinutes = timeOfDayMinutes(createdAt);

    if (
      fromMinutes !== undefined &&
      toMinutes !== undefined &&
      fromMinutes > toMinutes
    ) {
      return surveyMinutes >= fromMinutes || surveyMinutes <= toMinutes;
    }

    return (fromMinutes === undefined || surveyMinutes >= fromMinutes) &&
      (toMinutes === undefined || surveyMinutes <= toMinutes);
  });
}

function createEmptyUsage(id: string, name: string, floor: string): Usage {
  return {
    id,
    name,
    floor,
    occupied: 0,
    observed: 0,
    unobserved: 0,
    seats: 0,
    rate: null,
    samples: 0
  };
}

function isInsideRegion(x: number, y: number, region: Region): boolean {
  let isInside = false;
  for (let i = 0, j = region.points.length - 1; i < region.points.length; j = i++) {
    const currentPoint = region.points[i];
    const previousPoint = region.points[j];
    if ((currentPoint.y > y) !== (previousPoint.y > y)) {
      const crossingX = (previousPoint.x - currentPoint.x) *
        (y - currentPoint.y) / (previousPoint.y - currentPoint.y) +
        currentPoint.x;
      if (x < crossingX) isInside = !isInside;
    }
  }
  return isInside;
}

function polygonArea(region: Region): number {
  return region.points.reduce((sum, point, index, points) => {
    const nextPoint = points[(index + 1) % points.length];
    return sum + point.x * nextPoint.y - nextPoint.x * point.y;
  }, 0) / 2;
}

function findSmallestContainingRegion(
  x: number,
  y: number,
  regions: Region[]
): Region | undefined {
  let smallestRegion: Region | undefined;
  for (const region of regions) {
    if (
      isInsideRegion(x, y, region) &&
      (!smallestRegion ||
        Math.abs(polygonArea(region)) < Math.abs(polygonArea(smallestRegion)))
    ) {
      smallestRegion = region;
    }
  }
  return smallestRegion;
}

function getFurnitureName(
  item: FurnitureItem,
  namesByTypeId: Map<number, string>
): string {
  return namesByTypeId.get(item.typeId) ?? item.id;
}

function getFurnitureUsageCounts(
  survey: Survey,
  item: FurnitureItem
): UsageCounts {
  let occupiedSeats = 0;
  let observedSeats = 0;
  for (const seat of item.seats) {
    const observation = getSeatObservation(seat);
    if (observation !== 'not-observed') observedSeats += 1;
    if (observation === 'occupied') occupiedSeats += 1;
  }

  return {
    occupied: occupiedSeats +
      Number(item.roomOccupants ?? 0) +
      Number(survey.extraOccupantsByFurniture?.[item.id] ?? 0),
    observed: observedSeats,
    unobserved: item.seats.length - observedSeats
  };
}

function addUsage(
  usageById: Map<string, Usage>,
  id: string,
  name: string,
  floor: string,
  counts: UsageCounts
): void {
  const usage = usageById.get(id) ?? createEmptyUsage(id, name, floor);
  usage.occupied += counts.occupied;
  usage.observed += counts.observed;
  usage.unobserved += counts.unobserved;
  usage.seats += counts.observed + counts.unobserved;
  usage.samples += 1;
  usage.rate = usage.observed
    ? calculateOccupancyRate(usage.occupied, usage.seats)
    : null;
  usageById.set(id, usage);
}

function sortUsage(usages: Iterable<Usage>): Usage[] {
  return [...usages].sort(
    (left, right) =>
      (right.rate ?? -1) - (left.rate ?? -1) ||
      right.observed - left.observed
  );
}

export function buildAnalytics(
  surveys: Survey[],
  fallbackRegions: (floor: string) => Region[],
  furnitureTypes: Pick<FurnitureType, 'ftype' | 'name'>[] = []
): Analytics {
  const floors = new Map<string, Usage>();
  const areas = new Map<string, Usage>();
  const furniture = new Map<string, Usage>();
  const seats = new Map<string, Usage>();
  const activityCounts = new Map<string, number>();
  const namesByTypeId = new Map(
    furnitureTypes.map(type => [type.ftype, type.name])
  );
  const total = createEmptyUsage('total', 'All floors', 'All floors');

  for (const survey of surveys) {
    const floorKey = getSurveyFloorScopeKey(survey);
    const floorLabel = getSurveyFloorLabel(survey);
    const regions = survey.regions ?? fallbackRegions(survey.floorName);
    for (const region of regions) {
      const areaId = `${floorKey}|${region.id}`;
      if (!areas.has(areaId)) {
        areas.set(areaId, createEmptyUsage(areaId, region.name, floorLabel));
      }
    }

    for (const item of survey.furniture) {
      const itemName = getFurnitureName(item, namesByTypeId);
      const itemCounts = getFurnitureUsageCounts(survey, item);
      total.occupied += itemCounts.occupied;
      total.observed += itemCounts.observed;
      total.unobserved += itemCounts.unobserved;
      total.seats += item.seats.length;

      addUsage(
        floors,
        floorKey,
        floorLabel,
        floorLabel,
        itemCounts
      );
      addUsage(
        furniture,
        `${floorKey}|${item.id}`,
        itemName,
        floorLabel,
        itemCounts
      );

      const area = findSmallestContainingRegion(item.x, item.y, regions);
      if (area) {
        addUsage(
          areas,
          `${floorKey}|${area.id}`,
          area.name,
          floorLabel,
          itemCounts
        );
      }

      for (const [index, seat] of item.seats.entries()) {
        const observation = getSeatObservation(seat);
        addUsage(
          seats,
          `${floorKey}|${item.id}|${index + 1}`,
          `${itemName} · Seat ${index + 1}`,
          floorLabel,
          {
            occupied: Number(observation === 'occupied'),
            observed: Number(observation !== 'not-observed'),
            unobserved: Number(observation === 'not-observed')
          }
        );

        if (observation === 'occupied') {
          for (const activity of seat.activity) {
            activityCounts.set(
              activity,
              (activityCounts.get(activity) ?? 0) + 1
            );
          }
        }
      }
    }
  }

  total.rate = total.observed
    ? calculateOccupancyRate(total.occupied, total.seats)
    : null;
  total.samples = surveys.length;

  const activities = [...activityCounts]
    .map(([name, count]) => ({ name, count }))
    .sort((left, right) => right.count - left.count);

  return {
    floors: sortUsage(floors.values()),
    areas: sortUsage(areas.values()),
    furniture: sortUsage(furniture.values()),
    seats: sortUsage(seats.values()),
    activities,
    total,
    surveyCount: surveys.length
  };
}

export function buildAreaReadings(
  surveys: Survey[],
  areaId: string,
  fallbackRegions: (floor: string) => Region[],
  furnitureTypes: Pick<FurnitureType, 'ftype' | 'name' | 'catalogTypeId'>[] = []
): Usage[] {
  const readings = new Map<string, Usage>();
  const namesByTypeId = new Map(
    furnitureTypes.map(type => [type.ftype, type.name])
  );
  const catalogTypeIdsByTypeId = new Map(
    furnitureTypes.map(type => [type.ftype, type.catalogTypeId ?? type.ftype])
  );

  for (const survey of surveys) {
    const floorKey = getSurveyFloorScopeKey(survey);
    const floorLabel = getSurveyFloorLabel(survey);
    const regions = survey.regions ?? fallbackRegions(survey.floorName);
    for (const item of survey.furniture) {
      const area = findSmallestContainingRegion(item.x, item.y, regions);
      if (area?.id !== areaId) continue;

      const catalogTypeId = catalogTypeIdsByTypeId.get(item.typeId) ?? item.typeId;
      addUsage(
        readings,
        `${floorKey}|${catalogTypeId}`,
        getFurnitureName(item, namesByTypeId),
        floorLabel,
        getFurnitureUsageCounts(survey, item)
      );
    }
  }

  return sortUsage(readings.values());
}

export function buildFurnitureHeatmap(
  surveys: Survey[],
  furnitureTypes: FurnitureType[]
): FurnitureHeatmap {
  const datedSurveys = surveys
    .map(survey => ({ survey, timestamp: Date.parse(survey.createdAt) }))
    .filter((entry): entry is { survey: Survey; timestamp: number } =>
      Number.isFinite(entry.timestamp)
    )
    .sort((left, right) => left.timestamp - right.timestamp);

  if (!datedSurveys.length) {
    return { referenceSurvey: null, comparisonSurveys: [], furniture: [] };
  }

  const referenceEntry = datedSurveys[datedSurveys.length - 1];
  const referenceDate = new Date(referenceEntry.timestamp);
  const comparisonSurveys = datedSurveys
    .filter(({ survey, timestamp }) =>
      getSurveyFloorScopeKey(survey) === getSurveyFloorScopeKey(referenceEntry.survey) &&
      timestamp < referenceEntry.timestamp &&
      timeOfDayDistance(referenceDate, new Date(timestamp)) <= 60
    )
    .map(({ survey }) => survey)
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const capacitiesByTypeId = new Map(
    furnitureTypes.map(type => [type.ftype, type.seats])
  );
  const namesByTypeId = new Map(
    furnitureTypes.map(type => [type.ftype, type.name])
  );

  const furniture = referenceEntry.survey.furniture.map(item => {
    const capacity = capacitiesByTypeId.get(item.typeId) ?? item.seats.length;
    const occupied = getFurnitureUsageCounts(referenceEntry.survey, item).occupied;
    const previousCounts = comparisonSurveys.flatMap(survey => {
      const previousItem = survey.furniture.find(candidate => candidate.id === item.id);
      return previousItem
        ? [getFurnitureUsageCounts(survey, previousItem).occupied]
        : [];
    });

    return {
      id: item.id,
      name: namesByTypeId.get(item.typeId) ?? 'Furniture',
      x: item.x,
      y: item.y,
      capacity,
      seatCount: item.seats.length,
      occupied,
      extraSeats: Math.max(0, item.seats.length - capacity),
      occupiedExcess: Math.max(0, occupied - capacity),
      previousAverage: previousCounts.length
        ? previousCounts.reduce((sum, count) => sum + count, 0) / previousCounts.length
        : null,
      previousSamples: previousCounts.length
    };
  });

  return { referenceSurvey: referenceEntry.survey, comparisonSurveys, furniture };
}

/**
 * Aggregates observed occupancy by nearest usable outlet within each survey's
 * own snapshot. Distances are floor-map coordinate units, not metres.
 */
export function buildOutletProximity(surveys: Survey[]): OutletProximity {
  const bands: OutletProximityBand[] = [
    { id: 'near', label: 'Near (0–50 map units)', observedSeats: 0, occupiedSeats: 0, rate: null },
    { id: 'middle', label: 'Middle (>50–100 map units)', observedSeats: 0, occupiedSeats: 0, rate: null },
    { id: 'far', label: 'Far (>100 map units)', observedSeats: 0, occupiedSeats: 0, rate: null }
  ];
  let eligibleSurveys = 0;
  let missingSnapshotSurveys = 0;
  let knownEmptySurveys = 0;
  let noUsableOutletSurveys = 0;
  let malformedOutletSurveys = 0;
  let malformedOutlets = 0;
  let usableOutlets = 0;
  let notWorkingOutlets = 0;
  let unknownOutlets = 0;
  let totalOutlets = 0;
  let observedSeats = 0;
  let excludedObservedSeats = 0;

  for (const survey of surveys) {
    const outletSnapshot: unknown = survey.outlets;
    if (outletSnapshot === undefined) {
      missingSnapshotSurveys += 1;
      continue;
    }
    if (!Array.isArray(outletSnapshot)) {
      malformedOutletSurveys += 1;
      continue;
    }
    if (outletSnapshot.length === 0) {
      knownEmptySurveys += 1;
      continue;
    }
    const outlets = outletSnapshot.filter(isOutletRecord);
    const invalidOutletCount = outletSnapshot.length - outlets.length;
    if (invalidOutletCount) {
      malformedOutletSurveys += 1;
      malformedOutlets += invalidOutletCount;
      continue;
    }
    totalOutlets += outlets.length;
    notWorkingOutlets += outlets.filter(outlet => outlet.status === 'not-working').length;
    unknownOutlets += outlets.filter(outlet => outlet.status === 'unknown').length;
    const usable = outlets.filter(outlet => outlet.status === 'usable');
    usableOutlets += usable.length;
    if (!usable.length) {
      noUsableOutletSurveys += 1;
      continue;
    }

    eligibleSurveys += 1;
    for (const item of survey.furniture) {
      for (const seat of item.seats) {
        const observation = getSeatObservation(seat);
        if (observation === 'not-observed') continue;

        if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) {
          excludedObservedSeats += 1;
          continue;
        }
        const nearestDistance = usable.reduce((nearest, outlet) =>
          Math.min(nearest, Math.hypot(item.x - outlet.x, item.y - outlet.y)),
        Number.POSITIVE_INFINITY);
        if (!Number.isFinite(nearestDistance)) {
          excludedObservedSeats += 1;
          continue;
        }
        observedSeats += 1;
        const band = nearestDistance <= 50
          ? bands[0]
          : nearestDistance <= 100
            ? bands[1]
            : bands[2];
        band.observedSeats += 1;
        if (observation === 'occupied') band.occupiedSeats += 1;
      }
    }
  }

  for (const band of bands) {
    band.rate = band.observedSeats
      ? calculateOccupancyRate(band.occupiedSeats, band.observedSeats)
      : null;
  }

  const totalSurveys = surveys.length;
  const availability = eligibleSurveys
    ? 'available'
    : totalSurveys === 0
      ? 'no-surveys'
      : missingSnapshotSurveys === totalSurveys
        ? 'unavailable'
        : knownEmptySurveys === totalSurveys
          ? 'none'
          : noUsableOutletSurveys === totalSurveys
            ? 'no-usable-outlets'
            : malformedOutletSurveys === totalSurveys
              ? 'malformed'
            : 'mixed';

  return {
    availability,
    totalSurveys,
    eligibleSurveys,
    missingSnapshotSurveys,
    knownEmptySurveys,
    noUsableOutletSurveys,
    malformedOutletSurveys,
    malformedOutlets,
    usableOutlets,
    notWorkingOutlets,
    unknownOutlets,
    totalOutlets,
    observedSeats,
    excludedObservedSeats,
    bands
  };
}

export function exportAnalyticsCSV(data: Analytics): void {
  const rows: string[][] = [[
    'level',
    'floor',
    'id',
    'name',
    'occupied',
    'observed',
    'not_observed',
    'total_seats',
    'rate_percent',
    'samples'
  ]];
  const usageByLevel = [
    ['floor', data.floors],
    ['area', data.areas],
    ['furniture', data.furniture],
    ['seat', data.seats]
  ] as const;

  for (const [level, usages] of usageByLevel) {
    for (const usage of usages) {
      rows.push([
        level,
        usage.floor,
        usage.id,
        usage.name,
        String(usage.occupied),
        String(usage.observed),
        String(usage.unobserved),
        String(usage.seats),
        usage.rate === null ? 'No data yet' : String(usage.rate),
        String(usage.samples)
      ]);
    }
  }

  const csv = rows
    .map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const url = URL.createObjectURL(
    new Blob([csv], { type: 'text/csv;charset=utf-8' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'spaceuse-analytics.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
