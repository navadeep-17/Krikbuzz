import { existsSync } from 'node:fs';
if (existsSync('.env')) process.loadEnvFile('.env');
const { openDB } = await import('./db.js');
const { createApp } = await import('./app.js');
const { hashPassword } = await import('./auth.js');
const { log } = await import('./log.js');
const { randomUUID } = await import('node:crypto');
process.on('unhandledRejection', (error) =>
  log.error('Unhandled rejection', { error: error?.message || String(error) }),
);
if (process.env.NODE_ENV === 'production') {
  if (!process.env.REDIS_URL) throw new Error('Production requires REDIS_URL');
  if (
    !(process.env.AI_PROVIDER && process.env.AI_PROVIDER !== 'gemini'
      ? process.env.AI_API_KEY
      : process.env.GEMINI_API_KEY)
  )
    throw new Error('Production requires a real AI provider API key.');
}
const db = await openDB();
async function provision(email, password, name, role) {
  if (!email || !password) return;
  if (password.length < 12)
    throw new Error('Provisioned passwords must be at least 12 characters.');
  await db.query(
    'INSERT INTO users(id,email,name,password,role,name_approved) VALUES($1,$2,$3,$4,$5,TRUE) ON CONFLICT(email) DO NOTHING',
    [randomUUID(), email.toLowerCase(), name, await hashPassword(password), role],
  );
}
await provision(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD, 'Match Admin', 'admin');
if (process.env.SEED_DEMO_USERS === 'true' && process.env.NODE_ENV !== 'production') {
  await provision('fan@krikbuzz.local', 'CricketFan!2026', 'Cricket Fan', 'fan');
  await provision('admin@krikbuzz.local', 'CricketAdmin!2026', 'Demo Admin', 'admin');
}
const runtime = await createApp({ db });
const port = Number(process.env.PORT || 3000);
runtime.server.listen(port, '0.0.0.0', () =>
  log.info(`Krikbuzz Live is listening on http://localhost:${port}`),
);
let closing = false;
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    const timeout = setTimeout(() => process.exit(1), 10000);
    timeout.unref();
    await runtime.close();
    await db.close();
    clearTimeout(timeout);
    process.exit(0);
  });
