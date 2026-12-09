import { useEffect, useState } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import { IonButton, IonIcon } from '@ionic/react';
import { addOutline, archiveOutline, pencilOutline, trashOutline } from 'ionicons/icons';
import FurnitureGlyph, { getFurnitureGlyphBounds } from './FurnitureGlyph';
import PageToolbar from './PageToolbar';
import {
  FURNITURE_SHAPES,
  FURNITURE_SHAPE_LABELS,
  DEFAULT_FURNITURE_COLOR,
  archiveFurnitureCatalogItem,
  createFurnitureCatalogItem,
  deleteFurnitureCatalogItem,
  getDefaultFootprint,
  listFurnitureCatalogItems,
  loadFurnitureCatalogImage,
  saveFurnitureCatalogImage,
  updateFurnitureCatalogItem
} from '../services/furnitureCatalog';
import type {
  FurnitureCatalogInput,
  FurnitureCatalogItem,
  FurnitureShape
} from '../services/furnitureCatalog';

type Props = { onCatalogChanged: () => void };
type EditorState = {
  item: FurnitureCatalogItem | null;
  name: string;
  shape: FurnitureShape;
  color: string;
  capacity: string;
  modelNumber: string;
  widthCm: string;
  depthCm: string;
  file: File | null;
  removeImage: boolean;
};

function blankEditor(): EditorState {
  return {
    item: null,
    name: '',
    shape: 'rectangle',
    color: DEFAULT_FURNITURE_COLOR,
    capacity: '1',
    modelNumber: '',
    widthCm: '',
    depthCm: '',
    file: null,
    removeImage: false
  };
}

export default function FurnitureItems({ onCatalogChanged }: Props) {
  const [items, setItems] = useState(() => listFurnitureCatalogItems());
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const activeItems = items.filter(item => item.active);
  const archivedItems = items.filter(item => !item.active);

  useEffect(() => {
    let disposed = false;
    const urls: Record<string, string> = {};
    Promise.all(items.filter(item => item.imageKey).map(async item => {
      const url = await loadFurnitureCatalogImage(item.imageKey!);
      if (url) urls[item.id] = url;
    })).then(() => {
      if (disposed) Object.values(urls).forEach(URL.revokeObjectURL);
      else setImageUrls(urls);
    }).catch(reason => {
      if (!disposed) setError(reason instanceof Error ? reason.message : 'Could not load catalog photos.');
      Object.values(urls).forEach(URL.revokeObjectURL);
    });
    return () => {
      disposed = true;
      Object.values(urls).forEach(URL.revokeObjectURL);
    };
  }, [items]);

  function reload() {
    const next = listFurnitureCatalogItems();
    setItems(next);
    onCatalogChanged();
  }

  function editItem(item?: FurnitureCatalogItem) {
    if (!item) {
      setEditor(blankEditor());
      setError('');
      return;
    }
    setEditor({
      item,
      name: item.name,
      shape: item.shape,
      color: item.color ?? DEFAULT_FURNITURE_COLOR,
      capacity: String(item.capacity),
      modelNumber: item.modelNumber ?? '',
      widthCm: item.dimensionsCm ? String(item.dimensionsCm.widthCm) : '',
      depthCm: item.dimensionsCm ? String(item.dimensionsCm.depthCm) : '',
      file: null,
      removeImage: false
    });
    setError('');
  }

  async function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    setError('');
    try {
      const hasWidth = editor.widthCm.trim() !== '';
      const hasDepth = editor.depthCm.trim() !== '';
      if (hasWidth !== hasDepth) {
        throw new Error('Enter both width and depth, or leave both blank.');
      }
      const imageKey = editor.file
        ? await saveFurnitureCatalogImage(editor.file)
        : editor.removeImage
          ? undefined
          : editor.item?.imageKey;
      const input: FurnitureCatalogInput = {
        name: editor.name,
        shape: editor.shape,
        color: editor.color,
        capacity: Number(editor.capacity),
        modelNumber: editor.modelNumber,
        ...(editor.item?.mapIcon && editor.shape === editor.item.shape ? { mapIcon: editor.item.mapIcon } : {}),
        ...(hasWidth && hasDepth ? {
          dimensionsCm: {
            widthCm: Number(editor.widthCm),
            depthCm: Number(editor.depthCm)
          }
        } : {}),
        ...(imageKey ? { imageKey } : {})
      };
      if (editor.item) await updateFurnitureCatalogItem(editor.item.id, input);
      else await createFurnitureCatalogItem(input);
      setEditor(null);
      reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this item.');
      reload();
    }
  }

  async function archiveItem(item: FurnitureCatalogItem) {
    const confirmed = window.confirm(
      `Remove "${item.name}" from the active catalog? Its definition will be archived for existing layouts and surveys.`
    );
    if (!confirmed) return;
    try {
      await archiveFurnitureCatalogItem(item.id);
      reload();
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not archive this item.');
    }
  }

  async function permanentlyDeleteItem(item: FurnitureCatalogItem) {
    const confirmed = window.confirm(
      `Permanently delete "${item.name}" from the furniture catalog?\n\nSaved layouts and surveys keep their historical furniture data, but this definition will no longer be available for catalog use.`
    );
    if (!confirmed) return;
    try {
      await deleteFurnitureCatalogItem(item);
      reload();
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not permanently delete this item.');
    }
  }

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setEditor(current => current ? { ...current, file } : current);
    event.target.value = '';
  }

  function renderEditor() {
    if (!editor) return null;
    const mapIcon = editor.shape === editor.item?.shape ? editor.item.mapIcon : undefined;
    const bounds = getFurnitureGlyphBounds(editor.shape, mapIcon);
    const previewSize = Math.max(bounds.width, bounds.height) + 4;

    return (
      <form className="catalog-editor" onSubmit={saveItem}>
        <div className="catalog-section-heading">
          <h2>{editor.item ? `Edit ${editor.item.name}` : 'Create catalog item'}</h2>
          <button type="button" className="catalog-close" onClick={() => setEditor(null)}>Close</button>
        </div>
        {editor.item && (
          <p className="catalog-version-note">
            Saving creates a new catalog revision. Placed items use its latest appearance; earlier definitions remain archived.
          </p>
        )}
        <div className="catalog-form-grid">
          <label>
            Item name
            <input required maxLength={100} value={editor.name} onChange={event => setEditor({ ...editor, name: event.target.value })} />
          </label>
          <label>
            Map shape
            <select value={editor.shape} onChange={event => setEditor({ ...editor, shape: event.target.value as FurnitureShape })}>
              {FURNITURE_SHAPES.map(shape => <option key={shape} value={shape}>{FURNITURE_SHAPE_LABELS[shape]}</option>)}
            </select>
          </label>
          <label>
            Map color
            <input type="color" value={editor.color} onChange={event => setEditor({ ...editor, color: event.target.value })} />
          </label>
          <label>
            Seating capacity
            <input required type="number" min="1" step="1" value={editor.capacity} onChange={event => setEditor({ ...editor, capacity: event.target.value })} />
          </label>
          <label>
            Item / model number <span className="catalog-optional">(optional)</span>
            <input maxLength={80} value={editor.modelNumber} onChange={event => setEditor({ ...editor, modelNumber: event.target.value })} />
          </label>
          <label>
            Width (cm) <span className="catalog-optional">(optional)</span>
            <input type="number" min="0.1" step="0.1" value={editor.widthCm} onChange={event => setEditor({ ...editor, widthCm: event.target.value })} />
          </label>
          <label>
            Depth (cm) <span className="catalog-optional">(optional)</span>
            <input type="number" min="0.1" step="0.1" value={editor.depthCm} onChange={event => setEditor({ ...editor, depthCm: event.target.value })} />
          </label>
          <label className="catalog-image-field">
            Catalog photo <span className="catalog-optional">(optional)</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectImage} />
            <small>PNG, JPEG, or WebP up to 5 MB. Saved separately from the map shape in shared storage.</small>
          </label>
        </div>
        <div className="catalog-map-preview">
          <span>Map preview</span>
          <svg viewBox={`${-previewSize / 2} ${-previewSize / 2} ${previewSize} ${previewSize}`} role="img"
            aria-label={`${FURNITURE_SHAPE_LABELS[editor.shape]} map shape preview`}>
            <FurnitureGlyph shape={editor.shape} mapIcon={mapIcon} fill={editor.color} stroke="#176b5e" strokeWidth={1.5} />
          </svg>
        </div>
        {editor.item?.imageKey && (
          <label className="catalog-remove-image">
            <input type="checkbox" checked={editor.removeImage} onChange={event => setEditor({ ...editor, removeImage: event.target.checked })} />
            Remove the existing catalog photo
          </label>
        )}
        {editor.file && <p className="catalog-file-name">Selected: {editor.file.name}</p>}
        <div className="catalog-editor-actions">
          <button type="button" onClick={() => setEditor(null)}>Cancel</button>
          <button type="submit" className="catalog-save">Save item</button>
        </div>
      </form>
    );
  }

  function itemCard(item: FurnitureCatalogItem, archived = false) {
    const footprint = item.dimensionsCm ?? getDefaultFootprint(item.shape);
    return (
      <div className="catalog-item-entry" key={item.id}>
        <article className={`catalog-item${archived ? ' catalog-item-archived' : ''}`}>
          <div className="catalog-item-shape" aria-hidden="true">
            <svg viewBox="-12 -12 24 24">
              <FurnitureGlyph
                shape={item.shape}
                mapIcon={item.mapIcon}
                fill={item.color ?? DEFAULT_FURNITURE_COLOR}
                stroke="#176b5e"
                strokeWidth={1.5}
              />
            </svg>
          </div>
          <div className="catalog-item-main">
            <div className="catalog-item-title">
              <h3>{item.name}</h3>
              {archived && <span className="catalog-archived-tag">Archived</span>}
            </div>
            <p>
              {FURNITURE_SHAPE_LABELS[item.shape]} · {item.capacity} {item.capacity === 1 ? 'seat' : 'seats'}
              {item.modelNumber ? ` · Model ${item.modelNumber}` : ''}
            </p>
            <p className="catalog-footprint">
              {item.dimensionsCm
                ? `Dimensions: ${footprint.widthCm} × ${footprint.depthCm} cm`
                : `Approximate / not measured · ${footprint.widthCm} × ${footprint.depthCm} cm`}
            </p>
          </div>
          {imageUrls[item.id] && (
            <img className="catalog-photo" src={imageUrls[item.id]} alt={`${item.name} catalog photo`} />
          )}
          <div className="catalog-item-actions">
            {!archived ? (
              <>
              <button type="button" aria-label={`Edit ${item.name}`} onClick={() => editItem(item)}>
                <IonIcon icon={pencilOutline} />
              </button>
              <button type="button" aria-label={`Remove ${item.name}`} onClick={() => archiveItem(item)}>
                <IonIcon icon={archiveOutline} />
              </button>
              </>
            ) : (
              <button
                type="button"
                className="catalog-permanent-delete"
                aria-label={`Permanently delete ${item.name}`}
                title="Permanently delete catalog definition"
                onClick={() => permanentlyDeleteItem(item)}
              >
                <IonIcon icon={trashOutline} />
              </button>
            )}
          </div>
        </article>
        {!archived && editor?.item?.id === item.id && renderEditor()}
      </div>
    );
  }

  return (
    <section className="furniture-catalog">
      <PageToolbar title="Furniture / Items" actions={
        <IonButton fill="outline" onClick={() => editItem()}>
          <IonIcon slot="start" icon={addOutline} /> Add item
        </IonButton>
      } />
          <details className="catalog-more-info">
            <summary>More info</summary>
            <div className="catalog-info-content">
              <div className="catalog-local-notice" role="note">
                Administrator-only catalog editor. Changes are shared with everyone who signs in to this demo.
              </div>
              <p className="catalog-photo-note">
                The optional photo appears in the catalog and survey details. Map placement uses the selected shape. Dimensions do not imply an accurate scale before floor-plan calibration.
              </p>
            </div>
          </details>

      {editor && !editor.item && renderEditor()}
      {error && <div className="catalog-error" role="alert">{error}</div>}

      <section className="catalog-section" aria-labelledby="active-catalog-heading">
        <div className="catalog-section-heading">
          <h2 id="active-catalog-heading">Active items</h2>
          <span>{activeItems.length} items</span>
        </div>
        {activeItems.length
          ? <div className="catalog-item-list">{activeItems.map(item => itemCard(item))}</div>
          : <p className="catalog-empty">No active items yet. Create an item to make it available in Layout Builder.</p>}
      </section>

      {archivedItems.length > 0 && (
        <details className="catalog-section catalog-archived-section">
          <summary className="catalog-section-heading">
            <span className="catalog-archived-title" id="archived-catalog-heading">Archived definitions</span>
            <span className="catalog-archived-meta">
              <span>Kept for saved layouts and surveys</span>
              <i className="catalog-archived-toggle" aria-hidden="true" />
            </span>
          </summary>
          <div className="catalog-item-list catalog-archived-list">
            {archivedItems.map(item => itemCard(item, true))}
          </div>
        </details>
      )}

    </section>
  );
}
