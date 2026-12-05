import assert from 'node:assert/strict';
import test from 'node:test';
import { createMemoryBackend } from '../src/data/memoryBackend.ts';
import { buildLegacyData, hasLegacyData, summarizeLegacy } from '../src/legacy/legacyData.ts';
import { countPlan, executeImport, planImport, verifyImport } from '../src/legacy/importer.ts';
import { createBackup, parseBackup } from '../src/legacy/backup.ts';

const LIBRARY = 'cal-poly-humboldt-library';
const now = '2026-01-01T00:00:00.000Z';

const seat = { occupied: false, observation: 'not-observed', activity: [] };
const furniture = typeId => [{ id: 'f-1', x: 1, y: 2, typeId, seats: [seat], whiteboard: [] }];
const survey = (id, typeId) => ({
  id, title: `Survey ${id}`, surveyor: 'Casey', createdAt: now, floorId: 'f-up', floorName: 'Ground',
  floorStableId: 'f-up', buildingId: 'b2', furniture: furniture(typeId)
});
const layout = (id, floorName, typeId) => ({
  schemaVersion: 2, id, floorName, version: 1, status: 'published', updatedAt: now, regions: [], furniture: furniture(typeId)
});
const catalogItem = (overrides) => ({
  shape: 'square', color: '#112233', capacity: 2, active: true, createdAt: now, updatedAt: now, ...overrides
});

function legacyRaw() {
  const png = new File(['png-bytes'], 'plan.png', { type: 'image/png' });
  return {
    localStorage: {
      'spaceuse.buildings.v1': JSON.stringify({
        schemaVersion: 1,
        buildings: [{ id: LIBRARY, name: 'Library' }, { id: 'b2', name: 'Science' }],
        floors: [
          { id: 1, stableId: 'library-floor-1', buildingId: LIBRARY, buildingName: 'Library', name: 'Floor 1', image: '', isBuiltIn: true },
          { id: 'f-up', stableId: 'f-up', buildingId: 'b2', buildingName: 'Science', name: 'Ground', image: '', imageBlobId: 'f-up', isBuiltIn: false },
          { id: 'f-lost', stableId: 'f-lost', buildingId: 'b2', buildingName: 'Science', name: 'Lost', image: '', imageBlobId: 'f-lost', isBuiltIn: false }
        ]
      }),
      'spaceuse.layouts.v2': JSON.stringify({
        'b2:f-up': { draft: { ...layout('draft-1', 'Ground', 1000), status: 'draft' } },
        'Floor 1': { published: layout('published-1', 'Floor 1', 1) }
      }),
      'spaceuse.layouts.v1': JSON.stringify({ 'Floor 2': furniture(1), 'Floor 1': furniture(1) }),
      'spaceuse.surveys.v1': JSON.stringify([survey('s-1', 1000), { id: 'broken' }]),
      'spaceuse.surveyDraft.v1': JSON.stringify({
        schemaVersion: 1, survey: survey('draft-survey', 1000), surveyProgressByFloor: {}, updatedAt: now
      }),
      [`spaceuse.furnitureCatalog.v2.${LIBRARY}`]: JSON.stringify([
        catalogItem({ id: 'custom-a', ftype: 1000, name: 'Pod', imageKey: 'photo-1' }),
        catalogItem({ id: 'custom-b', ftype: 1001, name: 'Pod', supersedesFtype: 1000, aliasesFtypes: [1000] }),
        { id: 'library-legacy-furniture-3', ftype: 3, name: 'Curved Counter', shape: 'L-shape', capacity: 2,
          mapIcon: { src: '/assets/icons/x.svg', width: 1, height: 1 }, active: false, createdAt: now, updatedAt: now }
      ])
    },
    floorPlanFiles: { 'f-up': { blob: png, name: 'plan.png' } },
    catalogPhotos: { 'photo-1': { blob: new File(['photo'], 'p.png', { type: 'image/png' }) } }
  };
}

test('legacy parsing is read-only and normalizes without losing records', () => {
  const raw = legacyRaw();
  const before = JSON.stringify(raw.localStorage);
  const data = buildLegacyData(raw);

  assert.equal(JSON.stringify(raw.localStorage), before);
  assert.equal(data.surveys.length, 1);
  assert.ok(data.warnings.some(warning => /1 survey record/.test(warning)));
  const archived = data.catalogItems.find(item => item.id === 'library-legacy-furniture-3');
  assert.equal(archived.mapIcon, undefined);
  assert.equal(archived.color, '#ffffff');
  const summary = summarizeLegacy(data);
  assert.deepEqual(
    [summary.buildings, summary.uploadedFloors, summary.layouts, summary.earlierLayouts, summary.surveys, summary.catalogItems, summary.hasDraft],
    [1, 2, 2, 2, 1, 2, true]
  );
  assert.equal(hasLegacyData(summarizeLegacy(buildLegacyData({ localStorage: {}, floorPlanFiles: {}, catalogPhotos: {} }))), false);
});

test('import creates only what is missing, renumbers colliding catalog types, and is repeatable', async () => {
  const backend = createMemoryBackend();
  backend.state.catalog[LIBRARY].push(catalogItem({ id: 'someone-elses', ftype: 1000, name: 'Other' }));
  const data = buildLegacyData(legacyRaw());

  const plan = planImport(data, backend.state, { isAdmin: true });
  assert.deepEqual(plan.ftypeRemap, { 1000: 1002 });
  const counts = countPlan(plan);
  assert.equal(counts.building.create, 1);
  assert.equal(counts.building.builtin, 1);
  assert.equal(counts.floor.create, 1);
  assert.equal(counts.floor.skip, 1);
  assert.match(plan.items.find(item => item.id === 'f-lost').reason, /missing/);
  assert.equal(counts.catalogPhoto.create, 1);
  assert.equal(counts.layout.skip, 1);

  const report = await executeImport(plan, backend);
  assert.deepEqual(report.failures, []);

  const catalog = backend.state.catalog[LIBRARY];
  const pod = catalog.find(item => item.id === 'custom-a');
  assert.equal(pod.ftype, 1002);
  assert.equal(catalog.find(item => item.id === 'custom-b').supersedesFtype, 1002);
  assert.deepEqual(catalog.find(item => item.id === 'custom-b').aliasesFtypes, [1002]);
  assert.equal(catalog.find(item => item.id === 'someone-elses').ftype, 1000);
  assert.equal(catalog.find(item => item.id === 'library-legacy-furniture-3').active, false);
  assert.ok(backend.catalogPhotos.has('photo-1'));
  assert.equal(await backend.floorFiles.get('b2/f-up.png').text(), 'png-bytes');
  assert.equal(backend.state.surveys[0].furniture[0].typeId, 1002);
  assert.equal(backend.state.layouts['f-up'].draft.furniture[0].typeId, 1002);
  assert.equal(backend.state.layouts['library-floor-1'].published.id, 'published-1');
  assert.equal(backend.state.layouts['library-floor-1'].draft, undefined);
  assert.equal(backend.state.draft.survey.furniture[0].typeId, 1002);
  assert.deepEqual(verifyImport(data, backend.state, { isAdmin: true }), []);

  const again = planImport(data, backend.state, { isAdmin: true });
  assert.equal(again.items.some(item => item.action === 'create'), false);
  assert.equal(backend.state.surveys.length, 1);
});

test('retry preserves catalog type remapping after dependent imports fail', async () => {
  const backend = createMemoryBackend();
  backend.state.catalog[LIBRARY].push(catalogItem({ id: 'someone-elses', ftype: 1000, name: 'Other' }));
  const data = buildLegacyData(legacyRaw());
  let failDependentWrites = true;

  for (const method of ['saveLayoutDraft', 'publishLayout', 'upsertSurvey', 'saveDraft']) {
    const original = backend[method].bind(backend);
    backend[method] = async (...args) => {
      if (failDependentWrites) throw new Error('Injected dependent-record failure.');
      return original(...args);
    };
  }

  const firstPlan = planImport(data, backend.state, { isAdmin: true });
  assert.deepEqual(firstPlan.ftypeRemap, { 1000: 1002 });
  const firstReport = await executeImport(firstPlan, backend);
  assert.ok(firstReport.failures.some(failure => failure.kind === 'layout'));
  assert.ok(firstReport.failures.some(failure => failure.kind === 'survey'));
  assert.equal(backend.state.catalog[LIBRARY].find(item => item.id === 'custom-a').ftype, 1002);
  assert.equal(backend.state.surveys.length, 0);

  failDependentWrites = false;
  const retryPlan = planImport(data, backend.state, { isAdmin: true });
  assert.deepEqual(retryPlan.ftypeRemap, { 1000: 1002 });
  const retryReport = await executeImport(retryPlan, backend);

  assert.deepEqual(retryReport.failures, []);
  assert.equal(backend.state.surveys[0].furniture[0].typeId, 1002);
  assert.equal(backend.state.layouts['f-up'].draft.furniture[0].typeId, 1002);
  assert.equal(backend.state.draft.survey.furniture[0].typeId, 1002);
});

test('earlier-format layouts become drafts only when the floor has no newer layout', async () => {
  const backend = createMemoryBackend();
  const data = buildLegacyData(legacyRaw());
  const plan = planImport(data, backend.state, { isAdmin: true });
  const earlier = plan.items.filter(item => item.id.startsWith('v1:'));

  assert.equal(earlier.find(item => item.floorId === 'library-floor-2').action, 'create');
  assert.equal(earlier.find(item => item.floorId === 'library-floor-1').action, 'skip');
  await executeImport(plan, backend);
  assert.equal(backend.state.layouts['library-floor-2'].draft.status, 'draft');
  assert.ok(backend.state.layouts['library-floor-2'].draft.regions.length > 0);
});

test('non-admins import their surveys and drafts but not the shared catalog', async () => {
  const backend = createMemoryBackend({ admin: false });
  const data = buildLegacyData(legacyRaw());
  const plan = planImport(data, backend.state, { isAdmin: false });

  // custom-a, custom-b, and the request to archive the built-in item all need an administrator.
  assert.equal(countPlan(plan).catalogItem.skip, 3);
  assert.equal(countPlan(plan).catalogPhoto.create, 0);
  const report = await executeImport(plan, backend);
  assert.deepEqual(report.failures, []);
  assert.equal(backend.state.surveys.length, 1);
  assert.equal(backend.state.catalog[LIBRARY].some(item => item.id === 'custom-a'), false);
});

test('an existing draft on the server is never overwritten by an import', () => {
  const backend = createMemoryBackend();
  backend.state.draft = { schemaVersion: 1, survey: survey('mine', 1), surveyProgressByFloor: {}, updatedAt: now };
  const plan = planImport(buildLegacyData(legacyRaw()), backend.state, { isAdmin: true });
  assert.equal(plan.items.find(item => item.kind === 'draft').action, 'exists');
});

test('backups round-trip every stored value and uploaded file', async () => {
  const raw = legacyRaw();
  const restored = parseBackup(await (await createBackup(raw, 'http://localhost:5173')).text());

  assert.deepEqual(restored.localStorage, raw.localStorage);
  assert.equal(await restored.floorPlanFiles['f-up'].blob.text(), 'png-bytes');
  assert.equal(restored.floorPlanFiles['f-up'].blob.type, 'image/png');
  assert.equal(await restored.catalogPhotos['photo-1'].blob.text(), 'photo');
  assert.throws(() => parseBackup('{"format":"other"}'), /not a BuildingUse/);
  assert.throws(() => parseBackup('nope'), /not a valid backup/);
});

test('backup parser rejects corrupt file data instead of silently omitting it', async () => {
  const backup = JSON.parse(await (await createBackup(legacyRaw(), 'http://localhost:5173')).text());
  backup.floorPlanFiles['f-up'].data = 'not-base64';

  assert.throws(() => parseBackup(JSON.stringify(backup)), /invalid encoded data/);
});
