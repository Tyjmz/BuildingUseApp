
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type {
  FurnitureItem,
  FurnitureType,
  Region
} from '../services/spaceUseService';
import { getSeatObservation } from '../services/seatObservation';

type Point = { x: number; y: number };
type View = { x: number; y: number; w: number; h: number };

type Props = {
  floorName: string;
  regions: Region[];
  furniture: FurnitureItem[];
  types: FurnitureType[];
  selectedRegion?: string;
  selectedFurnitureIds: string[];
  activeFurnitureId?: string | null;
  highlightedFurnitureTypeId?: number | null;
  addMode?: boolean;
  editMode?: boolean;
  onRegionSelect: (region: Region) => void;
  onSelectionChange: (ids: string[]) => void;
  onMapPlace?: (point: Point) => void;
  onFurnitureMove?: (delta: Point) => void;
  onAddModeToggle?: () => void;
};

const FULL: View = { x: 0, y: 0, w: 550, h: 360 };
const MIN_W = 110;

const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));

function constrain(v: View): View {
  const w = clamp(v.w, MIN_W, FULL.w);
  const h = w * FULL.h / FULL.w;

  return {
    x: clamp(v.x, 0, FULL.w - w),
    y: clamp(v.y, 0, FULL.h - h),
    w,
    h
  };
}

export default function FloorMap(props: Props) {
  const svgRef = useRef<SVGSVGElement>(null);

  const [view, setView] = useState<View>(FULL);
  const viewRef = useRef(view);
  viewRef.current = view;
  const areaZoom = useRef<{ regionId: string; returnView: View } | null>(null);
  const animationFrame = useRef<number | null>(null);

  const [selectionBox, setSelectionBox] =
    useState<View | null>(null);

  const [dragDelta, setDragDelta] = useState<Point>({
    x: 0,
    y: 0
  });

  const gesture = useRef<null | {
    id: number;
    kind: 'pan' | 'select' | 'move';
    start: Point;
    origin: View;
    screenStart: Point;
    itemId?: string;
    regionId?: string;
    moved: boolean;
  }>(null);
  const holdSelectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const touches = useRef(new Map<number, Point>());

  const pinch = useRef<null | {
    distance: number;
    view: View;
    center: Point;
  }>(null);

  useEffect(() => {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
    animationFrame.current = null;
    areaZoom.current = null;
    setView(FULL);
    gesture.current = null;
    if (holdSelectTimer.current) clearTimeout(holdSelectTimer.current);
    holdSelectTimer.current = null;
    touches.current.clear();
    pinch.current = null;
    return () => {
      if (holdSelectTimer.current) clearTimeout(holdSelectTimer.current);
      holdSelectTimer.current = null;
      if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
      animationFrame.current = null;
    };
  }, [props.floorName]);

  // Convert screen coordinates to SVG floor coordinates.
  function point(clientX: number, clientY: number): Point {
    const svg = svgRef.current;

    if (!svg) return { x: 0, y: 0 };

    const matrix = svg.getScreenCTM();

    if (!matrix) return { x: 0, y: 0 };

    const p = new DOMPoint(clientX, clientY)
      .matrixTransform(matrix.inverse());

    return { x: p.x, y: p.y };
  }

  function zoom(factor: number, anchor: Point) {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
    animationFrame.current = null;
    setView(old => {
      const w = clamp(old.w / factor, MIN_W, FULL.w);
      const ratio = w / old.w;

      return constrain({
        x: anchor.x - (anchor.x - old.x) * ratio,
        y: anchor.y - (anchor.y - old.y) * ratio,
        w,
        h: w * FULL.h / FULL.w
      });
    });
  }

  function animateView(target: View) {
    if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
    const start = { ...viewRef.current };
    const beganAt = performance.now();
    const duration = 320;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - beganAt) / duration);
      const eased = 1 - (1 - progress) ** 3;
      const next = {
        x: start.x + (target.x - start.x) * eased,
        y: start.y + (target.y - start.y) * eased,
        w: start.w + (target.w - start.w) * eased,
        h: start.h + (target.h - start.h) * eased
      };
      viewRef.current = next;
      setView(next);
      if (progress < 1) {
        animationFrame.current = requestAnimationFrame(tick);
      } else {
        animationFrame.current = null;
      }
    };

    animationFrame.current = requestAnimationFrame(tick);
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();

    zoom(
      Math.exp(-e.deltaY * 0.0012),
      point(e.clientX, e.clientY)
    );
  }

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.addEventListener('wheel', wheel, { passive: false });
    return () => svg.removeEventListener('wheel', wheel);
  }, [props.floorName]);

  function focusRegion(region: Region) {
    const xs = region.points.map(p => p.x);
    const ys = region.points.map(p => 360 - p.y);

    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const w = clamp(
      Math.max(
        (maxX - minX) * 1.35,
        (maxY - minY) * 1.35 * 550 / 360,
        MIN_W
      ),
      MIN_W,
      FULL.w
    );

    animateView(constrain({
      x: (minX + maxX - w) / 2,
      y: (minY + maxY - w * 360 / 550) / 2,
      w,
      h: w * 360 / 550
    }));
  }

  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const p = point(e.clientX, e.clientY);

    touches.current.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY
    });

    e.currentTarget.setPointerCapture(e.pointerId);

    if (touches.current.size === 2) {
      if (holdSelectTimer.current) clearTimeout(holdSelectTimer.current);
      holdSelectTimer.current = null;
      if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
      animationFrame.current = null;
      setDragDelta({ x: 0, y: 0 });
      setSelectionBox(null);
      const [a, b] = [...touches.current.values()];

      pinch.current = {
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        view: viewRef.current,
        center: point(
          (a.x + b.x) / 2,
          (a.y + b.y) / 2
        )
      };

      gesture.current = null;
      return;
    }

    const target = e.target as Element;

    const marker = target.closest('[data-furniture-id]');
    const region = target.closest('[data-region-id]');

    const itemId =
      marker?.getAttribute('data-furniture-id') ?? undefined;

    const regionId =
      region?.getAttribute('data-region-id') ?? undefined;

    const kind =
      itemId &&
      props.editMode &&
      props.selectedFurnitureIds.includes(itemId)
        ? 'move'
        : (e.shiftKey || (!props.editMode && e.altKey))
          ? 'select'
          : 'pan';

    gesture.current = {
      id: e.pointerId,
      kind,
      start: p,
      origin: viewRef.current,
      screenStart: {
        x: e.clientX,
        y: e.clientY
      },
      itemId,
      regionId,
      moved: false
    };

    holdSelectTimer.current = setTimeout(() => {
      const current = gesture.current;
      if (current?.id !== e.pointerId || current.moved) return;
      current.kind = 'select';
      setSelectionBox({
        x: current.start.x,
        y: current.start.y,
        w: 0,
        h: 0
      });
    }, 450);
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY
      });
    }

    if (pinch.current && touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];

      const scale =
        Math.hypot(a.x - b.x, a.y - b.y) /
        pinch.current.distance;

      const initial = pinch.current.view;
      const anchor = pinch.current.center;

      const w = clamp(
        initial.w / scale,
        MIN_W,
        FULL.w
      );

      const ratio = w / initial.w;

      setView(constrain({
        x: anchor.x - (anchor.x - initial.x) * ratio,
        y: anchor.y - (anchor.y - initial.y) * ratio,
        w,
        h: w * 360 / 550
      }));

      return;
    }

    const g = gesture.current;

    if (!g || g.id !== e.pointerId) return;

    const p = point(e.clientX, e.clientY);

    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;

    if (Math.hypot(
      e.clientX - g.screenStart.x,
      e.clientY - g.screenStart.y
    ) > 6) {
      g.moved = true;
      if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
      animationFrame.current = null;
      if (holdSelectTimer.current) {
        clearTimeout(holdSelectTimer.current);
        holdSelectTimer.current = null;
      }
    }

    if (!g.moved) return;

    if (g.kind === 'move') {
      setDragDelta({
        x: dx,
        y: -dy
      });
    } else if (g.kind === 'select') {
      setSelectionBox({
        x: Math.min(p.x, g.start.x),
        y: Math.min(p.y, g.start.y),
        w: Math.abs(dx),
        h: Math.abs(dy)
      });
    } else if (!g.itemId) {
      const bounds =
        svgRef.current?.getBoundingClientRect();

      if (bounds) {
        setView(constrain({
          ...g.origin,
          x: g.origin.x -
            (e.clientX - g.screenStart.x) *
            g.origin.w / bounds.width,
          y: g.origin.y -
            (e.clientY - g.screenStart.y) *
            g.origin.h / bounds.height
        }));
      }
    }
  }

  function up(e: PointerEvent<SVGSVGElement>) {
    if (holdSelectTimer.current) clearTimeout(holdSelectTimer.current);
    holdSelectTimer.current = null;
    touches.current.delete(e.pointerId);

    if (pinch.current) {
      if (touches.current.size < 2) {
        pinch.current = null;
      }

      gesture.current = null;
      return;
    }

    const g = gesture.current;

    if (!g || g.id !== e.pointerId) return;

    gesture.current = null;

    const p = point(e.clientX, e.clientY);

    if (g.moved) {
      if (g.kind === 'move') {
        props.onFurnitureMove?.({
          x: Math.round(p.x - g.start.x),
          y: Math.round(g.start.y - p.y)
        });
      }

      if (g.kind === 'select') {
        const x1 = Math.min(p.x, g.start.x);
        const x2 = Math.max(p.x, g.start.x);
        const y1 = Math.min(p.y, g.start.y);
        const y2 = Math.max(p.y, g.start.y);

        const selectedIds = props.furniture
          .filter(f =>
            f.x >= x1 &&
            f.x <= x2 &&
            360 - f.y >= y1 &&
            360 - f.y <= y2
          )
          .map(f => f.id);
        if (g.itemId) selectedIds.push(g.itemId);
        props.onSelectionChange([...new Set(selectedIds)]);
      }
    } else if (g.itemId) {
      const isOnlySelected = props.selectedFurnitureIds.length === 1
        && props.selectedFurnitureIds[0] === g.itemId;
      props.onSelectionChange(isOnlySelected ? [] : [g.itemId]);
    } else if (g.regionId) {
      const region = props.regions.find(
        r => r.id === g.regionId
      );

      if (region) {
        const currentAreaZoom = areaZoom.current;
        if (currentAreaZoom?.regionId === region.id) {
          props.onRegionSelect(region);
        } else {
          areaZoom.current = {
            regionId: region.id,
            returnView: currentAreaZoom?.returnView ?? { ...viewRef.current }
          };
          props.onRegionSelect(region);
          focusRegion(region);
        }
      }
    } else if (
      props.editMode &&
      props.addMode &&
      props.onMapPlace
    ) {
      props.onMapPlace({
        x: Math.round(clamp(p.x, 0, 550)),
        y: Math.round(clamp(360 - p.y, 0, 360))
      });
    } else {
      props.onSelectionChange([]);
      if (areaZoom.current) {
        const returnView = areaZoom.current.returnView;
        areaZoom.current = null;
        animateView(returnView);
      } else if (viewRef.current.w < FULL.w) {
        animateView(FULL);
      }
    }

    setDragDelta({ x: 0, y: 0 });
    setSelectionBox(null);
  }

  function cancel(e: PointerEvent<SVGSVGElement>) {
    if (holdSelectTimer.current) clearTimeout(holdSelectTimer.current);
    holdSelectTimer.current = null;
    touches.current.delete(e.pointerId);
    gesture.current = null;
    pinch.current = null;

    setDragDelta({ x: 0, y: 0 });
    setSelectionBox(null);
  }

  const selectedFurnitureIdSet = useMemo(
    () => new Set(props.selectedFurnitureIds),
    [props.selectedFurnitureIds]
  );
  const furnitureTypeNamesById = useMemo(
    () => new Map(props.types.map(type => [type.ftype, type.name])),
    [props.types]
  );
  const nearestFurnitureDistanceById = useMemo(() => {
    const distances = new Map<string, number>();
    props.furniture.forEach(item => distances.set(item.id, Infinity));

    for (let i = 0; i < props.furniture.length; i++) {
      const current = props.furniture[i];

      for (let j = i + 1; j < props.furniture.length; j++) {
        const other = props.furniture[j];
        const distance = Math.hypot(other.x - current.x, other.y - current.y);

        if (distance < (distances.get(current.id) ?? Infinity)) {
          distances.set(current.id, distance);
        }
        if (distance < (distances.get(other.id) ?? Infinity)) {
          distances.set(other.id, distance);
        }
      }
    }

    return distances;
  }, [props.furniture]);

  const zoomLevel = FULL.w / view.w;

  return (
    <div
      className="floor-map floor-map-stage1"
      aria-label={`${props.floorName} floor map`}
    >
      <svg
        ref={svgRef}
        className={`map-overlay ${
          props.editMode ? 'map-overlay-edit' : ''
        }`}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
      >
        <image
          href={`/assets/floorplans/libraryfloor${props.floorName.replace('Floor ', '')}.svg`}
          x="0"
          y="0"
          width="550"
          height="360"
          preserveAspectRatio="none"
        />

        {props.regions.map(region => (
          <polygon
            key={region.id}
            data-region-id={region.id}
            points={region.points
              .map(p => `${p.x},${360 - p.y}`)
              .join(' ')}
            className={`region-shape ${
              props.selectedRegion === region.id
                ? 'region-selected'
                : ''
            }`}
          />
        ))}

        {props.furniture.map(item => {
          const occupied = item.seats.filter(
            seat => getSeatObservation(seat) === 'occupied'
          ).length;
          const observed = item.seats.filter(
            seat => getSeatObservation(seat) !== 'not-observed'
          ).length;

          const selected = selectedFurnitureIdSet.has(item.id);

          const close = nearestFurnitureDistanceById.get(item.id) ?? Infinity;
          const r = Math.max(3 / zoomLevel,
            Math.min(10 / zoomLevel, close * 0.38)
          );

          const label = furnitureTypeNamesById.get(item.typeId) ?? 'Furniture';

          return (
            <g
              key={item.id}
              data-furniture-id={item.id}
              className={`furniture-marker ${
                selected ? 'marker-selected' : ''
              } ${
                props.activeFurnitureId === item.id
                  ? 'marker-detail-active'
                  : ''
              } ${
                props.highlightedFurnitureTypeId === item.typeId
                  ? 'marker-type-highlighted'
                  : ''
              }`}
              transform={`translate(${
                item.x +
                (selected ? dragDelta.x : 0)
              } ${
                360 -
                item.y -
                (selected ? dragDelta.y : 0)
              })`}
            >
              {selected && (
                <circle
                  r={r + 3 / zoomLevel}
                  fill="none"
                  stroke="#176b5e"
                  strokeWidth={2 / zoomLevel}
                />
              )}
              {props.activeFurnitureId === item.id && (
                <circle
                  className="marker-detail-halo"
                  r={r + 6 / zoomLevel}
                />
              )}

             {/* Keep the marker and number the same visual size */}
{(() => {
  const markerRadius = 10 / zoomLevel;
  const numberSize = 9 / zoomLevel;

  return (
    <>
      {/* Furniture circle */}
      <circle
        r={markerRadius}
        fill={selected ? '#176b5e' : '#ffffff'}
        stroke={selected ? '#ffffff' : '#418b78'}
        strokeWidth={2 / zoomLevel}
      />

      {/* Occupancy number */}
      <text
        x={0}
        y={0}
        dominantBaseline="central"
        textAnchor="middle"
        fontSize={numberSize}
        fontWeight={400}
        fill={selected ? '#ffffff' : '#176b5e'}
        stroke="none"
        pointerEvents="none"
        style={{
          fontSize: `${numberSize}px`,
          fill: selected ? '#ffffff' : '#176b5e'
        }}
      >
        {observed ? `${occupied}/${observed}` : '—'}
      </text>

      {/* Invisible click target */}
      <circle
        r={Math.max(markerRadius, 12 / zoomLevel)}
        fill="transparent"
        stroke="none"
      />
    </>
  );
})()}
              <title>
                {label}: {observed ? `${occupied} occupied of ${observed} observed` : 'No seats observed'} (${item.seats.length} seats)
              </title>
            </g>
          );
        })}

        {selectionBox && (
          <rect
            className="selection-box"
            x={selectionBox.x}
            y={selectionBox.y}
            width={selectionBox.w}
            height={selectionBox.h}
          />
        )}
      </svg>

      <div
        className="map-zoom-controls"
        aria-label="Map zoom controls"
      >
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() =>
            zoom(1.3, {
              x: view.x + view.w / 2,
              y: view.y + view.h / 2
            })
          }
        >
          +
        </button>

        <button
          type="button"
          aria-label="Zoom out"
          onClick={() =>
            zoom(1 / 1.3, {
              x: view.x + view.w / 2,
              y: view.y + view.h / 2
            })
          }
        >
          −
        </button>

        <button
          type="button"
          aria-label="Reset zoom"
          onClick={() => {
            areaZoom.current = null;
            if (animationFrame.current !== null) cancelAnimationFrame(animationFrame.current);
            animationFrame.current = null;
            setView(FULL);
          }}
        >
          Fit
        </button>

        {props.editMode && (
          <button
            type="button"
            aria-pressed={!!props.addMode}
            onClick={props.onAddModeToggle}
          >
            {props.addMode ? 'Adding' : 'Add'}
          </button>
        )}
      </div>

      <div className="map-caption">
        <span>
          <i className="legend-region" />
          Survey area
        </span>

        <span>
          <i className="legend-furniture" />
          Furniture
        </span>
      </div>
    </div>
  );
}
