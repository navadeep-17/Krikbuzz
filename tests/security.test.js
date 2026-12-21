import test from 'node:test';
import assert from 'node:assert/strict';
import { localCounter } from '../server/limits.js';
import { createAI } from '../server/ai.js';
test('local admission expires windows without clearing active limits', () => {
  const count = localCounter();
  assert.equal(count('a', 1000, 0), 1);
  assert.equal(count('a', 1000, 5), 2);
  assert.equal(count('b', 1000, 6), 1);
  assert.equal(count('a', 1000, 500), 3);
  assert.equal(count('a', 1000, 1001), 1);
});
test('moderation rejects normalized and zero-width abuse before provider use', async () => {
  let calls = 0;
  const ai = createAI({
    provider: {
      enabled: true,
      model: 'test',
      json: async () => {
        calls++;
        return { allowed: true };
      },
    },
  });
  for (const text of ['f\u200buck you', 'ｆｕｃｋ you', 'kill yourself'])
    assert.equal(await ai.moderate(text), false);
  assert.equal(calls, 0);
  assert.equal(await ai.moderate('Great batting!'), true);
  assert.equal(calls, 1);
});
test('display names require approval and legacy unreviewed names never display publicly', async () => {
  const { approveName, publicName } = await import('../server/names.js');
  const ai = createAI({ provider: { enabled: true, json: async () => ({ allowed: true }) } });
  await assert.rejects(approveName('f\u200buck you', ai), (e) => e.status === 422);
  assert.equal(await approveName('Friendly Fan', ai), 'Friendly Fan');
  assert.equal(publicName({ name: 'unreviewed abuse', name_approved: false }), 'Cricket fan');
  assert.equal(publicName({ name: 'Friendly Fan', name_approved: true }), 'Friendly Fan');
  await assert.rejects(
    approveName('Ordinary name', {
      moderateName: async () => {
        throw Error('offline');
      },
    }),
    (e) => e.status === 503,
  );
});
