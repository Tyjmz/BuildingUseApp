import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Building, ManagedFloor } from '../services/buildingStore';
import './buildingManager.css';

type Props = {
  buildings: Building[];
  floors: ManagedFloor[];
  selectedBuildingId: string;
  onSelectBuilding: (id: string) => void;
  onCreateBuilding: (name: string) => Promise<Building>;
  onAddFloor: (name: string, file: File) => Promise<void>;
  onDeleteBuilding: (id: string) => Promise<void>;
  onDeleteFloor: (floorStableId: string) => Promise<void>;
  /** Deleting buildings and floors is admin-only; the database enforces this regardless of the UI. */
  canDelete: boolean;
  onBack: () => void;
};

type DeleteTarget = {
  kind: 'building' | 'floor';
  id: string;
  name: string;
  description: string;
};

export default function BuildingManager({
  buildings,
  floors,
  selectedBuildingId,
  onSelectBuilding,
  onCreateBuilding,
  onAddFloor,
  onDeleteBuilding,
  onDeleteFloor,
  canDelete,
  onBack
}: Props) {
  const [buildingName, setBuildingName] = useState('');
  const [floorName, setFloorName] = useState('');
  const [floorFile, setFloorFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const selectedBuilding = buildings.find(item => item.id === selectedBuildingId);

  function requestBuildingDelete() {
    if (!selectedBuilding) return;
    setDeleteConfirmation('');
    setError('');
    setDeleteTarget({
      kind: 'building',
      id: selectedBuilding.id,
      name: selectedBuilding.name,
      description: 'This permanently deletes the building, its floors, uploaded floor plans, and saved layouts. Completed survey records and snapshots are kept.'
    });
  }

  function requestFloorDelete(floor: ManagedFloor) {
    setDeleteConfirmation('');
    setError('');
    setDeleteTarget({
      kind: 'floor',
      id: floor.stableId,
      name: floor.name,
      description: 'This permanently deletes the floor plan and saved layout. Completed survey records and snapshots are kept.'
    });
  }

  async function confirmDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!deleteTarget || deleteConfirmation !== 'delete') return;
    setBusy(true);
    setError('');
    try {
      if (deleteTarget.kind === 'building') {
        await onDeleteBuilding(deleteTarget.id);
      } else {
        await onDeleteFloor(deleteTarget.id);
      }
      setDeleteTarget(null);
      setDeleteConfirmation('');
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `Could not delete the ${deleteTarget.kind}.`);
    } finally {
      setBusy(false);
    }
  }

  async function submitBuilding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const building = await onCreateBuilding(buildingName);
      setBuildingName('');
      onSelectBuilding(building.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the building.');
    } finally {
      setBusy(false);
    }
  }

  async function submitFloor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!floorFile) {
      setError('Choose an SVG, PNG, or JPEG floor plan.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onAddFloor(floorName, floorFile);
      setFloorName('');
      setFloorFile(null);
      const input = document.getElementById('floor-plan-upload') as HTMLInputElement | null;
      if (input) input.value = '';
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add the floor.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="building-manager">
      <header className="page-heading compact">
        <div>
          <button className="back-link" type="button" onClick={onBack}>← Back to overview</button>
          <div className="eyebrow">WORKSPACE TOOLS</div>
          <h1>Buildings &amp; floors</h1>
          <p>Manage the buildings and floor plans available for surveys and layouts.</p>
        </div>
      </header>

      <div className="building-manager-grid">
        <section className="building-manager-card">
          <h2>Select a building</h2>
          <label>
            Current building
            <select
              value={selectedBuildingId}
              onChange={event => onSelectBuilding(event.target.value)}
              disabled={!buildings.length}
            >
              {!buildings.length && <option value="">No buildings yet</option>}
              {buildings.map(building => (
                <option key={building.id} value={building.id}>{building.name}</option>
              ))}
            </select>
          </label>
          {selectedBuilding && (
            <div className="managed-floor-list">
              <strong>Floors in {selectedBuilding.name}</strong>
              {floors.length
                ? floors.map(floor => (
                    <div className="managed-floor-row" key={floor.stableId}>
                      <span>{floor.name}</span>
                      {canDelete && (
                        <button type="button" className="building-manager-danger" onClick={() => requestFloorDelete(floor)}>
                          Delete
                        </button>
                      )}
                    </div>
                  ))
                : <span>No floors yet. Add a floor plan to begin.</span>}
              {canDelete && (
                <button type="button" className="building-manager-danger" onClick={requestBuildingDelete}>
                  Delete this building
                </button>
              )}
            </div>
          )}
          {!selectedBuilding && <p>Create a building to begin managing floors.</p>}
        </section>

        <section className="building-manager-card">
          <h2>Create a building</h2>
          <form onSubmit={submitBuilding}>
            <label>
              Building name
              <input
                value={buildingName}
                onChange={event => setBuildingName(event.target.value)}
                maxLength={120}
                required
                placeholder="e.g. Science Building"
              />
            </label>
            <button type="submit" disabled={busy}>Create building</button>
          </form>
        </section>

        <section className="building-manager-card">
          <h2>Add a floor</h2>
          <p>Upload an SVG, PNG, or JPEG image. PDF is not supported. Maximum file size: 10 MB.</p>
          <form onSubmit={submitFloor}>
            <label>
              Floor name
              <input
                value={floorName}
                onChange={event => setFloorName(event.target.value)}
                maxLength={120}
                required
                placeholder="e.g. Ground floor"
              />
            </label>
            <label>
              Floor plan file
              <input
                id="floor-plan-upload"
                type="file"
                accept=".svg,.png,.jpg,.jpeg,image/svg+xml,image/png,image/jpeg"
                required
                onChange={event => setFloorFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <button type="submit" disabled={busy || !selectedBuildingId}>
              {busy ? 'Adding floor…' : 'Add floor'}
            </button>
          </form>
        </section>
      </div>
      {error && <p className="building-manager-error" role="alert">{error}</p>}
      <p className="building-manager-note">
        Buildings, floor plans, layouts, and surveys are shared with everyone approved for this demo.
        Floor plan files are kept in private cloud storage. Only administrators can delete buildings or floors.
      </p>
      {deleteTarget && (
        <div className="building-delete-backdrop">
          <section className="building-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="building-delete-title">
            <h2 id="building-delete-title">Delete {deleteTarget.kind}?</h2>
            <p><strong>{deleteTarget.name}</strong></p>
            <p>{deleteTarget.description} This action cannot be undone.</p>
            <form onSubmit={confirmDelete}>
              <label>
                Type <code>delete</code> to confirm
                <input
                  autoFocus
                  value={deleteConfirmation}
                  onChange={event => setDeleteConfirmation(event.target.value)}
                  autoComplete="off"
                />
              </label>
              {error && <p className="building-manager-error" role="alert">{error}</p>}
              <div className="building-delete-actions">
                <button
                  type="button"
                  className="building-manager-secondary"
                  disabled={busy}
                  onClick={() => {
                    setDeleteTarget(null);
                    setDeleteConfirmation('');
                    setError('');
                  }}
                >
                  Cancel
                </button>
                <button type="submit" className="building-manager-danger" disabled={busy || deleteConfirmation !== 'delete'}>
                  {busy ? 'Deleting…' : 'Delete permanently'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
