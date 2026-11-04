import type { Survey, Region } from './spaceUseService';

export type Usage = { id: string; name: string; floor: string; occupied: number; observed: number; rate: number; samples: number };
export type Analytics = { floors: Usage[]; areas: Usage[]; furniture: Usage[]; seats: Usage[]; activities: { name: string; count: number }[]; total: Usage; surveyCount: number };
const rate = (a: number, b: number) => b ? Math.round(100 * a / b) : 0;
const empty = (id: string, name: string, floor: string): Usage => ({ id, name, floor, occupied: 0, observed: 0, rate: 0, samples: 0 });
function inside(x: number, y: number, region: Region) {
  let result = false;
  for (let i = 0, j = region.points.length - 1; i < region.points.length; j = i++) {
    const a = region.points[i], b = region.points[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}
export function buildAnalytics(surveys: Survey[], fallbackRegions: (floor: string) => Region[]): Analytics {
  const floors = new Map<string, Usage>(), areas = new Map<string, Usage>();
  const furniture = new Map<string, Usage>(), seats = new Map<string, Usage>(), activities = new Map<string, number>();
  const total = empty('total', 'All floors', 'All floors');
  const update = (map: Map<string, Usage>, key: string, name: string, floor: string, occupied: number, observed: number) => {
    const u = map.get(key) ?? empty(key, name, floor);
    u.occupied += occupied; u.observed += observed; u.samples += 1; u.rate = rate(u.occupied, u.observed); map.set(key, u);
  };
  for (const survey of surveys) {
    const regions = survey.regions ?? fallbackRegions(survey.floorName);
    for (const item of survey.furniture) {
      const occupied = item.seats.filter(s => s.occupied).length;
      const count = item.seats.length;
      total.occupied += occupied; total.observed += count;
      update(floors, survey.floorName, survey.floorName, survey.floorName, occupied, count);
      update(furniture, `${survey.floorName}|${item.id}`, item.id, survey.floorName, occupied, count);
      // Use the smallest matching polygon to avoid double-counting overlapping areas.
      const matches = regions.filter(r => inside(item.x, item.y, r));
      const area = matches.sort((a,b) => Math.abs(polygonArea(a)) - Math.abs(polygonArea(b)))[0];
      if (area) update(areas, `${survey.floorName}|${area.id}`, area.name, survey.floorName, occupied, count);
      item.seats.forEach((seat, index) => {
        update(seats, `${survey.floorName}|${item.id}|${index+1}`, `${item.id} · Seat ${index+1}`, survey.floorName, Number(seat.occupied), 1);
        if (seat.occupied) for (const activity of seat.activity) activities.set(activity, (activities.get(activity) ?? 0) + 1);
      });
    }
  }
  total.rate = rate(total.occupied, total.observed);
  total.samples = surveys.length;
  const sorted = (m: Map<string, Usage>) => [...m.values()].sort((a,b) => b.rate - a.rate || b.observed - a.observed);
  return { floors: sorted(floors), areas: sorted(areas), furniture: sorted(furniture), seats: sorted(seats), activities: [...activities].map(([name,count]) => ({name,count})).sort((a,b) => b.count-a.count), total, surveyCount: surveys.length };
}
function polygonArea(region: Region) {
  return region.points.reduce((sum, p, i, arr) => { const q = arr[(i+1)%arr.length]; return sum + p.x*q.y - q.x*p.y; },0)/2;
}
export function exportAnalyticsCSV(data: Analytics) {
  const rows = [['level','floor','id','name','occupied','observed','rate_percent','samples']];
  for (const [level, values] of [['floor',data.floors],['area',data.areas],['furniture',data.furniture],['seat',data.seats]] as const) {
    for (const u of values) rows.push([level,u.floor,u.id,u.name,String(u.occupied),String(u.observed),String(u.rate),String(u.samples)]);
  }
  const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g,'""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a'); link.href = url; link.download = 'spaceuse-analytics.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}
