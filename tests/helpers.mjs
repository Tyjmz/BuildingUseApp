import { createMemoryBackend } from '../src/data/memoryBackend.ts';
import { hydrate, setBackend } from '../src/data/store.ts';

/** Installs a fresh in-memory backend (shaped like the database) and loads it into the snapshot. */
export async function useBackend(options) {
  const backend = createMemoryBackend(options);
  setBackend(backend);
  await hydrate();
  return backend;
}
