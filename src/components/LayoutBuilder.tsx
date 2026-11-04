
import './layoutBuilder.css';
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

import type {
  FurnitureItem,
  FurnitureType,
  Region
} from '../services/spaceUseService';

import {
  loadEditableLayout,
  publishLayout,
  saveLayoutDraft,
  downloadLayout,
  type LayoutDocument
} from '../services/layoutStore';

type Mode = 'select' | 'draw' | 'furniture' | 'vertices';
type Point = { x: number; y: number };

type Props = {
  floorName: string;
  initialRegions: Region[];
  initialFurniture: FurnitureItem[];
  furnitureTypes: FurnitureType[];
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
  onPublished
}: Props) {
  const [doc, setDoc] = useState<LayoutDocument>(() =>
    loadEditableLayout(floorName, initialRegions, initialFurniture)
  );

  const [mode, setMode] = useState<Mode>('select');
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null);
  const [selectedFurniture, setSelectedFurniture] = useState<string | null>(null);
  const [typeId, setTypeId] = useState(furnitureTypes[0]?.ftype ?? 1);
  const [points, setPoints] = useState<Point[]>([]);
  const [notice, setNotice] = useState('');

  const [undo, setUndo] = useState<LayoutDocument[]>([]);
  const [redo, setRedo] = useState<LayoutDocument[]>([]);

  const svgRef = useRef<SVGSVGElement>(null);

  const dragRef = useRef<null | {
    kind: 'furniture' | 'vertex';
    id: string;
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
    setSelectedFurniture(null);
    setMode('select');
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
  function point(e: PointerEvent<SVGElement>): Point {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };

    const p = new DOMPoint(e.clientX, e.clientY)
      .matrixTransform(matrix.inverse());

    return {
      x: clamp(p.x, 0, 550),
      y: clamp(360 - p.y, 0, 360)
    };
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
    setSelectedFurniture(null);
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

    setSelectedFurniture(item.id);
    setSelectedRegion(null);
    setNotice(`${type.name} added.`);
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

    if (!isFurniture && !isRegion) {
      setSelectedFurniture(null);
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

    dragRef.current = {
      kind,
      id,
      index,
      original: clone(doc),
      start: point(e),
      moved: false
    };

    svgRef.current?.setPointerCapture(e.pointerId);

    if (kind === 'furniture') {
      setSelectedFurniture(id);
      setSelectedRegion(null);
    } else {
      setSelectedRegion(id);
      setSelectedFurniture(null);
    }
  }

  function handlePointerMove(e: PointerEvent<SVGSVGElement>) {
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
          f.id === drag.id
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

  function endDrag() {
    const drag = dragRef.current;

    if (drag?.moved) {
      setUndo(history => [
        ...history.slice(-49),
        drag.original
      ]);
      setRedo([]);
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
    if (selectedFurniture) {
      commit({
        ...doc,
        furniture: doc.furniture.filter(f => f.id !== selectedFurniture)
      });
      setSelectedFurniture(null);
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
  const selectedItem = doc.furniture.find(f => f.id === selectedFurniture);

  return (
    <section className="stage2-editor">
      <header className="stage2-header">
        <div>
          <h2>Layout Builder · {floorName}</h2>
          <p>Draw areas, arrange furniture, and publish a default floor layout.</p>
        </div>
        <span>v{doc.version} · {doc.status}</span>
      </header>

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

      <div className="stage2-body">
        <div className="stage2-map-wrap">
          <svg
            ref={svgRef}
            viewBox="0 0 550 360"
            onPointerDown={handleSurfacePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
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
                    setSelectedRegion(region.id);
                    setSelectedFurniture(null);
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
                className="stage2-furniture"
              >
                <circle
                  r="8"
                  fill={
                    selectedFurniture === item.id
                      ? '#176b5e'
                      : '#e3b969'
                  }
                  stroke="white"
                  strokeWidth="2"
                />
                <text y="3" textAnchor="middle" fontSize="8">
                  {item.seats.length}
                </text>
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
          </svg>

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

        <aside className="stage2-sidebar">
          <h3>Properties</h3>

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
              <button onClick={renameRegion}>Rename area</button>
            </>
          )}

          {selectedItem && (
            <p>
              <strong>Furniture:</strong>{' '}
              {furnitureTypes.find(
                t => t.ftype === selectedItem.typeId
              )?.name ?? 'Furniture'}
            </p>
          )}

          {(selectedFurniture || selectedRegion) && (
            <button className="stage2-danger" onClick={deleteSelected}>
              Delete selected
            </button>
          )}

          <p>
            {doc.regions.length} areas · {doc.furniture.length} furniture pieces ·{' '}
            {doc.furniture.reduce((sum, item) => sum + item.seats.length, 0)} seats
          </p>

          <div className="stage2-save">
            <button onClick={saveDraft}>Save draft</button>
            <button onClick={publish}>Publish default layout</button>
            <button onClick={() => downloadLayout(doc)}>Export JSON</button>
          </div>

          {notice && <p role="status">{notice}</p>}
        </aside>
      </div>
    </section>
  );
}
