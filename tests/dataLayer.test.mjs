import assert from 'node:assert/strict';
import test from 'node:test';
import { assetUrl, resolveStoredAssetUrl } from '../src/services/assetUrl.ts';
import { catalogFromRow, catalogToRow, floorFromRow, floorPlanExtension, floorPlanStoragePath, surveyToRow } from '../src/data/rowMapping.ts';

test('asset URLs respect the deployment base path', () => {
  assert.equal(assetUrl('assets/logo.svg', '/'), '/assets/logo.svg');
  assert.equal(assetUrl('/assets/logo.svg', '/my-repo/'), '/my-repo/assets/logo.svg');
  assert.equal(assetUrl('assets/logo.svg', '/my-repo'), '/my-repo/assets/logo.svg');
  assert.equal(assetUrl('https://example.com/a.svg', '/my-repo/'), 'https://example.com/a.svg');
  assert.equal(resolveStoredAssetUrl('/assets/icons/x.svg', '/my-repo/'), '/my-repo/assets/icons/x.svg');
  assert.equal(resolveStoredAssetUrl('data:image/png;base64,AA', '/my-repo/'), 'data:image/png;base64,AA');
});

test('rows map to app records without losing optional catalog fields', () => {
  const item = {
    id: 'a', ftype: 1000, name: 'Pod', shape: 'square', color: '#112233', capacity: 2,
    modelNumber: 'M1', dimensionsCm: { widthCm: 1, depthCm: 2 }, imageKey: 'k',
    supersedesFtype: 999, aliasesFtypes: [998], active: true, createdAt: 't', updatedAt: 'u'
  };
  const row = { ...catalogToRow('ws', item), workspace_id: 'ws' };
  assert.deepEqual(catalogFromRow({ ...row, map_icon: null }), item);
  assert.equal('ftype' in catalogToRow('ws', { ...item, ftype: undefined }), false);

  const floor = floorFromRow({
    id: 'library-floor-1', building_id: 'b', name: 'Floor 1', is_built_in: true, legacy_id: 1,
    static_image: 'assets/floorplans/libraryfloor1.svg', image_path: null
  }, 'Library');
  assert.equal(floor.id, 1);
  assert.equal(floor.stableId, 'library-floor-1');
  assert.equal(floor.imagePath, undefined);
});

test('survey rows mirror key columns and keep the whole record', () => {
  const survey = { id: 's', title: 'T', surveyor: 'Sam', createdAt: 'c', floorId: 1, floorName: 'F', furniture: [] };
  const row = surveyToRow(survey);
  assert.equal(row.floor_id, '1');
  assert.equal(row.surveyor_name, 'Sam');
  assert.equal(row.data, survey);
  assert.equal('created_by' in row, false);
});

test('floor plan storage paths follow bucket naming and normalize jpeg', () => {
  assert.equal(floorPlanExtension('image/jpeg', 'x.jpeg'), 'jpg');
  assert.equal(floorPlanExtension('', 'plan.PNG'), 'png');
  assert.equal(floorPlanStoragePath('b', 'f', 'svg'), 'b/f.svg');
});
