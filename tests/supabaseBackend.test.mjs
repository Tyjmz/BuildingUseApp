import assert from 'node:assert/strict';
import test from 'node:test';
import { createSupabaseBackend } from '../src/data/supabaseBackend.ts';

test('floor deletion keeps its database row when Storage cleanup fails and can be retried', async () => {
  let storageAvailable = false;
  let deleteCalls = 0;
  const client = {
    storage: {
      from(bucket) {
        assert.equal(bucket, 'floor-plans');
        return {
          async remove(paths) {
            assert.deepEqual(paths, ['building/floor.svg']);
            return storageAvailable
              ? { data: [{ name: paths[0] }], error: null }
              : { data: null, error: { message: 'Storage temporarily unavailable.' } };
          }
        };
      }
    },
    from(table) {
      assert.equal(table, 'floors');
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  return { data: { image_path: 'building/floor.svg' }, error: null };
                }
              };
            }
          };
        },
        delete() {
          return {
            eq() {
              return {
                async select() {
                  deleteCalls += 1;
                  return { data: [{ id: 'floor-1' }], error: null };
                }
              };
            }
          };
        }
      };
    }
  };
  const backend = createSupabaseBackend(client, 'user-1');

  await assert.rejects(
    backend.deleteFloor('floor-1'),
    /Could not remove stored file.*Resolve the Storage error and retry.*temporarily unavailable/i
  );
  assert.equal(deleteCalls, 0);

  storageAvailable = true;
  await backend.deleteFloor('floor-1');
  assert.equal(deleteCalls, 1);
});

test('draft cleanup cannot target a different signed-in user', async () => {
  let deletes = 0;
  const client = {
    auth: {
      async getSession() {
        return { data: { session: { user: { id: 'user-2' } } } };
      }
    },
    from(table) {
      assert.equal(table, 'survey_drafts');
      return {
        delete() {
          return {
            async eq() {
              deletes += 1;
              return { error: null };
            }
          };
        }
      };
    }
  };
  const backend = createSupabaseBackend(client, 'user-1');
  await assert.rejects(backend.clearDraft(), /session changed/i);
  assert.equal(deletes, 0);
});
