import type { FurnitureItem, Region } from './spaceUseService';

export function regionContainsFurniture(
  region: Region,
  item: FurnitureItem
): boolean {
  let inside = false;

  for (
    let current = 0, previous = region.points.length - 1;
    current < region.points.length;
    previous = current++
  ) {
    const a = region.points[current];
    const b = region.points[previous];
    const crosses = (a.y > item.y) !== (b.y > item.y);
    const intersectionX =
      ((b.x - a.x) * (item.y - a.y)) / (b.y - a.y) + a.x;

    if (crosses && item.x < intersectionX) inside = !inside;
  }

  return inside;
}

function polygonArea(region: Region): number {
  return Math.abs(region.points.reduce((sum, point, index, points) => {
    const next = points[(index + 1) % points.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0));
}

export function findSmallestContainingRegion(
  item: FurnitureItem,
  regions: readonly Region[]
): Region | undefined {
  let smallest: Region | undefined;
  for (const region of regions) {
    if (!region.id || !regionContainsFurniture(region, item)) continue;
    if (!smallest || polygonArea(region) < polygonArea(smallest)) {
      smallest = region;
    }
  }
  return smallest;
}
