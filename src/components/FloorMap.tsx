/**
 * Renders a floor plan with selectable regions and furniture markers.
 * Supports box selection and group movement in layout edit mode.
 */
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { FurnitureItem, FurnitureType, Region } from '../services/spaceUseService';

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
  onMapPlace?: (point: { x: number; y: number }) => void;
  onFurnitureMove?: (delta: { x: number; y: number }) => void;
  onAddModeToggle?: () => void;
};

export default function FloorMap(props: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const gestureRef = useRef<{
    pointerId: number;
    kind: 'background' | 'marker' | 'move';
    start: { x: number; y: number };
    furnitureId?: string;
    regionId?: string;
    moved: boolean;
  } | null>(null);
  const [selectionBox, setSelectionBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [dragDelta, setDragDelta] = useState<{ x: number; y: number } | null>(null);
  const [zoomRegionId, setZoomRegionId] = useState<string | null>(null);

  useEffect(() => setZoomRegionId(null), [props.floorName]);

  const polygonPoints = (region: Region) =>
    region.points.map(({ x, y }) => `${x},${360 - y}`).join(' ');

  const getPoint = (event: PointerEvent<SVGElement>) => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0, floorY: 360 };
    const x = ((event.clientX - bounds.left) / bounds.width) * 550;
    const y = ((event.clientY - bounds.top) / bounds.height) * 360;
    return { x, y, floorY: 360 - y };
  };

  const pointInRegion = (region: Region, point: { x: number; floorY: number }) => {
    let inside = false;
    for (let index = 0, previous = region.points.length - 1; index < region.points.length; previous = index++) {
      const currentPoint = region.points[index];
      const previousPoint = region.points[previous];
      const crossesPoint = (currentPoint.y > point.floorY) !== (previousPoint.y > point.floorY);
      const crossingX = ((previousPoint.x - currentPoint.x) * (point.floorY - currentPoint.y)) /
        (previousPoint.y - currentPoint.y) + currentPoint.x;
      if (crossesPoint && point.x < crossingX) inside = !inside;
    }
    return inside;
  };

  const zoomRegion = props.regions.find((region) => region.id === zoomRegionId);
  const zoomTransform = zoomRegion
    ? (() => {
      const xs = zoomRegion.points.map((point) => point.x);
      const ys = zoomRegion.points.map((point) => point.y);
      const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
      const centerY = 360 - (Math.min(...ys) + Math.max(...ys)) / 2;
      const scale = 1.35;
      return `translate(${50 - (centerX * scale / 550) * 100}%, ${50 - (centerY * scale / 360) * 100}%) scale(${scale})`;
    })()
    : 'translate(0%, 0%) scale(1)';

  const handleAddModeKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    props.onAddModeToggle?.();
  };

  const beginGesture = (
    event: PointerEvent<SVGElement>,
    kind: 'background' | 'marker' | 'move',
    furnitureId?: string,
    regionId?: string,
  ) => {
    if (event.button !== 0 || !svgRef.current) return;
    event.stopPropagation();
    const point = getPoint(event);
    gestureRef.current = {
      pointerId: event.pointerId,
      kind,
      start: { x: point.x, y: point.y },
      furnitureId,
      regionId,
      moved: false,
    };
    svgRef.current.setPointerCapture(event.pointerId);
    setSelectionBox(null);
    setDragDelta(null);
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    const target = event.target;
    const region = target instanceof Element ? target.closest('.region-shape') : null;
    if (target !== event.currentTarget && !region) return;
    beginGesture(
      event,
      'background',
      undefined,
      region?.getAttribute('data-region-id') ?? undefined,
    );
  };

  const handleMapSurfacePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target;
    if (zoomRegionId && (target === event.currentTarget || (target instanceof Element && target.classList.contains('floor-image')))) {
      setZoomRegionId(null);
    }
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const point = getPoint(event);
    const distance = Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y);
    if (distance > 4) gesture.moved = true;

    if (gesture.kind === 'background' && gesture.moved) {
      const x = Math.min(gesture.start.x, point.x);
      const y = Math.min(gesture.start.y, point.y);
      setSelectionBox({ x, y, width: Math.abs(point.x - gesture.start.x), height: Math.abs(point.y - gesture.start.y) });
    } else if (gesture.kind === 'move' && gesture.moved) {
      setDragDelta({ x: point.x - gesture.start.x, y: gesture.start.y - point.y });
    }
  };

  const handlePointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const point = getPoint(event);
    gestureRef.current = null;

    if (!gesture.moved) {
      if (zoomRegionId && zoomRegion) {
        if (!pointInRegion(zoomRegion, point)) setZoomRegionId(null);
      } else if (gesture.regionId) {
        setZoomRegionId(gesture.regionId);
      }
    }

    if (gesture.kind === 'background') {
      if (gesture.moved) {
        const left = Math.min(gesture.start.x, point.x);
        const right = Math.max(gesture.start.x, point.x);
        const top = Math.min(gesture.start.y, point.y);
        const bottom = Math.max(gesture.start.y, point.y);
        const selectedIds = props.furniture
          .filter((item) => item.x >= left && item.x <= right && 360 - item.y >= top && 360 - item.y <= bottom)
          .map((item) => item.id);
        props.onSelectionChange(selectedIds);
      } else if (gesture.regionId) {
        const region = props.regions.find((item) => item.id === gesture.regionId);
        if (region && !props.editMode) props.onRegionSelect(region);
      } else if (props.editMode && props.selectedFurnitureIds.length > 0) {
        props.onSelectionChange([]);
      } else if (props.editMode && props.addMode && props.onMapPlace) {
        props.onMapPlace({ x: Math.round(point.x), y: Math.round(point.floorY) });
      } else {
        props.onSelectionChange([]);
      }
    } else if (gesture.kind === 'move' && gesture.moved) {
      props.onFurnitureMove?.({
        x: Math.round(point.x - gesture.start.x),
        y: Math.round(gesture.start.y - point.y),
      });
    } else if (gesture.kind === 'move' && gesture.furnitureId) {
      props.onSelectionChange([gesture.furnitureId]);
    } else if (gesture.kind === 'marker' && gesture.furnitureId) {
      const nextIds = props.editMode
        ? [gesture.furnitureId]
        : props.selectedFurnitureIds.includes(gesture.furnitureId)
          ? props.selectedFurnitureIds.filter((id) => id !== gesture.furnitureId)
          : [...props.selectedFurnitureIds, gesture.furnitureId];
      props.onSelectionChange(nextIds);
    }

    setSelectionBox(null);
    setDragDelta(null);
  };

  const handlePointerCancel = () => {
    gestureRef.current = null;
    setSelectionBox(null);
    setDragDelta(null);
  };

  return (
    <div className="floor-map" aria-label={`${props.floorName} floor map`} onPointerDown={handleMapSurfacePointerDown}>
      <div className="map-viewport" style={{ transform: zoomTransform }}>
        <img
          className="floor-image"
          src={`/assets/floorplans/libraryfloor${props.floorName.replace('Floor ', '')}.svg`}
          alt={`${props.floorName} floor plan`}
        />
        <svg
          ref={svgRef}
          className={`map-overlay ${props.editMode ? 'map-overlay-edit' : ''}`}
          viewBox="0 0 550 360"
          role="presentation"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
        >
        {props.regions.map((region) => (
          <polygon
            key={region.id}
            data-region-id={region.id}
            points={polygonPoints(region)}
            className={`region-shape ${props.selectedRegion === region.id ? 'region-selected' : ''}`}
          />
        ))}
        {props.furniture.map((item) => {
          const type = props.types.find((candidate) => candidate.ftype === item.typeId);
          const occupiedSeats = item.seats.filter((seat) => seat.occupied).length;

          return (
            <g
              key={item.id}
              className={`furniture-marker ${props.selectedFurnitureIds.includes(item.id) ? 'marker-selected' : ''} ${props.activeFurnitureId === item.id ? 'marker-detail-active' : ''} ${props.highlightedFurnitureTypeId === item.typeId ? 'marker-type-highlighted' : ''}`}
              transform={`translate(${item.x + (dragDelta && props.selectedFurnitureIds.includes(item.id) ? dragDelta.x : 0)} ${360 - item.y - (dragDelta && props.selectedFurnitureIds.includes(item.id) ? dragDelta.y : 0)})`}
              onPointerDown={(event) => beginGesture(
                event,
                props.editMode && props.selectedFurnitureIds.includes(item.id) ? 'move' : 'marker',
                item.id,
              )}
            >
              {props.highlightedFurnitureTypeId === item.typeId && <circle className="marker-type-halo" r="15" />}
              {props.activeFurnitureId === item.id && <circle className="marker-detail-halo" r="14" />}
              <circle r="10" />
              <text y="3.5" textAnchor="middle">{occupiedSeats}</text>
              <title>
                {type?.name ?? 'Furniture'} · {occupiedSeats}/{item.seats.length} occupied
              </title>
            </g>
          );
        })}
        {props.editMode && (
          <g
            className="map-edit-hint"
            role="button"
            tabIndex={0}
            aria-label={`Turn furniture add mode ${props.addMode ? 'off' : 'on'}`}
            aria-pressed={props.addMode ?? false}
            onClick={(event) => {
              event.stopPropagation();
              props.onAddModeToggle?.();
            }}
            onKeyDown={handleAddModeKeyDown}
          >
            <circle cx="24" cy="24" r="15" />
            <text x="24" y="30" textAnchor="middle">+</text>
          </g>
        )}
        {selectionBox && (
          <rect
            className="selection-box"
            x={selectionBox.x}
            y={selectionBox.y}
            width={selectionBox.width}
            height={selectionBox.height}
          />
        )}
        </svg>
      </div>
      <div className="map-caption">
        <span><i className="legend-region" /> Survey area</span>
        <span><i className="legend-furniture" /> Furniture</span>
      </div>
    </div>
  );
}
