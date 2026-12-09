import type { SupabaseClient } from '@supabase/supabase-js';
import type { Survey } from '../services/spaceUseService.ts';
import type { FurnitureCatalogItem } from '../services/furnitureCatalog.ts';
import type { LayoutDocument } from '../services/layoutStore.ts';
import type { DataBackend, FloorLayouts, SaveResult, Snapshot } from './backend.ts';
import {
  buildingFromRow,
  catalogFromRow,
  catalogToRow,
  floorFromRow,
  floorPlanContentType,
  floorToRow,
  layoutToDraftRow,
  surveyToRow
} from './rowMapping.ts';
import type { BuildingRow, CatalogRow, FloorRow } from './rowMapping.ts';

const FLOOR_PLAN_BUCKET = 'floor-plans';
const CATALOG_PHOTO_BUCKET = 'catalog-photos';
const PAGE_SIZE = 1000;

type DbError = { message: string; code?: string; statusCode?: string | number } | null;

function fail(error: NonNullable<DbError>, fallback: string): never {
  if (error.code === '42501' || /row-level security/i.test(error.message)) {
    throw new Error('You do not have permission to do that.');
  }
  throw new Error(error.message || fallback);
}

function isDuplicateObject(error: NonNullable<DbError>): boolean {
  return String(error.statusCode) === '409' || /already exists|duplicate/i.test(error.message);
}

async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: DbError }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) fail(error, 'Could not load shared data.');
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_SIZE) return rows;
  }
}

/** Reads and writes the shared workspace in Supabase. Row-level security is the real access control. */
export function createSupabaseBackend(client: SupabaseClient, signedInUserId: string): DataBackend {
  async function userId(): Promise<string> {
    const { data } = await client.auth.getSession();
    const id = data.session?.user.id;
    if (!id || id !== signedInUserId) throw new Error('Your session changed. Sign in again to use shared data.');
    return id;
  }

  async function removeObjects(bucket: string, paths: string[]): Promise<void> {
    if (!paths.length) return;
    const { error } = await client.storage.from(bucket).remove(paths);
    if (error) {
      throw new Error(
        `Could not remove stored file(s) from ${bucket}: ${paths.join(', ')}. ` +
        `Resolve the Storage error and retry the operation. ${error.message}`
      );
    }
  }

  async function loadSurveys(): Promise<Survey[]> {
    const rows = await fetchAll<{ data: Survey }>((from, to) =>
      client.from('surveys').select('data').order('created_at', { ascending: false }).range(from, to)
    );
    return rows.map(row => row.data);
  }

  return {
    loadSurveys,

    async loadAll(): Promise<Snapshot> {
      const id = await userId();
      const [buildings, floors, layoutRows, surveys, catalogRows, draftResult] = await Promise.all([
        fetchAll<BuildingRow>((from, to) =>
          client.from('buildings').select('id,name').order('created_at').order('id').range(from, to)
        ),
        fetchAll<FloorRow>((from, to) =>
          client.from('floors').select('*').order('created_at').order('id').range(from, to)
        ),
        fetchAll<{ floor_id: string; status: string; version: number; data: LayoutDocument }>(
          (from, to) => client.from('layouts').select('floor_id,status,version,data').order('id').range(from, to)
        ),
        loadSurveys(),
        fetchAll<CatalogRow>((from, to) =>
          client.from('furniture_catalog_items').select('*').order('ftype').range(from, to)
        ),
        client.from('survey_drafts').select('data').eq('user_id', id).maybeSingle()
      ]);
      if (draftResult.error) fail(draftResult.error, 'Could not load your survey draft.');

      const buildingNames = new Map(buildings.map(row => [row.id, row.name]));
      const layouts: Record<string, FloorLayouts> = {};
      for (const row of layoutRows) {
        const entry = layouts[row.floor_id] ?? (layouts[row.floor_id] = {});
        if (row.status === 'draft') entry.draft = row.data;
        else if ((entry.published?.version ?? -1) < row.version) entry.published = row.data;
      }
      const catalog: Record<string, FurnitureCatalogItem[]> = {};
      for (const row of catalogRows) {
        (catalog[row.workspace_id] ??= []).push(catalogFromRow(row));
      }
      return {
        buildings: buildings.map(buildingFromRow),
        floors: floors.map(row => floorFromRow(row, buildingNames.get(row.building_id) ?? '')),
        layouts,
        surveys,
        catalog,
        draft: (draftResult.data?.data as Snapshot['draft']) ?? null
      };
    },

    async insertBuilding(building, ifMissing = false): Promise<SaveResult> {
      const row = { id: building.id, name: building.name, created_by: await userId() };
      if (!ifMissing) {
        const { error } = await client.from('buildings').insert(row);
        if (error) fail(error, 'Could not create the building.');
        return 'created';
      }
      const { data, error } = await client
        .from('buildings').upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select('id');
      if (error) fail(error, 'Could not create the building.');
      return data?.length ? 'created' : 'exists';
    },

    async insertFloor(floor, file, ifMissing = false): Promise<SaveResult> {
      let uploaded = false;
      if (file && floor.imagePath) {
        const { error } = await client.storage.from(FLOOR_PLAN_BUCKET).upload(floor.imagePath, file, {
          contentType: floorPlanContentType(floor.imagePath),
          upsert: false
        });
        if (error) {
          if (!isDuplicateObject(error as NonNullable<DbError>)) fail(error as NonNullable<DbError>, 'Could not upload the floor plan.');
        } else {
          uploaded = true;
        }
      }
      const row = { ...floorToRow(floor), created_by: await userId() };
      const result = ifMissing
        ? await client.from('floors').upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select('id')
        : await client.from('floors').insert(row).select('id');
      if (result.error) {
        if (uploaded && floor.imagePath) await removeObjects(FLOOR_PLAN_BUCKET, [floor.imagePath]);
        if (ifMissing && result.error.code === '23505') return 'exists';
        if (result.error.code === '23505') {
          throw new Error('This building already has a floor with that name.');
        }
        fail(result.error, 'Could not add the floor.');
      }
      return result.data?.length ? 'created' : 'exists';
    },

    async deleteBuilding(buildingId) {
      const { data: floors, error: floorError } = await client
        .from('floors').select('image_path').eq('building_id', buildingId);
      if (floorError) fail(floorError, 'Could not delete the building.');
      await removeObjects(
        FLOOR_PLAN_BUCKET,
        (floors ?? []).flatMap(row => row.image_path ? [row.image_path as string] : [])
      );
      const { data, error } = await client.from('buildings').delete().eq('id', buildingId).select('id');
      if (error) fail(error, 'Could not delete the building.');
      if (!data?.length) throw new Error('Only administrators can delete buildings, or it no longer exists.');
    },

    async deleteFloor(floorId) {
      const { data: floor, error: floorError } = await client
        .from('floors').select('image_path').eq('id', floorId).maybeSingle();
      if (floorError) fail(floorError, 'Could not delete the floor.');
      if (floor?.image_path) await removeObjects(FLOOR_PLAN_BUCKET, [floor.image_path as string]);
      const { data, error } = await client.from('floors').delete().eq('id', floorId).select('id');
      if (error) fail(error, 'Could not delete the floor.');
      if (!data?.length) throw new Error('Only administrators can delete floors, or it no longer exists.');
    },

    async downloadFloorPlan(path) {
      const { data, error } = await client.storage.from(FLOOR_PLAN_BUCKET).download(path);
      return error ? null : data;
    },

    async saveLayoutDraft(floorId, layout, ifMissing = false): Promise<SaveResult> {
      const row = {
        ...layoutToDraftRow(floorId, layout),
        updated_by: await userId(),
        updated_at: new Date().toISOString()
      };
      const { data, error } = await client
        .from('layouts').upsert(row, { onConflict: 'id', ignoreDuplicates: ifMissing }).select('id');
      if (error) fail(error, 'Could not save the layout draft.');
      return ifMissing && !data?.length ? 'exists' : 'created';
    },

    async publishLayout(floorId, layout) {
      const { data, error } = await client.rpc('publish_layout', {
        p_floor_id: floorId,
        p_layout_id: layout.id,
        p_data: layout
      });
      if (error) fail(error, 'Could not publish the layout.');
      const row = Array.isArray(data) ? data[0] : data;
      return row.data as LayoutDocument;
    },

    async upsertSurvey(survey, ifMissing = false): Promise<SaveResult> {
      const { data, error } = await client
        .from('surveys')
        .upsert(surveyToRow(survey), { onConflict: 'id', ignoreDuplicates: ifMissing })
        .select('id');
      if (error) fail(error, 'Could not save the survey.');
      return ifMissing && !data?.length ? 'exists' : 'created';
    },

    async saveDraft(draft, ifMissing = false): Promise<SaveResult> {
      const row = { user_id: await userId(), data: draft, updated_at: new Date().toISOString() };
      const { data, error } = await client
        .from('survey_drafts')
        .upsert(row, { onConflict: 'user_id', ignoreDuplicates: ifMissing })
        .select('user_id');
      if (error) fail(error, 'Could not save the survey draft.');
      return ifMissing && !data?.length ? 'exists' : 'created';
    },

    async clearDraft() {
      const { error } = await client.from('survey_drafts').delete().eq('user_id', await userId());
      if (error) fail(error, 'Could not discard the survey draft.');
    },

    async insertCatalogItem(workspaceId, item, ifMissing = false) {
      const row = catalogToRow(workspaceId, item);
      const result = ifMissing
        ? await client
            .from('furniture_catalog_items')
            .upsert(row, { onConflict: 'id', ignoreDuplicates: true })
            .select('*')
        : await client.from('furniture_catalog_items').insert(row).select('*');
      if (result.error) fail(result.error, 'Could not save the catalog item.');
      const stored = result.data?.[0] as CatalogRow | undefined;
      return stored ? catalogFromRow(stored) : null;
    },

    async updateCatalogItem(workspaceId, item) {
      const row = catalogToRow(workspaceId, item);
      const { id, workspace_id: _workspace, created_at: _created, ...changes } = row;
      const { ftype: _ftype, ...updatable } = changes as typeof changes & { ftype?: number };
      const { data, error } = await client
        .from('furniture_catalog_items')
        .update(updatable)
        .eq('id', id)
        .eq('workspace_id', workspaceId)
        .select('id');
      if (error) fail(error, 'Could not update the catalog item.');
      if (!data?.length) throw new Error('Only administrators can edit the catalog, or the item no longer exists.');
    },

    async deleteCatalogItem(workspaceId, item) {
      await userId();
      if (item.active) throw new Error('Archive this furniture item before permanently deleting it.');
      const { data, error } = await client
        .from('furniture_catalog_items')
        .delete()
        .eq('id', item.id)
        .eq('workspace_id', workspaceId)
        .select('id');
      if (error) fail(error, 'Could not permanently delete the catalog item.');
      if (!data?.length) throw new Error('Only administrators can delete the catalog item, or it no longer exists.');
      if (item.imageKey) await removeObjects(CATALOG_PHOTO_BUCKET, [item.imageKey]);
    },

    async uploadCatalogPhoto(key, file, ifMissing = false): Promise<SaveResult> {
      const { error } = await client.storage.from(CATALOG_PHOTO_BUCKET).upload(key, file, {
        contentType: file.type || undefined,
        upsert: false
      });
      if (error) {
        if (ifMissing && isDuplicateObject(error as NonNullable<DbError>)) return 'exists';
        fail(error as NonNullable<DbError>, 'Could not save the catalog photo.');
      }
      return 'created';
    },

    async downloadCatalogPhoto(key) {
      const { data, error } = await client.storage.from(CATALOG_PHOTO_BUCKET).download(key);
      return error ? null : data;
    }
  };
}
