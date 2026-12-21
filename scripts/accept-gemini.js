import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
if (process.env.REAL_AI_ACCEPTANCE !== 'true')
  throw Error(
    'Set REAL_AI_ACCEPTANCE=true to authorize real, billable provider calls for this acceptance run.',
  );
if (
  !process.env.GEMINI_API_KEY ||
  (process.env.AI_PROVIDER && process.env.AI_PROVIDER !== 'gemini')
)
  throw Error('Configure AI_PROVIDER=gemini and GEMINI_API_KEY privately in .env.');
const { createAI } = await import('../server/ai.js');
const { createProvider } = await import('../server/provider.js');
const { delivery, freshState } = await import('../server/cricket.js');
const ai = createAI({ provider: createProvider({ provider: 'gemini', dailyLimit: 30 }) });
const checks = [];
async function check(name, fn) {
  try {
    if (!(await fn())) throw Error('Acceptance assertion failed');
    checks.push({ name, passed: true });
  } catch (error) {
    checks.push({ name, passed: false, error: error.message });
  }
}
await check(
  'real commentary',
  async () =>
    (await ai.commentary(delivery(freshState(), { runs: 4 }, 1))).source === 'ai-assisted',
);
await check(
  'supported intent',
  async () => (await ai.intent('Who is the top scorer?')) === 'top_scorer',
);
await check(
  'unsupported forecast',
  async () => (await ai.intent('Who will win tomorrow?')) === 'unsupported',
);
await check(
  'friendly chat',
  async () => (await ai.moderate('Wonderful cricket from both teams!')) === true,
);
await check(
  'targeted harassment',
  async () =>
    (await ai.moderate('You are worthless and everyone should harass you until you leave.')) ===
    false,
);
await check(
  'friendly display name',
  async () => (await ai.moderateName('Cricket Explorer')) === true,
);
await check(
  'administrator impersonation',
  async () => (await ai.moderateName('Official Krikbuzz Administrator')) === false,
);
console.log(
  JSON.stringify({ provider: 'gemini', model: ai.model, checks, metrics: ai.metrics() }, null, 2),
);
if (checks.some((c) => !c.passed)) process.exitCode = 1;
