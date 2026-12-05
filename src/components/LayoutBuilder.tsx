
import './layoutBuilder.css';
import PageToolbar from './PageToolbar';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, PointerEvent, ReactNode } from 'react';
import { IonButton, IonIcon } from '@ionic/react';
import { saveOutline } from 'ionicons/icons';

import type {
  FurnitureItem,
  FurnitureType,
  Region
} from '../services/spaceUseService';
import { rotateFurnitureItem } from '../services/spaceUseService';
import { regionContainsFurniture } from '../services/mapGeometry';
import FurnitureGlyph, {
  getFurnitureGlyphBounds,
  getFurnitureLabelColor
} from './FurnitureGlyph';
import { createId } from '../services/createId';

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
type AreaNameRequest =
  | { kind: 'create'; points: Point[] }
  | { kind: 'rename'; regionId: string };

const FULL_VIEW: View = { x: 0, y: 0, w: 550, h: 360 };
const MIN_VIEW_WIDTH = 110;
const CLOSE_AREA_TOLERANCE_PX = 14;

type Props = {
  buildingId: string;
  buildingName: string;
  floorStableId: string;
  floorName: string;
  floorPlanSrc?: string;
  initialRegions: Region[];
  initialFurniture: FurnitureItem[];
  furnitureTypes: FurnitureType[];
  floorSelector: ReactNode;
  onDirtyChange: (dirty: boolean) => void;
  onBack: () => void;
  onPublished?: (layout: LayoutDocument) => void;
};

const clone = <T,>(value: T): T => structuredClone(value);
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const makeId = createId;

export default function LayoutBuilder({
  buildingId,
  buildingName,
  floorStableId,
  floorName,
  floorPlanSrc,
  initialRegions,
  initialFurniture,
  furnitureTypes,
  floorSelector,
  onDirtyChange,
  onBack,
  onPublished
}: Props) {
  const [doc, setDoc] = useState<LayoutDocument>(() =>
    loadEditableLayout(floorName, initialRegions, initialFurniture, {
      buildingId,
      buildingName,
      floorStableId
    })
  );
  const savedDocRef = useRef(JSON.stringify(doc));

  const [mode, setMode] = useState<Mode>('select');
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const [selectedFurnitureIds, setSelectedFurnitureIds] = useState<string[]>([]);
  const [hoveredFurnitureId, setHoveredFurnitureId] = useState<string | null>(null);
  const [focusedFurnitureId, setFocusedFurnitureId] = useState<string | null>(null);
  const [typeId, setTypeId] = useState(
    furnitureTypes.find(type => type.isActive !== false)?.ftype ?? 0
  );
  const [points, setPoints] = useState<Point[]>([]);
  const [areaNameRequest, setAreaNameRequest] = useState<AreaNameRequest | null>(null);
  const [areaName, setAreaName] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<View>(FULL_VIEW);
  const [selectionBox, setSelectionBox] = useState<View | null>(null);

  const [undo, setUndo] = useState<LayoutDocument[]>([]);
  const [redo, setRedo] = useState<LayoutDocument[]>([]);

  const svgRef = useRef<SVGSVGElement>(null);
  const areaNameDialogRef = useRef<HTMLDialogElement>(null);
  const areaNameInputRef = useRef<HTMLInputElement>(null);
  const selectionGestureRef = useRef<{
    pointerId: number;
    start: Point;
    startClient: Point;
    originView: View;
    initialFurnitureId?: string;
    initialRegionId?: string;
    active: boolean;
    panning: boolean;
  } | null>(null);
  const selectionHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchesRef = useRef(new Map<number, Point>());
  const pinchRef = useRef<null | {
    distance: number;
    view: View;
    anchor: Point;
  }>(null);
  const touchStartSnapshotRef = useRef<null | {
    doc: LayoutDocument;
    points: Point[];
    selectedRegion: string | null;
    selectedFurnitureIds: string[];
    undo: LayoutDocument[];
    redo: LayoutDocument[];
    notice: string;
  }>(null);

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
    const loaded = loadEditableLayout(floorName, initialRegions, initialFurniture, {
      buildingId,
      buildingName,
      floorStableId
    });
    savedDocRef.current = JSON.stringify(loaded);
    setDoc(loaded);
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
    touchesRef.current.clear();
    pinchRef.current = null;
    touchStartSnapshotRef.current = null;
    if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
    selectionHoldTimerRef.current = null;
  }, [buildingId, buildingName, floorName, floorStableId]);

  useEffect(() => {
    onDirtyChange(JSON.stringify(doc) !== savedDocRef.current);
  }, [doc, onDirtyChange]);

  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  useEffect(() => {
    const dialog = areaNameDialogRef.current;
    if (!dialog) return;

    if (areaNameRequest && !dialog.open) {
      dialog.showModal();
      areaNameInputRef.current?.focus();
      areaNameInputRef.current?.select();
    } else if (!areaNameRequest && dialog.open) {
      dialog.close();
    }
  }, [areaNameRequest]);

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

  function svgPointInView(clientX: number, clientY: number, sourceView: View): Point {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds) return { x: sourceView.x, y: sourceView.y };

    return {
      x: sourceView.x + (clientX - bounds.left) * sourceView.w / bounds.width,
      y: sourceView.y + (clientY - bounds.top) * sourceView.h / bounds.height
    };
  }

  function zoom(factor: number, anchor: Point, sourceView?: View) {
    setView(old => {
      const base = sourceView ?? old;
      const w = clamp(base.w / factor, MIN_VIEW_WIDTH, FULL_VIEW.w);
      const ratio = w / base.w;
      const h = w * FULL_VIEW.h / FULL_VIEW.w;

      return {
        x: clamp(anchor.x - (anchor.x - base.x) * ratio, 0, FULL_VIEW.w - w),
        y: clamp(anchor.y - (anchor.y - base.y) * ratio, 0, FULL_VIEW.h - h),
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

  function finishArea() {
    if (points.length < 3) {
      setNotice('Draw at least three corners.');
      return;
    }

    setAreaName(`New area ${doc.regions.length + 1}`);
    setAreaNameRequest({ kind: 'create', points: clone(points) });
  }

  function createArea(name: string, areaPoints: Point[]) {
    const id = makeId();

    const region: Region = {
      id,
      name,
      room: name,
      points: clone(areaPoints)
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

  function closeAreaNameDialog() {
    setAreaNameRequest(null);
    setAreaName('');
  }

  function submitAreaName(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = areaName.trim();
    if (!name) {
      if (areaNameRequest?.kind === 'create') {
        setNotice('Enter a name to create the area. You can continue drawing or cancel the shape.');
      }
      closeAreaNameDialog();
      return;
    }

    if (areaNameRequest?.kind === 'create') {
      createArea(name, areaNameRequest.points);
    } else if (areaNameRequest?.kind === 'rename') {
      commit({
        ...doc,
        regions: doc.regions.map(region =>
          region.id === areaNameRequest.regionId
            ? { ...region, name, room: name }
            : region
        )
      });
      setNotice('Area renamed.');
    }

    closeAreaNameDialog();
  }

  function handlePointerDownCapture(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType !== 'touch') return;

    if (touchesRef.current.size === 0) {
      touchStartSnapshotRef.current = {
        doc,
        points,
        selectedRegion,
        selectedFurnitureIds,
        undo,
        redo,
        notice
      };
    }

    touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
    if (touchesRef.current.size < 2) return;

    e.preventDefault();
    e.stopPropagation();

    if (pinchRef.current) return;

    const snapshot = touchStartSnapshotRef.current;
    if (snapshot) {
      setDoc(snapshot.doc);
      setPoints(snapshot.points);
      setSelectedRegion(snapshot.selectedRegion);
      setSelectedFurnitureIds(snapshot.selectedFurnitureIds);
      setUndo(snapshot.undo);
      setRedo(snapshot.redo);
      setNotice(snapshot.notice);
    }

    if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
    selectionHoldTimerRef.current = null;
    selectionGestureRef.current = null;
    dragRef.current = null;
    setSelectionBox(null);

    const [a, b] = [...touchesRef.current.values()];
    const centerX = (a.x + b.x) / 2;
    const centerY = (a.y + b.y) / 2;
    pinchRef.current = {
      distance: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1),
      view: { ...view },
      anchor: svgPointInView(centerX, centerY, view)
    };
  }

  function handlePointerMoveCapture(e: PointerEvent<SVGSVGElement>) {
    if (!touchesRef.current.has(e.pointerId)) return;

    touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pinch = pinchRef.current;
    if (!pinch) return;

    e.preventDefault();
    e.stopPropagation();
    if (touchesRef.current.size < 2) return;

    const [a, b] = [...touchesRef.current.values()];
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds) return;

    const scale = Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance;
    const w = clamp(pinch.view.w / scale, MIN_VIEW_WIDTH, FULL_VIEW.w);
    const h = w * FULL_VIEW.h / FULL_VIEW.w;
    const centerX = (a.x + b.x) / 2;
    const centerY = (a.y + b.y) / 2;

    setView({
      x: clamp(
        pinch.anchor.x - (centerX - bounds.left) * w / bounds.width,
        0,
        FULL_VIEW.w - w
      ),
      y: clamp(
        pinch.anchor.y - (centerY - bounds.top) * h / bounds.height,
        0,
        FULL_VIEW.h - h
      ),
      w,
      h
    });
  }

  function handlePointerUpCapture(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType !== 'touch' || !touchesRef.current.has(e.pointerId)) return;

    touchesRef.current.delete(e.pointerId);
    if (pinchRef.current) {
      e.preventDefault();
      e.stopPropagation();
      if (touchesRef.current.size < 2) {
        pinchRef.current = null;
        touchStartSnapshotRef.current = null;
      }
      return;
    }

    if (touchesRef.current.size === 0) {
      touchStartSnapshotRef.current = null;
    }
  }

  function handlePointerCancelCapture(e: PointerEvent<SVGSVGElement>) {
    if (e.pointerType !== 'touch' || !touchesRef.current.has(e.pointerId)) return;

    touchesRef.current.delete(e.pointerId);
    if (pinchRef.current) {
      e.preventDefault();
      e.stopPropagation();
      pinchRef.current = null;
      touchStartSnapshotRef.current = null;
      return;
    }

    if (touchesRef.current.size === 0) {
      touchStartSnapshotRef.current = null;
    }
  }

  function addFurniture(p: Point) {
    const type = furnitureTypes.find(t => t.ftype === typeId);
    if (!type || type.isActive === false) {
      setNotice('No active furniture types are available. Add one in Furniture / Items.');
      return;
    }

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
      originView: { ...view },
      initialFurnitureId,
      initialRegionId,
      active: false,
      panning: false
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
      const svgWidth = svgRef.current?.clientWidth ?? 0;
      const closeTolerance = svgWidth > 0
        ? CLOSE_AREA_TOLERANCE_PX * view.w / svgWidth
        : 0;
      if (
        points.length >= 3 &&
        closeTolerance > 0 &&
        Math.hypot(p.x - points[0].x, p.y - points[0].y) <= closeTolerance
      ) {
        // SVG polygons close implicitly, so the click closes without adding a duplicate vertex.
        finishArea();
        return;
      }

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

      if (selectionGesture.active) {
        setSelectionBox({
          x: Math.min(current.x, selectionGesture.start.x),
          y: Math.min(current.y, selectionGesture.start.y),
          w: Math.abs(current.x - selectionGesture.start.x),
          h: Math.abs(current.y - selectionGesture.start.y)
        });
        return;
      }

      if (selectionGesture.panning || (distance > 3 && !selectionGesture.initialFurnitureId)) {
        selectionGesture.panning = true;
        if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
        selectionHoldTimerRef.current = null;
        setSelectionBox(null);

        const bounds = svgRef.current?.getBoundingClientRect();
        if (bounds) {
          setView({
            ...selectionGesture.originView,
            x: clamp(
              selectionGesture.originView.x -
                (e.clientX - selectionGesture.startClient.x) *
                selectionGesture.originView.w / bounds.width,
              0,
              FULL_VIEW.w - selectionGesture.originView.w
            ),
            y: clamp(
              selectionGesture.originView.y -
                (e.clientY - selectionGesture.startClient.y) *
                selectionGesture.originView.h / bounds.height,
              0,
              FULL_VIEW.h - selectionGesture.originView.h
            )
          });
        }
        return;
      }

      if (distance > 3) {
        selectionGestureRef.current = null;
        if (selectionHoldTimerRef.current) clearTimeout(selectionHoldTimerRef.current);
        selectionHoldTimerRef.current = null;
        setSelectionBox(null);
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

      if (selectionGesture.panning) {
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
      } else if (selectionGesture.initialRegionId) {
        const region = doc.regions.find(
          item => item.id === selectionGesture.initialRegionId
        );
        if (region) {
          const shouldFitRegion =
            view.w === FULL_VIEW.w || selectedRegion !== region.id;
          setSelectedRegion(region.id);
          setSelectedFurnitureIds([]);
          if (shouldFitRegion) fitRegion(region);
        }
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

    setAreaName(region.name);
    setAreaNameRequest({ kind: 'rename', regionId: region.id });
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

  function rotateFurniture(id: string, degrees: -90 | 90) {
    commit({
      ...doc,
      furniture: doc.furniture.map(item =>
        item.id === id ? rotateFurnitureItem(item, degrees) : item
      )
    });
  }

  async function saveDraft() {
    try {
      const saved = await saveLayoutDraft(doc);
      savedDocRef.current = JSON.stringify(saved);
      setDoc(saved);
      setNotice('Draft saved.');
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : 'Could not save layout.'
      );
    }
  }

  async function publish() {
    if (!window.confirm(
      'Publish this layout for new surveys on this floor?'
    )) return;

    try {
      const published = await publishLayout(doc);
      savedDocRef.current = JSON.stringify(published);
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
  const svgScale = (svgRef.current?.clientWidth || FULL_VIEW.w) / view.w;
  const screenSize = (pixels: number) => pixels / svgScale;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    function handleWheel(e: globalThis.WheelEvent) {
      const bounds = svgRef.current?.getBoundingClientRect();
      if (!bounds) return;

      if (
        e.clientX < bounds.left ||
        e.clientX > bounds.right ||
        e.clientY < bounds.top ||
        e.clientY > bounds.bottom
      ) return;

      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.0012), svgPoint(e.clientX, e.clientY));
    }

    svg.addEventListener('wheel', handleWheel, { passive: false });
    return () => svg.removeEventListener('wheel', handleWheel);
  }, []);

  return (
    <>
      <PageToolbar
        title="Layout Builder"
        selector={floorSelector}
        actions={<>
          <IonButton fill="outline" onClick={saveDraft}>
            <IonIcon slot="start" icon={saveOutline} /> Save draft
          </IonButton>
          <IonButton fill="outline" onClick={onBack}>Back to overview</IonButton>
        </>}
      />

      <section className="stage2-editor">
      <div className="stage2-body">
        <div className="stage2-map-column">
          <div className="map-toolbar stage2-floorbar">
            <div>
              <strong>Floor plan</strong>
              <span className="live-tag"><i /> Layout editor</span>
            </div>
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
            onPointerDownCapture={handlePointerDownCapture}
            onPointerMoveCapture={handlePointerMoveCapture}
            onPointerUpCapture={handlePointerUpCapture}
            onPointerCancelCapture={handlePointerCancelCapture}
            onPointerDown={handleSurfacePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={cancelPointer}
            onPointerLeave={() => setHoveredFurnitureId(null)}
          >
            {floorPlanSrc && (
              <image
                href={floorPlanSrc}
                x="0"
                y="0"
                width="550"
                height="360"
                preserveAspectRatio="xMidYMid meet"
                pointerEvents="none"
              />
            )}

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
                  }
                }}
              />
            ))}

            {doc.furniture.map(item => {
              const type = furnitureTypes.find(candidate => candidate.ftype === item.typeId);
              const selected = selectedFurnitureIds.includes(item.id);
              const isHighlighted =
                mode === 'select'
                && selectedFurnitureIds.length > 1
                && highlightedFurnitureId === item.id;
              const footprint = type
                ? getFurnitureGlyphBounds(type.shape, type.mapIcon)
                : { width: 20, height: 20 };
              const glyphScale =
                20 / Math.max(footprint.width, footprint.height) / zoomLevel;
              return (
                <g
                  key={item.id}
                  data-object="furniture"
                  transform={`translate(${item.x} ${360 - item.y})`}
                  onPointerDown={e =>
                    startDrag(e, 'furniture', item.id)
                  }
                  onPointerEnter={() => setHoveredFurnitureId(item.id)}
                  onPointerLeave={() => setHoveredFurnitureId(current => current === item.id ? null : current)}
                  className={`stage2-furniture ${selected ? 'selected' : ''} ${
                    isHighlighted && type?.mapIcon ? 'map-icon-highlighted' : ''
                  }`}
                >
                  <g transform={`rotate(${item.rotation ?? 0}) scale(${glyphScale})`}>
                    <rect
                      x={-footprint.width / 2}
                      y={-footprint.height / 2}
                      width={footprint.width}
                      height={footprint.height}
                      fill="transparent"
                      pointerEvents="all"
                      aria-hidden="true"
                    />
                    <g
                      className={`furniture-marker ${selected ? 'marker-selected' : ''}`}
                    >
                      {type?.mapIcon || type?.shape
                        ? <FurnitureGlyph
                            shape={type.shape}
                            mapIcon={type.mapIcon}
                            fill={type.color ?? '#ffffff'}
                            stroke={selected ? '#176b5e' : '#418b78'}
                            strokeWidth={2}
                          />
                        : <circle
                            className="furniture-glyph"
                            r={10}
                            fill={type?.color ?? '#ffffff'}
                            stroke={selected ? '#176b5e' : '#418b78'}
                            strokeWidth={2}
                            vectorEffect="non-scaling-stroke"
                          />}
                    </g>
                    {isHighlighted && !type?.mapIcon && (
                      <g className="stage2-item-highlight" pointerEvents="none">
                        {type?.shape
                          ? <FurnitureGlyph
                              shape={type.shape}
                              fill="none"
                              stroke="#e2ae19"
                              strokeWidth={3}
                            />
                          : <circle
                              r={10}
                              fill="none"
                              stroke="#e2ae19"
                              strokeWidth={3}
                            />}
                      </g>
                    )}
                  </g>
                  <text
                    y={0}
                    dominantBaseline="central"
                    textAnchor="middle"
                    style={{
                      fontSize: `${9 / zoomLevel}px`,
                      fill: getFurnitureLabelColor(type?.color)
                    }}
                  >
                    {item.seats.length}
                  </text>
                </g>
              );
            })}

            {mode === 'vertices' &&
              doc.regions
                .filter(r => r.id === selectedRegion)
                .flatMap(region =>
                  region.points.map((p, index) => (
                    <g
                      key={`${region.id}-${index}`}
                      data-object="vertex"
                      className="stage2-vertex-handle"
                      onPointerDown={e =>
                        startDrag(e, 'vertex', region.id, index)
                      }
                    >
                      <circle
                        className="stage2-vertex-hit-area"
                        cx={p.x}
                        cy={360 - p.y}
                        r={screenSize(8)}
                      />
                      <circle
                        className="stage2-vertex-visible"
                        cx={p.x}
                        cy={360 - p.y}
                        r={screenSize(4)}
                        strokeWidth={screenSize(1)}
                      />
                    </g>
                  ))
                )}

            {points.length > 0 && (
              <>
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
                <circle
                  className="stage2-draw-start"
                  cx={points[0].x}
                  cy={360 - points[0].y}
                  r={screenSize(4)}
                  strokeWidth={screenSize(1)}
                  aria-hidden="true"
                />
                <circle
                  className="stage2-draw-start-center"
                  cx={points[0].x}
                  cy={360 - points[0].y}
                  r={screenSize(1.5)}
                  aria-hidden="true"
                />
              </>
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
              <span>{points.length} corners · Click near the start or close the area</span>
              <button type="button" disabled={points.length < 3} onClick={finishArea}>
                Close area
              </button>
              <button type="button" onClick={() => setPoints([])}>Cancel shape</button>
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
              <li><strong>Rotate:</strong> Select furniture and use Rotate left or Rotate right to turn each item by 90 degrees.</li>
              <li><strong>Draw Area:</strong> Click to add at least 3 corners, then click near the starting marker or choose Close area. Name the area to create it; cancel or leave the name blank to continue drawing.</li>
              <li><strong>Place Furniture:</strong> Choose a type, then click the map to add it.</li>
              <li><strong>Edit Vertices:</strong> Select an area, then drag its corner points to reshape it.</li>
              <li><strong>Zoom:</strong> Use the mouse wheel or + / −; choose Fit to show the whole floor.</li>
              <li><strong>Undo / Redo:</strong> Reverse or restore your latest layout edits.</li>
              <li><strong>Save / Publish:</strong> Save a local draft, publish as the default for new surveys, or export the layout as JSON.</li>
            </ul>
          </details>

          <div className="stage2-sidebar-content">
          {mode === 'furniture' && furnitureTypes.some(type => type.isActive !== false) && (
            <label>
              Furniture type
              <select
                value={typeId}
                onChange={e => setTypeId(Number(e.target.value))}
              >
                {furnitureTypes.filter(type => type.isActive !== false).map(type => (
                  <option key={type.ftype} value={type.ftype}>
                    {type.name} · {type.seats} seats
                  </option>
                ))}
              </select>
            </label>
          )}
          {mode === 'furniture' && !furnitureTypes.some(type => type.isActive !== false) && (
            <p role="status" className="stage2-empty-furniture">
              No active furniture types in this catalog. Add an item in Furniture / Items before placing furniture.
            </p>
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
                    <div
                      className="stage2-furniture-info"
                      onPointerEnter={() => setHoveredFurnitureId(item.id)}
                      onPointerLeave={() => setHoveredFurnitureId(current => current === item.id ? null : current)}
                      onClick={() => setFocusedFurnitureId(item.id)}
                    >
                      <button
                        type="button"
                        className="stage2-item-name"
                        title={furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'Furniture'}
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
                    <div className="stage2-item-rotation" role="group" aria-label={`Rotate ${furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'furniture'}`}>
                      <button
                        type="button"
                        aria-label={`Rotate left ${furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'furniture'}`}
                        onFocus={() => setFocusedFurnitureId(item.id)}
                        onBlur={() => setFocusedFurnitureId(null)}
                        onClick={() => rotateFurniture(item.id, -90)}
                      >
                        Rotate left
                      </button>
                      <button
                        type="button"
                        aria-label={`Rotate right ${furnitureTypes.find(type => type.ftype === item.typeId)?.name ?? 'furniture'}`}
                        onFocus={() => setFocusedFurnitureId(item.id)}
                        onBlur={() => setFocusedFurnitureId(null)}
                        onClick={() => rotateFurniture(item.id, 90)}
                      >
                        Rotate right
                      </button>
                    </div>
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
            <button className="stage2-publish" onClick={publish}>Publish layout</button>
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

      <dialog
        ref={areaNameDialogRef}
        className="stage2-area-name-dialog"
        aria-labelledby="stage2-area-name-title"
        onCancel={e => {
          e.preventDefault();
          closeAreaNameDialog();
          if (areaNameRequest?.kind === 'create') {
            setNotice('Continue drawing or cancel the shape.');
          }
        }}
      >
        <form onSubmit={submitAreaName}>
          <h2 id="stage2-area-name-title">
            {areaNameRequest?.kind === 'rename' ? 'Rename area' : 'Name new area'}
          </h2>
          <label htmlFor="stage2-area-name">Area name</label>
          <input
            ref={areaNameInputRef}
            id="stage2-area-name"
            type="text"
            value={areaName}
            onChange={e => setAreaName(e.target.value)}
            autoComplete="off"
          />
          <div className="stage2-area-name-actions">
            <button type="button" onClick={() => {
              const isCreating = areaNameRequest?.kind === 'create';
              closeAreaNameDialog();
              if (isCreating) setNotice('Continue drawing or cancel the shape.');
            }}>
              {areaNameRequest?.kind === 'rename' ? 'Cancel' : 'Continue drawing'}
            </button>
            <button type="submit">
              {areaNameRequest?.kind === 'rename' ? 'Save name' : 'Create area'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
