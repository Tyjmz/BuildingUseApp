import { useEffect, useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { getSnapshot, hydrate, requireBackend } from '../data/store';
import { createBackup, parseBackup } from '../legacy/backup';
import { readLegacyRaw } from '../legacy/legacyBrowser';
import { buildLegacyData, hasLegacyData, summarizeLegacy } from '../legacy/legacyData';
import type { LegacyRaw } from '../legacy/legacyData';
import { countPlan, executeImport, planImport, verifyImport } from '../legacy/importer';
import type { ImportPlan, ImportReport, ItemKind, PlanItem } from '../legacy/importer';
import './buildingManager.css';

type Props = { isAdmin: boolean; onBack: () => void; onImported: () => void };

const KIND_LABELS: Record<ItemKind, string> = {
  building: 'Buildings',
  floor: 'Uploaded floor plans',
  catalogPhoto: 'Catalog photos',
  catalogItem: 'Catalog items',
  layout: 'Layouts',
  survey: 'Completed surveys',
  draft: 'Unfinished survey draft'
};

function SkipList({ items }: { items: PlanItem[] }) {
  const skipped = items.filter(item => item.action === 'skip');
  if (!skipped.length) return null;
  return (
    <details>
      <summary>{skipped.length} item(s) will be skipped</summary>
      <ul>
        {skipped.map(item => <li key={`${item.kind}:${item.id}`}>{item.label}: {item.reason}</li>)}
      </ul>
    </details>
  );
}

/** Copies data from this browser's old local storage (or a backup file) into the shared workspace. */
export default function LocalDataImport({ isAdmin, onBack, onImported }: Props) {
  const [raw, setRaw] = useState<LegacyRaw | null>(null);
  const [fromFile, setFromFile] = useState(false);
  const [scanError, setScanError] = useState('');
  const [backedUp, setBackedUp] = useState(false);
  const [backupConfirmed, setBackupConfirmed] = useState(false);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [report, setReport] = useState<ImportReport | null>(null);
  const [leftover, setLeftover] = useState<PlanItem[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    readLegacyRaw().then(
      result => { if (active) setRaw(result); },
      reason => { if (active) setScanError(reason instanceof Error ? reason.message : 'Could not read this browser\'s data.'); }
    );
    return () => { active = false; };
  }, []);

  const data = useMemo(() => (raw ? buildLegacyData(raw) : null), [raw]);
  const summary = useMemo(() => (data ? summarizeLegacy(data) : null), [data]);

  function resetResults() {
    setPlan(null);
    setReport(null);
    setLeftover(null);
    setError('');
  }

  async function downloadBackup() {
    if (!raw) return;
    setError('');
    try {
      const blob = await createBackup(raw, window.location.origin);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `buildinguse-local-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackedUp(true);
      setBackupConfirmed(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the backup.');
    }
  }

  async function chooseBackup(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    resetResults();
    try {
      setRaw(parseBackup(await file.text()));
      setFromFile(true);
      setBackedUp(true);
      setBackupConfirmed(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not read that backup.');
    }
    input.value = '';
  }

  async function preview() {
    if (!data) return;
    setBusy(true);
    resetResults();
    try {
      await hydrate();
      setPlan(planImport(data, getSnapshot(), { isAdmin }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not prepare the import.');
    } finally {
      setBusy(false);
    }
  }

  async function runImport() {
    if (!data || !plan) return;
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const result = await executeImport(plan, requireBackend(), setProgress);
      await hydrate();
      setReport(result);
      setLeftover(verifyImport(data, getSnapshot(), { isAdmin }));
      onImported();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The import stopped unexpectedly.');
    } finally {
      setProgress('');
      setBusy(false);
    }
  }

  const counts = plan ? countPlan(plan) : null;
  const importable = plan ? plan.items.filter(item => item.action === 'create' || item.action === 'archive').length : 0;

  return (
    <section className="building-manager">
      <header className="page-heading compact">
        <div>
          <button className="back-link" type="button" onClick={onBack}>← Back to overview</button>
          <div className="eyebrow">WORKSPACE TOOLS</div>
          <h1>Import local data</h1>
          <p>Copy surveys, layouts, buildings, floor plans, and catalog items saved in this browser into the shared workspace. Your local copy is never changed or deleted.</p>
        </div>
      </header>

      <div className="building-manager-grid">
        <section className="building-manager-card">
          <h2>1. What was found</h2>
          {!raw && !scanError && <p role="status">Scanning this browser…</p>}
          {scanError && <p className="building-manager-error" role="alert">{scanError}</p>}
          {summary && (hasLegacyData(summary) ? (
            <ul>
              <li>Buildings: {summary.buildings}</li>
              <li>Uploaded floor plans: {summary.uploadedFloors} ({summary.floorPlanFiles} file(s))</li>
              <li>Layouts: {summary.layouts}{summary.earlierLayouts ? ` + ${summary.earlierLayouts} earlier-format` : ''}</li>
              <li>Completed surveys: {summary.surveys}</li>
              <li>Custom catalog items: {summary.catalogItems} ({summary.catalogPhotos} photo(s))</li>
              <li>Unfinished survey draft: {summary.hasDraft ? 'yes' : 'no'}</li>
            </ul>
          ) : (
            <p>
              No local data was found for {window.location.origin}. Browser storage is separate for each address,
              so data saved on another address (for example localhost) must be imported from a backup file made there.
            </p>
          ))}
          {data?.warnings.map(warning => <p key={warning} className="building-manager-note">{warning}</p>)}
          <label>
            Or load a backup file {fromFile && '(loaded)'}
            <input type="file" accept="application/json,.json" onChange={chooseBackup} />
          </label>
        </section>

        <section className="building-manager-card">
          <h2>2. Back up first</h2>
          <p>Download a backup that includes uploaded floor plans and catalog photos. It is required before importing.</p>
          <button type="button" onClick={downloadBackup} disabled={!raw || fromFile}>
            {backedUp ? 'Download backup again' : 'Download backup'}
          </button>
          {backedUp && !fromFile && (
            <label>
              <input
                type="checkbox"
                checked={backupConfirmed}
                onChange={event => setBackupConfirmed(event.target.checked)}
              />
              I saved the verified backup file and can access it.
            </label>
          )}
          {fromFile && <p className="building-manager-note">The selected backup was validated, so a new backup is not needed.</p>}
        </section>

        <section className="building-manager-card">
          <h2>3. Preview and import</h2>
          <p>
            Existing shared records are never overwritten. Catalog items are imported by administrators only
            {isAdmin ? '' : ' (you are not an administrator)'}.
          </p>
          <button type="button" onClick={preview} disabled={busy || !data || !summary || !hasLegacyData(summary)}>
            Preview import
          </button>
          {plan && counts && (
            <>
              <table>
                <thead><tr><th>Type</th><th>New</th><th>Already there</th><th>Skipped</th></tr></thead>
                <tbody>
                  {(Object.keys(KIND_LABELS) as ItemKind[]).filter(kind => plan.items.some(item => item.kind === kind)).map(kind => (
                    <tr key={kind}>
                      <td>{KIND_LABELS[kind]}</td>
                      <td>{counts[kind].create + counts[kind].archive}</td>
                      <td>{counts[kind].exists + counts[kind].builtin}</td>
                      <td>{counts[kind].skip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {Object.keys(plan.ftypeRemap).length > 0 && (
                <p className="building-manager-note">
                  {Object.keys(plan.ftypeRemap).length} catalog item number(s) were already taken and will be renumbered;
                  imported layouts and surveys are updated to match.
                </p>
              )}
              <SkipList items={plan.items} />
              {plan.warnings.map(warning => <p key={warning} className="building-manager-note">{warning}</p>)}
              <button type="button" onClick={runImport} disabled={busy || !backupConfirmed || importable === 0}>
                {busy ? 'Importing…' : `Import ${importable} item(s)`}
              </button>
              {!backupConfirmed && <p className="building-manager-note">Validate and confirm a saved backup (step 2) to enable importing.</p>}
            </>
          )}
          {progress && <p role="status">{progress}</p>}
        </section>
      </div>

      {error && <p className="building-manager-error" role="alert">{error}</p>}
      {report && (
        <section className="building-manager-card" role="status">
          <h2>Import finished</h2>
          {report.failures.length === 0 && leftover?.length === 0 && (
            <p>Everything was imported and verified in the shared workspace. Your local copy was kept.</p>
          )}
          {report.failures.length > 0 && (
            <>
              <p className="building-manager-error">{report.failures.length} item(s) could not be imported:</p>
              <ul>{report.failures.map(failure => <li key={`${failure.kind}:${failure.label}`}>{failure.label}: {failure.message}</li>)}</ul>
              <p>Fix the cause and run the import again; items that were already imported are skipped.</p>
            </>
          )}
          {leftover && leftover.length > 0 && report.failures.length === 0 && (
            <p className="building-manager-error">{leftover.length} item(s) were not found after the import. Run the import again.</p>
          )}
        </section>
      )}
    </section>
  );
}
