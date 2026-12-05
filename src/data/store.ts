import type { DataBackend, Snapshot } from './backend.ts';

export function emptySnapshot(): Snapshot {
  return { buildings: [], floors: [], layouts: {}, surveys: [], catalog: {}, draft: null };
}

let backend: DataBackend | null = null;
let snapshot: Snapshot = emptySnapshot();
const listeners = new Set<() => void>();

export function setBackend(next: DataBackend | null): void {
  backend = next;
  snapshot = emptySnapshot();
}

export function requireBackend(): DataBackend {
  if (!backend) throw new Error('You must be signed in to use shared data.');
  return backend;
}

/** Live snapshot; services mutate it after a successful backend write. */
export function getSnapshot(): Snapshot {
  return snapshot;
}

export function resetSnapshot(): void {
  snapshot = emptySnapshot();
  notify();
}

export async function hydrate(): Promise<void> {
  snapshot = await requireBackend().loadAll();
  notify();
}

export async function refreshSurveys(): Promise<void> {
  snapshot.surveys = await requireBackend().loadSurveys();
  notify();
}

export function notify(): void {
  listeners.forEach(listener => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
