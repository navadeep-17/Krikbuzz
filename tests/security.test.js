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
