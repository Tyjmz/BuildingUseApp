import type { LegacyBlob, LegacyRaw } from './legacyData.ts';

const FORMAT = 'buildinguse-local-backup';

type BackupBlob = { name?: string; type: string; data: string };
type BackupFile = {
  format: typeof FORMAT;
  version: 1;
  createdAt: string;
  origin: string;
  localStorage: Record<string, string>;
  floorPlanFiles: Record<string, BackupBlob>;
  catalogPhotos: Record<string, BackupBlob>;
};

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function base64ToBlob(data: string, type: string): Blob {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data)) {
    throw new Error('A file in that backup has invalid encoded data.');
  }
  let binary: string;
  try {
    binary = atob(data);
  } catch {
    throw new Error('A file in that backup has invalid encoded data.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function encodeFiles(files: Record<string, LegacyBlob>): Promise<Record<string, BackupBlob>> {
  const entries = await Promise.all(Object.entries(files).map(async ([id, file]) => [
    id,
    { name: file.name, type: file.blob.type, data: await blobToBase64(file.blob) }
  ] as const));
  return Object.fromEntries(entries);
}

function decodeFiles(files: unknown): Record<string, LegacyBlob> {
  if (!isRecord(files)) throw new Error('A file collection in that backup is missing or invalid.');
  return Object.fromEntries(Object.entries(files).map(([id, value]) => {
    if (
      !isRecord(value) ||
      typeof value.data !== 'string' ||
      typeof value.type !== 'string' ||
      (value.name !== undefined && typeof value.name !== 'string')
    ) {
      throw new Error('A file entry in that backup is invalid.');
    }
    return [id, {
      name: value.name as string | undefined,
      blob: base64ToBlob(value.data, value.type)
    }];
  }));
}

async function assertBackupMatches(source: LegacyRaw, restored: LegacyRaw): Promise<void> {
  const sourceKeys = Object.keys(source.localStorage).sort();
  const restoredKeys = Object.keys(restored.localStorage).sort();
  if (
    sourceKeys.length !== restoredKeys.length ||
    sourceKeys.some((key, index) => key !== restoredKeys[index] || source.localStorage[key] !== restored.localStorage[key])
  ) {
    throw new Error('The generated backup did not preserve all local storage data.');
  }

  for (const collection of ['floorPlanFiles', 'catalogPhotos'] as const) {
    const expected = source[collection];
    const actual = restored[collection];
    const expectedKeys = Object.keys(expected).sort();
    const actualKeys = Object.keys(actual).sort();
    if (expectedKeys.length !== actualKeys.length || expectedKeys.some((key, index) => key !== actualKeys[index])) {
      throw new Error('The generated backup did not preserve all uploaded files.');
    }
    for (const key of expectedKeys) {
      const expectedFile = expected[key];
      const actualFile = actual[key];
      if (
        expectedFile.name !== actualFile.name ||
        expectedFile.blob.type !== actualFile.blob.type ||
        expectedFile.blob.size !== actualFile.blob.size
      ) {
        throw new Error('The generated backup did not preserve an uploaded file.');
      }
      const [expectedBytes, actualBytes] = await Promise.all([
        expectedFile.blob.arrayBuffer(),
        actualFile.blob.arrayBuffer()
      ]);
      const expectedView = new Uint8Array(expectedBytes);
      const actualView = new Uint8Array(actualBytes);
      if (expectedView.some((byte, index) => byte !== actualView[index])) {
        throw new Error('The generated backup did not preserve an uploaded file.');
      }
    }
  }
}

/** Packs everything from the old browser storage, including uploaded files, into one downloadable JSON file. */
export async function createBackup(raw: LegacyRaw, origin: string): Promise<Blob> {
  const backup: BackupFile = {
    format: FORMAT,
    version: 1,
    createdAt: new Date().toISOString(),
    origin,
    localStorage: raw.localStorage,
    floorPlanFiles: await encodeFiles(raw.floorPlanFiles),
    catalogPhotos: await encodeFiles(raw.catalogPhotos)
  };
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  await assertBackupMatches(raw, parseBackup(await blob.text()));
  return blob;
}

export function parseBackup(text: string): LegacyRaw {
  let value: Partial<BackupFile>;
  try {
    value = JSON.parse(text) as Partial<BackupFile>;
  } catch {
    throw new Error('That file is not a valid backup.');
  }
  if (
    value?.format !== FORMAT ||
    value.version !== 1 ||
    !isRecord(value.localStorage) ||
    Object.values(value.localStorage).some(entry => typeof entry !== 'string')
  ) {
    throw new Error('That file is not a BuildingUse local-data backup.');
  }
  return {
    localStorage: value.localStorage as Record<string, string>,
    floorPlanFiles: decodeFiles(value.floorPlanFiles),
    catalogPhotos: decodeFiles(value.catalogPhotos)
  };
}
