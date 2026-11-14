import assert from 'node:assert/strict';
import test from 'node:test';
import { createId } from '../src/services/createId.ts';

test('createId uses randomUUID when available', () => {
  const id = createId({
    randomUUID: () => 'native-uuid',
    getRandomValues: () => {
      throw new Error('randomUUID should be preferred');
    }
  });

  assert.equal(id, 'native-uuid');
});

test('createId generates a UUID when randomUUID is unavailable', () => {
  const id = createId({
    getRandomValues: bytes => {
      bytes.fill(0);
      return bytes;
    }
  });

  assert.equal(id, '00000000-0000-4000-8000-000000000000');
});
