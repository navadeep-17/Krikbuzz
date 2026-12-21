import { spawn } from 'node:child_process';
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (args) =>
  new Promise((resolve, reject) => {
    const p = spawn('docker', ['compose', ...args], { stdio: 'inherit' });
    p.on('error', reject);
    p.on('exit', (code) =>
      code === 0 ? resolve() : reject(Error(`Compose ${args.join(' ')} failed`)),
    );
  });
if (process.env.ALLOW_COMPOSE_FAULTS !== 'true')
  throw Error(
    'Set ALLOW_COMPOSE_FAULTS=true only for a disposable local/CI Compose stack. This restarts app and Redis.',
  );
const load = spawn(process.execPath, ['tests/load.js'], {
  stdio: 'inherit',
  env: { ...process.env, DURATION_MS: '60000', AUTO_RECONNECT: 'true' },
});
const finished = new Promise((resolve, reject) => {
  load.on('error', reject);
  load.on('exit', (code) =>
    code === 0 ? resolve() : reject(Error('Fault recovery load assertions failed')),
  );
});
// Mark rejected promises as observed while the orchestration continues.
void finished.catch(() => {});
try {
  await delay(5000);
  await run(['stop', 'redis']);
  await delay(5000);
  await run(['start', 'redis']);
  await delay(5000);
  await run(['restart', 'app']);
  await finished;
  const ready = await fetch(
    (process.env.BASE_URL || 'http://localhost:3000') + '/api/readiness',
  ).then((r) => r.json());
  if (ready.status !== 'ok' || !ready.redis.ready) throw Error('Dependencies did not recover');
  console.log('Redis outage and application restart recovered; all-client history verified.');
} finally {
  if (load.exitCode === null) load.kill('SIGTERM');
  await run(['start', 'redis', 'app']);
}
