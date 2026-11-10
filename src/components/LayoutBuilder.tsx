
import './layoutBuilder.css';
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode, WheelEvent } from 'react';
import { IonButton, IonIcon } from '@ionic/react';
import { saveOutline } from 'ionicons/icons';

import type {
  FurnitureItem,
  FurnitureType,
  Region
} from '../services/spaceUseService';
import { regionContainsFurniture } from '../services/mapGeometry';

import {
  loadEditableLayout,
  publishLayout,
  saveLayoutDraft,
  downloadLayout,
  type LayoutDocument
} from '../services/layoutStore';

type Mode = 'select' | 'draw' | 'furniture' | 'vertices';
type Point = { x: number; y: number };
type View = { x: number; y: number; w: number; h: number };

const FULL_VIEW: View = { x: 0, y: 0, w: 550, h: 360 };
const MIN_VIEW_WIDTH = 110;

type Props = {
  floorName: string;
  initialRegions: Region[];
  initialFurniture: FurnitureItem[];
  furnitureTypes: FurnitureType[];
  floorSelector: ReactNode;
  onBack: () => void;
  onPublished?: (layout: LayoutDocument) => void;
};

const clone = <T,>(value: T): T => structuredClone(value);
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const makeId = () => crypto.randomUUID();

export default function LayoutBuilder({
  floorName,
  initialRegions,
  initialFurniture,
  furnitureTypes,
  floorSelector,
  onBack,
  onPublished
}: Props) {
  const [doc, setDoc] = useState<LayoutDocument>(() =>
    loadEditableLayout(floorName, initialRegions, initialFurniture)
  );

  const [mode, setMode] = useState<Mode>('select');
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const [selectedFurnitureIds, setSelectedFurnitureIds] = useState<string[]>([]);
  const [hoveredFurnitureId, setHoveredFurnitureId] = useState<string | null>(null);
  const [focusedFurnitureId, setFocusedFurnitureId] = useState<string | null>(null);
  const [typeId, setTypeId] = useState(furnitureTypes[0]?.ftype ?? 1);
  const [points, setPoints] = useState<Point[]>([]);
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<View>(FULL_VIEW);
  const [selectionBox, setSelectionBox] = useState<View | null>(null);

  const [undo, setUndo] = useState<LayoutDocument[]>([]);
  const [redo, setRedo] = useState<LayoutDocument[]>([]);

  const svgRef = useRef<SVGSVGElement>(null);
  const selectionGestureRef = useRef<{
    pointerId: number;
    start: Point;
    startClient: Point;
    initialFurnitureId?: string;
    initialRegionId?: string;
    active: boolean;
  } | null>(null);
  const selectionHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dragRef = useRef<null | {
    kind: 'furniture' | 'vertex';
    id: string;
    furnitureIds?: string[];
    index?: number;
    original: LayoutDocument;
    start: Point;
    moved: boolean;
  }>(null);

  useEffect(() => {
    setDoc(loadEditableLayout(floorName, initialRegions, initialFurniture));
    setUndo([]);
    setRedo([]);
    setPoints([]);
    setSelectedRegion(null);
    setSelectedFurnitureIds([]);
    setHoveredFurnitureId(null);
    setFocusedFurnitureId(null);
    setMode('select');
    setView(FULL_VIEW);
    setSelectionBox(null);
    selectionGestureRef.current = null;
    if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
    selectionHoldTimerRef.current = null;
  }, [floorName]);

  function commit(next: LayoutDocument) {
    setUndo(history => [...history.slice(-49), clone(doc)]);
    setRedo([]);
    setDoc(next);
  }

  function goBack() {
    if (!undo.length) return;
    setRedo(history => [...history, clone(doc)]);
    setDoc(undo[undo.length - 1]);
    setUndo(history => history.slice(0, -1));
  }

  function goForward() {
    if (!redo.length) return;
    setUndo(history => [...history, clone(doc)]);
    setDoc(redo[redo.length - 1]);
    setRedo(history => history.slice(0, -1));
  }

  // Convert screen coordinates to the original floor coordinate system.
  function svgPoint(clientX: number, clientY: number): Point {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };

    const p = new DOMPoint(clientX, clientY)
      .matrixTransform(matrix.inverse());

    return {
      x: p.x,
      y: p.y
    };
  }

  function point(e: PointerEvent<SVGElement>): Point {
    const p = svgPoint(e.clientX, e.clientY);
    return {
      x: clamp(p.x, 0, 550),
      y: clamp(360 - p.y, 0, 360)
    };
  }

  function zoom(factor: number, anchor: Point) {
    setView(old => {
      const w = clamp(old.w / factor, MIN_VIEW_WIDTH, FULL_VIEW.w);
      const ratio = w / old.w;
      const h = w * FULL_VIEW.h / FULL_VIEW.w;

      return {
        x: clamp(anchor.x - (anchor.x - old.x) * ratio, 0, FULL_VIEW.w - w),
        y: clamp(anchor.y - (anchor.y - old.y) * ratio, 0, FULL_VIEW.h - h),
        w,
        h
      };
    });
  }

  function focusRegion(region: Region, width: number) {
    const center = region.points.reduce(
      (total, p) => ({
        x: total.x + p.x / region.points.length,
        y: total.y + (360 - p.y) / region.points.length
      }),
      { x: 0, y: 0 }
    );

    const w = clamp(width, MIN_VIEW_WIDTH, FULL_VIEW.w);
    const h = w * FULL_VIEW.h / FULL_VIEW.w;

    setView({
      x: clamp(center.x - w / 2, 0, FULL_VIEW.w - w),
      y: clamp(center.y - h / 2, 0, FULL_VIEW.h - h),
      w,
      h
    });
  }

  function fitRegion(region: Region) {
    const xs = region.points.map(p => p.x);
    const ys = region.points.map(p => 360 - p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const width = Math.max(
      (maxX - minX) * 1.35,
      (maxY - minY) * 1.35 * FULL_VIEW.w / FULL_VIEW.h,
      MIN_VIEW_WIDTH
    );

    focusRegion(region, width);
  }

  function zoomIn() {
    const region = doc.regions.find(item => item.id === selectedRegion);
    if (!region) {
      zoom(1.3, {
        x: view.x + view.w / 2,
        y: view.y + view.h / 2
      });
      return;
    }

    focusRegion(region, view.w / 1.3);
  }

  function handleWheel(e: WheelEvent<SVGSVGElement>) {
    e.preventDefault();
    zoom(Math.exp(-e.deltaY * 0.0012), svgPoint(e.clientX, e.clientY));
  }

  function finishArea() {
    if (points.length < 3) {
      setNotice('Draw at least three corners.');
      return;
    }

    const name = window.prompt(
      'Name this area',
      `New area ${doc.regions.length + 1}`
    )?.trim();

    if (!name) return;

    const id = makeId();

    const region: Region = {
      id,
      name,
      room: name,
      points: clone(points)
    };

    commit({
      ...doc,
      regions: [...doc.regions, region]
    });

    setPoints([]);
    setSelectedRegion(id);
    setSelectedFurnitureIds([]);
    setMode('select');
    setNotice(`Area "${name}" created.`);
  }

  function addFurniture(p: Point) {
    const type = furnitureTypes.find(t => t.ftype === typeId);
    if (!type) return;

    const item: FurnitureItem = {
      id: makeId(),
      x: Math.round(p.x),
      y: Math.round(p.y),
      typeId,
      seats: Array.from({ length: type.seats }, () => ({
        occupied: false,
        activity: []
      })),
      whiteboard: []
    };

    commit({
      ...doc,
      furniture: [...doc.furniture, item]
    });

    setSelectedFurnitureIds([item.id]);
    setSelectedRegion(null);
    setNotice(`${type.name} added.`);
  }

  function beginSelectionGesture(
    e: PointerEvent<SVGElement>,
    initialFurnitureId?: string,
    initialRegionId?: string
  ) {
    if (mode !== 'select' && mode !== 'vertices') return;

    const start = svgPoint(e.clientX, e.clientY);
    selectionGestureRef.current = {
      pointerId: e.pointerId,
      start,
      startClient: { x: e.clientX, y: e.clientY },
      initialFurnitureId,
      initialRegionId,
      active: false
    };
    svgRef.current?.setPointerCapture(e.pointerId);
    if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
    selectionHoldTimerRef.current = setTimeout(() => {
      const gesture = selectionGestureRef.current;
      if (gesture?.pointerId !== e.pointerId) return;
      gesture.active = true;
      setSelectionBox({ x: gesture.start.x, y: gesture.start.y, w: 0, h: 0 });
    }, 450);
  }

  function handleSurfacePointerDown(e: PointerEvent<SVGSVGElement>) {
    if (dragRef.current) return;

    const target = e.target as Element;

    const isFurniture = Boolean(
      target.closest('[data-object="furniture"]')
    );

    const isRegion = Boolean(
      target.closest('[data-object="region"]')
    );

    const p = point(e);

    if (mode === 'draw') {
      setPoints(prev => [...prev, p]);
      return;
    }

    if (mode === 'furniture') {
      if (!isFurniture) addFurniture(p);
      return;
    }

    if (!isFurniture) {
      beginSelectionGesture(e);
    }

    if (!isFurniture && !isRegion && mode !== 'select' && mode !== 'vertices') {
      setSelectedFurnitureIds([]);
      setSelectedRegion(null);
    }
  }

  function startDrag(
    e: PointerEvent<SVGElement>,
    kind: 'furniture' | 'vertex',
    id: string,
    index?: number
  ) {
    if (mode !== 'select' && mode !== 'vertices') return;

    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);

    const selectedGroup = kind === 'furniture' && selectedFurnitureIds.includes(id)
      ? selectedFurnitureIds
      : kind === 'furniture' ? [id] : undefined;

    dragRef.current = {
      kind,
      id,
      furnitureIds: selectedGroup,
      index,
      original: clone(doc),
      start: point(e),
      moved: false
    };

    if (kind === 'furniture') {
      beginSelectionGesture(e, id);
      setSelectedRegion(null);
    } else {
      setSelectedRegion(id);
      setSelectedFurnitureIds([]);
    }
  }

  function handlePointerMove(e: PointerEvent<SVGSVGElement>) {
    const selectionGesture = selectionGestureRef.current;
    if (selectionGesture?.pointerId === e.pointerId) {
      const current = svgPoint(e.clientX, e.clientY);
      const distance = Math.hypot(
        e.clientX - selectionGesture.startClient.x,
        e.clientY - selectionGesture.startClient.y
      );

      if (!selectionGesture.active && distance > 3) {
        selectionGestureRef.current = null;
        if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
        selectionHoldTimerRef.current = null;
        setSelectionBox(null);

        if (selectionGesture.initialFurnitureId) {
          // A quick drag on furniture moves it; holding first starts box selection.
        } else {
          return;
        }
      }

      if (selectionGesture.active) {
        setSelectionBox({
          x: Math.min(current.x, selectionGesture.start.x),
          y: Math.min(current.y, selectionGesture.start.y),
          w: Math.abs(current.x - selectionGesture.start.x),
          h: Math.abs(current.y - selectionGesture.start.y)
        });
        return;
      }
    }

    const drag = dragRef.current;
    if (!drag) return;

    const p = point(e);
    const dx = p.x - drag.start.x;
    const dy = p.y - drag.start.y;

    if (Math.hypot(dx, dy) > 0.5) {
      drag.moved = true;
    }

    if (drag.kind === 'furniture') {
      setDoc({
        ...drag.original,
        furniture: drag.original.furniture.map(f =>
          drag.furnitureIds?.includes(f.id)
            ? {
                ...f,
                x: clamp(f.x + dx, 0, 550),
                y: clamp(f.y + dy, 0, 360)
              }
            : f
        )
      });
    } else {
      setDoc({
        ...drag.original,
        regions: drag.original.regions.map(r =>
          r.id === drag.id
            ? {
                ...r,
                points: r.points.map((v, i) =>
                  i === drag.index
                    ? {
                        x: clamp(v.x + dx, 0, 550),
                        y: clamp(v.y + dy, 0, 360)
                      }
                    : v
                )
              }
            : r
        )
      });
    }
  }

  function endDrag(e: PointerEvent<SVGSVGElement>) {
    const selectionGesture = selectionGestureRef.current;
    if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
    selectionHoldTimerRef.current = null;

    if (selectionGesture?.pointerId === e.pointerId) {
      selectionGestureRef.current = null;
      setSelectionBox(null);

      if (selectionGesture.active) {
        const end = svgPoint(e.clientX, e.clientY);
        const x1 = Math.min(end.x, selectionGesture.start.x);
        const x2 = Math.max(end.x, selectionGesture.start.x);
        const y1 = Math.min(end.y, selectionGesture.start.y);
        const y2 = Math.max(end.y, selectionGesture.start.y);
        const ids = doc.furniture
          .filter(item =>
            item.x >= x1 &&
            item.x <= x2 &&
            360 - item.y >= y1 &&
            360 - item.y <= y2
          )
          .map(item => item.id);
        if (selectionGesture.initialFurnitureId) {
          ids.push(selectionGesture.initialFurnitureId);
        }
        setSelectedFurnitureIds([...new Set(ids)]);
        setSelectedRegion(null);
        dragRef.current = null;
        return;
      }

      if (selectionGesture.initialFurnitureId) {
        const sameSingleSelection = selectedFurnitureIds.length === 1
          && selectedFurnitureIds[0] === selectionGesture.initialFurnitureId;
        setSelectedFurnitureIds(
          sameSingleSelection ? [] : [selectionGesture.initialFurnitureId]
        );
        setSelectedRegion(null);
      } else if (!selectionGesture.initialRegionId) {
        setSelectedFurnitureIds([]);
        setSelectedRegion(null);
        setView(FULL_VIEW);
      }
      dragRef.current = null;
      return;
    }

    const drag = dragRef.current;

    if (drag?.moved) {
      setUndo(history => [
        ...history.slice(-49),
        drag.original
      ]);
      setRedo([]);
      if (drag.kind === 'furniture') {
        setSelectedFurnitureIds(drag.furnitureIds ?? [drag.id]);
        setSelectedRegion(null);
      }
    } else if (drag?.kind === 'furniture') {
      const id = drag.id;
      const sameSingleSelection = selectedFurnitureIds.length === 1
        && selectedFurnitureIds[0] === id;
      setSelectedFurnitureIds(sameSingleSelection ? [] : [id]);
    }

    dragRef.current = null;
  }

  function cancelPointer(e: PointerEvent<SVGSVGElement>) {
    if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
    selectionHoldTimerRef.current = null;

    if (selectionGestureRef.current?.pointerId === e.pointerId) {
      selectionGestureRef.current = null;
      setSelectionBox(null);
    }

    if (dragRef.current?.moved) {
      setDoc(dragRef.current.original);
    }
    dragRef.current = null;
  }

  function renameRegion() {
    const region = doc.regions.find(r => r.id === selectedRegion);
    if (!region) return;

    const name = window.prompt('Area name', region.name)?.trim();

    if (name) {
      commit({
        ...doc,
        regions: doc.regions.map(r =>
          r.id === region.id
            ? { ...r, name, room: name }
            : r
        )
      });
      setNotice('Area renamed.');
    }
  }

  function deleteSelected() {
    if (selectedFurnitureIds.length) {
      commit({
        ...doc,
        furniture: doc.furniture.filter(f => !selectedFurnitureIds.includes(f.id))
      });
      setSelectedFurnitureIds([]);
      return;
    }

    if (selectedRegion) {
      if (!window.confirm(
        'Delete this area? Furniture will remain on the floor.'
      )) return;

      commit({
        ...doc,
        regions: doc.regions.filter(r => r.id !== selectedRegion)
      });
      setSelectedRegion(null);
    }
  }

  function deleteFurnitureItem(id: string) {
    commit({
      ...doc,
      furniture: doc.furniture.filter(item => item.id !== id)
    });
    setSelectedFurnitureIds(ids => ids.filter(selectedId => selectedId !== id));
    setHoveredFurnitureId(current => current === id ? null : current);
    setFocusedFurnitureId(current => current === id ? null : current);
  }

  function saveDraft() {
    try {
      setDoc(saveLayoutDraft(doc));
      setNotice('Draft saved on this device.');
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : 'Could not save layout.'
      );
    }
  }

  function publish() {
    if (!window.confirm(
      'Publish this as the default layout for new surveys on this floor?'
    )) return;

    try {
      const published = publishLayout(doc);
      setDoc(published);
      setNotice(`Published layout version ${published.version}.`);
      onPublished?.(published);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : 'Could not publish layout.'
      );
    }
  }

  const selectedArea = doc.regions.find(r => r.id === selectedRegion);
  const selectedAreaFurnitureCount = selectedArea
    ? doc.furniture.filter(item =>
        regionContainsFurniture(selectedArea, item)
      ).length
    : 0;
  const selectedFurnitureItems = selectedFurnitureIds
    .map(id => doc.furniture.find(item => item.id === id))
    .filter((item): item is FurnitureItem => Boolean(item));
  const highlightedFurnitureId = hoveredFurnitureId ?? focusedFurnitureId;
  const zoomLevel = FULL_VIEW.w / view.w;

  return (
    <>
      <div className="page-heading compact stage2-page-heading">
        <div>
          <button className="back-link" type="button" onClick={onBack}>
            ← Back to overview
          </button>
          <div className="eyebrow">SPACE PLANNING</div>
          <h1>Layout Builder</h1>
          <p>Draw areas, arrange furniture, and publish a default floor layout.</p>
        </div>
        <div className="heading-actions">
          <IonButton fill="outline" onClick={saveDraft}>
            <IonIcon slot="start" icon={saveOutline} /> Save draft
          </IonButton>
        </div>
      </div>

      <section className="stage2-editor">
      <div className="stage2-body">
        <div className="stage2-map-column">
          <div className="map-toolbar stage2-floorbar">
            <div>
              <strong>Floor plan</strong>
              <span className="live-tag"><i /> Layout editor</span>
            </div>
            {floorSelector}
          </div>

          <div className="stage2-toolbar">
            {(['select', 'draw', 'furniture', 'vertices'] as const).map(m => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => {
                  setMode(m);
                  setPoints([]);
                }}
              >
                {{
                  select: 'Select / Move',
                  draw: 'Draw Area',
                  furniture: 'Place Furniture',
                  vertices: 'Edit Vertices'
                }[m]}
              </button>
            ))}

            <button disabled={!undo.length} onClick={goBack}>Undo</button>
            <button disabled={!redo.length} onClick={goForward}>Redo</button>
          </div>

        <div className="stage2-map-wrap">
          <svg
            ref={svgRef}
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            onWheel={handleWheel}
            onPointerDown={handleSurfacePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={cancelPointer}
          >
            <image
              href={`/assets/floorplans/libraryfloor${floorName.replace('Floor ', '')}.svg`}
              width="550"
              height="360"
              preserveAspectRatio="none"
              pointerEvents="none"
            />

            {doc.regions.map(region => (
              <polygon
                key={region.id}
                data-object="region"
                points={region.points
                  .map(p => `${p.x},${360 - p.y}`)
                  .join(' ')}
                className={
                  selectedRegion === region.id
                    ? 'stage2-region selected'
                    : 'stage2-region'
                }
                onPointerDown={e => {
                  if (mode === 'select' || mode === 'vertices') {
                    e.stopPropagation();
                    beginSelectionGesture(e, undefined, region.id);
                    const shouldFitRegion =
                      view.w === FULL_VIEW.w || selectedRegion !== region.id;
                    setSelectedRegion(region.id);
                    setSelectedFurnitureIds([]);
                    if (shouldFitRegion) fitRegion(region);
                  }
                }}
              />
            ))}

            {doc.furniture.map(item => (
              <g
                key={item.id}
                data-object="furniture"
                transform={`translate(${item.x} ${360 - item.y})`}
                onPointerDown={e =>
                  startDrag(e, 'furniture', item.id)
                }
                className={`stage2-furniture ${
                  selectedFurnitureIds.includes(item.id) ? 'selected' : ''
                }`}
              >
                {highlightedFurnitureId === item.id && (
                  <circle
                    className="stage2-item-highlight"
                    r={16 / zoomLevel}
                    strokeWidth={3 / zoomLevel}
                  />
                )}
                {selectedFurnitureIds.includes(item.id) && (
                  <circle
                    className="stage2-selection-halo"
                    r={13 / zoomLevel}
                    fill="none"
                    stroke="#176b5e"
                    strokeWidth={2 / zoomLevel}
                  />
                )}
                <g
                  className={`furniture-marker ${
                    selectedFurnitureIds.includes(item.id) ? 'marker-selected' : ''
                  }`}
                >
                  <circle r={10 / zoomLevel} />
                  <text
                    y={0}
                    dominantBaseline="central"
                    textAnchor="middle"
                    style={{ fontSize: `${9 / zoomLevel}px` }}
                  >
                    {item.seats.length}
                  </text>
                </g>
              </g>
            ))}

            {mode === 'vertices' &&
              doc.regions
                .filter(r => r.id === selectedRegion)
                .flatMap(region =>
                  region.points.map((p, index) => (
                    <circle
                      key={`${region.id}-${index}`}
                      data-object="vertex"
                      cx={p.x}
                      cy={360 - p.y}
                      r="5"
                      fill="white"
                      stroke="#176b5e"
                      strokeWidth="2"
                      onPointerDown={e =>
                        startDrag(e, 'vertex', region.id, index)
                      }
                    />
                  ))
                )}

            {points.length > 0 && (
              <polyline
                points={points
                  .map(p => `${p.x},${360 - p.y}`)
                  .join(' ')}
                fill="none"
                stroke="#176b5e"
                strokeWidth="2"
                strokeDasharray="5 3"
                pointerEvents="none"
              />
            )}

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

          <div className="map-zoom-controls stage2-zoom-controls" aria-label="Map zoom controls">
            <button
              type="button"
              aria-label="Zoom in"
              onClick={zoomIn}
            >
              +
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => zoom(1 / 1.3, {
                x: view.x + view.w / 2,
                y: view.y + view.h / 2
              })}
            >
              −
            </button>
            <button
              type="button"
              aria-label="Reset zoom"
              onClick={() => setView(FULL_VIEW)}
            >
              Fit
            </button>
          </div>

          {mode === 'draw' && (
            <div className="stage2-draw-actions">
              <span>{points.length} corners · Click to add points</span>
              <button disabled={points.length < 3} onClick={finishArea}>
                Finish area
              </button>
              <button onClick={() => setPoints([])}>Cancel</button>
            </div>
          )}
        </div>
        </div>

        <aside className="stage2-sidebar">
          <details className="stage2-help">
            <summary>Need help?</summary>
            <ul>
              <li><strong>Select / Move:</strong> Click an area or furniture. Drag furniture to move it; click blank map to clear selection and fit the floor.</li>
              <li><strong>Multi-select:</strong> Press and hold, then drag across furniture. Drag a selected group to move it together.</li>
              <li><strong>Draw Area:</strong> Click to add at least 3 corners, then choose Finish area.</li>
              <li><strong>Place Furniture:</strong> Choose a type, then click the map to add it.</li>
              <li><strong>Edit Vertices:</strong> Select an area, then drag its corner points to reshape it.</li>
              <li><strong>Zoom:</strong> Use the mouse wheel or + / −; choose Fit to show the whole floor.</li>
              <li><strong>Undo / Redo:</strong> Reverse or restore your latest layout edits.</li>
              <li><strong>Save / Publish:</strong> Save a local draft, publish as the default for new surveys, or export the layout as JSON.</li>
            </ul>
          </details>

          <div className="stage2-sidebar-content">
          {mode === 'furniture' && (
            <label>
              Furniture type
              <select
                value={typeId}
                onChange={e => setTypeId(Number(e.target.value))}
              >
                {furnitureTypes.map(type => (
                  <option key={type.ftype} value={type.ftype}>
                    {type.name} · {type.seats} seats
                  </option>
                ))}
              </select>
            </label>
          )}

          {selectedArea && (
            <>
              <p><strong>Area:</strong> {selectedArea.name}</p>
              <p><strong>Furniture in area:</strong> {selectedAreaFurnitureCount}</p>
              <button onClick={renameRegion}>Rename area</button>
            </>
          )}

          {selectedFurnitureItems.length > 0 && (
            <section className="stage2-selected-furniture">
              <h3>Furniture</h3>
              <div className="stage2-furniture-list" role="list" aria-label="Selected furniture">
                {selectedFurnitureItems.map(item => (
                  <div className="stage2-furniture-row" role="listitem" key={item.id}>
                    <div className="stage2-furniture-info">
                      <button
                        type="button"
                        className="stage2-item-name"
                        title={furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'Furniture'}
                        onMouseEnter={() => setHoveredFurnitureId(item.id)}
                        onMouseLeave={() => setHoveredFurnitureId(null)}
                        onFocus={() => setFocusedFurnitureId(item.id)}
                        onBlur={() => setFocusedFurnitureId(null)}
                      >
                        {furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'Furniture'}
                      </button>
                      <span className="stage2-item-seats">
                        <span className="stage2-item-seats-label">Seats</span>
                        {item.seats.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="stage2-item-delete"
                      aria-label={`Delete ${furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'furniture'}`}
                      title="Delete item"
                      onClick={() => deleteFurnitureItem(item.id)}
                    >
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                        <path d="M4 6h12M8 6V4h4v2m-7 0 .7 10h8.6L15 6m-5 3v4m3-4v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(selectedFurnitureIds.length > 0 || selectedRegion) && (
            <button className="stage2-danger" onClick={deleteSelected}>
              Delete selected{selectedFurnitureIds.length > 1
                ? ` (${selectedFurnitureIds.length})`
                : ''}
            </button>
          )}

          {notice && <p role="status">{notice}</p>}
          </div>

          <div className="stage2-save">
            <button className="stage2-publish" onClick={publish}>Publish default layout</button>
            <button onClick={() => downloadLayout(doc)}>Export JSON</button>
          </div>
        </aside>
      </div>

      <footer className="stage2-summary" aria-label="Layout summary">
        <span>
          <i className="stage2-summary-area" />
          Space areas <strong>{doc.regions.length}</strong>
        </span>
        <span>
          <i className="stage2-summary-furniture" />
          Furniture <strong>{doc.furniture.length}</strong>
        </span>
      </footer>
      </section>
    </>
  );
}
