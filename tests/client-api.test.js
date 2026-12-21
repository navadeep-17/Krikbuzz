import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/api.js';
test('client preserves bearer contract and server error statuses', async () => {
  const result = await api('/api/matches/demo/chat', {
    token: 'test-session',
    body: { text: 'Nice shot' },
    request: async (path, options) => {
      assert.equal(path, '/api/matches/demo/chat');
      assert.equal(options.headers.Authorization, 'Bearer test-session');
      assert.equal(options.method, 'POST');
      assert.deepEqual(JSON.parse(options.body), { text: 'Nice shot' });
      return Response.json({ message: { text: 'Nice shot' } });
    },
  });
  assert.equal(result.message.text, 'Nice shot');
  await assert.rejects(
    api('/api/ask', {
      request: async () => Response.json({ error: 'Sign in again' }, { status: 401 }),
    }),
    (error) => error.status === 401 && error.message === 'Sign in again',
  );
});
test('client requests have a real deadline and readable non-JSON outage errors', async () => {
  const stalled = (_url, { signal }) =>
    new Promise((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
  await assert.rejects(api('/api/matches', { timeoutMs: 10, request: stalled }), /timed out/);
  await assert.rejects(
    api('/api/matches', {
      request: async () => new Response('<html>Unavailable</html>', { status: 503 }),
    }),
    (error) => error.status === 503 && /temporarily unavailable/.test(error.message),
  );
});
