import type { Survey, Region, FurnitureType } from './spaceUseService';
import { getSeatObservation } from './seatObservation.ts';

export type Usage = { id: string; name: string; floor: string; occupied: number; observed: number; unobserved: number; seats: number; rate: number | null; samples: number };
export type Analytics = { floors: Usage[]; areas: Usage[]; furniture: Usage[]; seats: Usage[]; activities: { name: string; count: number }[]; total: Usage; surveyCount: number };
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
const rate = (a: number, b: number) => b ? Math.round(100 * a / b) : null;
const empty = (id: string, name: string, floor: string): Usage => ({ id, name, floor, occupied: 0, observed: 0, unobserved: 0, seats: 0, rate: null, samples: 0 });
const timeOfDayMinutes = (date: Date) => date.getHours() * 60 + date.getMinutes();
const timeOfDayDistance = (a: Date, b: Date) => {
  const difference = Math.abs(timeOfDayMinutes(a) - timeOfDayMinutes(b));
  return Math.min(difference, 24 * 60 - difference);
};
function inside(x: number, y: number, region: Region) {
  let result = false;
  for (let i = 0, j = region.points.length - 1; i < region.points.length; j = i++) {
    const a = region.points[i], b = region.points[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}
export function buildAnalytics(
  surveys: Survey[],
  fallbackRegions: (floor: string) => Region[],
  furnitureTypes: FurnitureType[] = []
): Analytics {
  const floors = new Map<string, Usage>(), areas = new Map<string, Usage>();
  const furniture = new Map<string, Usage>(), seats = new Map<string, Usage>(), activities = new Map<string, number>();
  const furnitureNames = new Map(furnitureTypes.map(type => [type.ftype, type.name]));
  const total = empty('total', 'All floors', 'All floors');
  const update = (map: Map<string, Usage>, key: string, name: string, floor: string, occupied: number, observed: number, unobserved: number) => {
    const u = map.get(key) ?? empty(key, name, floor);
    u.occupied += occupied; u.observed += observed; u.unobserved += unobserved; u.seats += observed + unobserved; u.samples += 1; u.rate = rate(u.occupied, u.observed); map.set(key, u);
  };
  for (const survey of surveys) {
    const regions = survey.regions ?? fallbackRegions(survey.floorName);
    for (const item of survey.furniture) {
      const occupied = item.seats.filter(s => getSeatObservation(s) === 'occupied').length;
      const count = item.seats.filter(s => getSeatObservation(s) !== 'not-observed').length;
      const unobserved = item.seats.length - count;
      total.occupied += occupied; total.observed += count;
      total.unobserved += unobserved; total.seats += item.seats.length;
      update(floors, survey.floorName, survey.floorName, survey.floorName, occupied, count, unobserved);
      const furnitureName = furnitureNames.get(item.typeId) ?? 'Furniture';
      update(furniture, `${survey.floorName}|${item.id}`, furnitureName, survey.floorName, occupied, count, unobserved);
      // Use the smallest matching polygon to avoid double-counting overlapping areas.
      const matches = regions.filter(r => inside(item.x, item.y, r));
      const area = matches.sort((a,b) => Math.abs(polygonArea(a)) - Math.abs(polygonArea(b)))[0];
      if (area) update(areas, `${survey.floorName}|${area.id}`, area.name, survey.floorName, occupied, count, unobserved);
      item.seats.forEach((seat, index) => {
        const observation = getSeatObservation(seat);
        update(
          seats,
          `${survey.floorName}|${item.id}|${index+1}`,
          `${furnitureName} · Seat ${index+1}`,
          survey.floorName,
          Number(observation === 'occupied'),
          Number(observation !== 'not-observed'),
          Number(observation === 'not-observed')
        );
        if (observation === 'occupied') for (const activity of seat.activity) activities.set(activity, (activities.get(activity) ?? 0) + 1);
      });
    }
  }
  total.rate = rate(total.occupied, total.observed);
  total.samples = surveys.length;
  const sorted = (m: Map<string, Usage>) => [...m.values()].sort((a,b) => (b.rate ?? -1) - (a.rate ?? -1) || b.observed - a.observed);
  return { floors: sorted(floors), areas: sorted(areas), furniture: sorted(furniture), seats: sorted(seats), activities: [...activities].map(([name,count]) => ({name,count})).sort((a,b) => b.count-a.count), total, surveyCount: surveys.length };
}

export function buildFurnitureHeatmap(surveys: Survey[], furnitureTypes: FurnitureType[]): FurnitureHeatmap {
  const datedSurveys = surveys
    .map(survey => ({ survey, timestamp: Date.parse(survey.createdAt) }))
    .filter((entry): entry is { survey: Survey; timestamp: number } => Number.isFinite(entry.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp);
  if (!datedSurveys.length) return { referenceSurvey: null, comparisonSurveys: [], furniture: [] };
  const referenceEntry = datedSurveys[datedSurveys.length - 1];

  const referenceDate = new Date(referenceEntry.timestamp);
  const comparisonSurveys = datedSurveys
    .filter(({ survey, timestamp }) =>
      survey.floorName === referenceEntry.survey.floorName &&
      timestamp < referenceEntry.timestamp &&
      timeOfDayDistance(referenceDate, new Date(timestamp)) <= 60
    )
    .map(({ survey }) => survey)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const capacities = new Map(furnitureTypes.map(type => [type.ftype, type.seats]));
  const furniture = referenceEntry.survey.furniture.map(item => {
    const capacity = capacities.get(item.typeId) ?? item.seats.length;
    const occupied = item.seats.filter(seat => getSeatObservation(seat) === 'occupied').length;
    const previousCounts = comparisonSurveys.flatMap(survey => {
      const previousItem = survey.furniture.find(candidate => candidate.id === item.id);
      return previousItem
        ? [previousItem.seats.filter(seat => getSeatObservation(seat) === 'occupied').length]
        : [];
    });
    return {
      id: item.id,
      name: furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'Furniture',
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

function polygonArea(region: Region) {
  return region.points.reduce((sum, p, i, arr) => { const q = arr[(i+1)%arr.length]; return sum + p.x*q.y - q.x*p.y; },0)/2;
}
export function exportAnalyticsCSV(data: Analytics) {
  const rows = [['level','floor','id','name','occupied','observed','not_observed','total_seats','rate_percent','samples']];
  for (const [level, values] of [['floor',data.floors],['area',data.areas],['furniture',data.furniture],['seat',data.seats]] as const) {
    for (const u of values) rows.push([level,u.floor,u.id,u.name,String(u.occupied),String(u.observed),String(u.unobserved),String(u.seats),u.rate === null ? 'No data yet' : String(u.rate),String(u.samples)]);
  }
  const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g,'""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a'); link.href = url; link.download = 'spaceuse-analytics.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}
