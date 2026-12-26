import { createApp } from '../../server/app.js';
import { testDB } from '../helpers.js';
const db = await testDB({ embedded: true });
// Explicit automated-test adapter; never loaded by production entrypoints.
const ai = {
  enabled: true,
  model: 'browser-test-only',
  commentary: async (ball) => ({ text: `${ball.batter}: ${ball.runs} runs.`, source: 'test' }),
  moderate: async (text) => !text.includes('blocked-test-abuse'),
  intent: async () => 'score',
};
const app = await createApp({ db, ai, interval: 1000, seedCount: 700 });
app.server.listen(Number(process.env.PORT || 3100), '127.0.0.1');
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, async () => {
    await app.close();
    await db.close();
    process.exit(0);
  });
