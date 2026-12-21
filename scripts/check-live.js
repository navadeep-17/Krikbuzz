const base = process.env.BASE_URL || 'http://localhost:3000';
async function get(path) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(8000) });
  const body = await response.json();
  if (!response.ok) throw Error(`${path}: ${JSON.stringify(body)}`);
  return body;
}
try {
  const health = await get('/api/health');
  if (health.status !== 'ok') throw Error('Unexpected health contract');
  const before = await get('/api/readiness');
  await new Promise((resolve) => setTimeout(resolve, 4000));
  const after = await get('/api/readiness');
  if (after.demo.seq <= before.demo.seq) throw Error('The demo sequence did not advance');
  console.log(
    JSON.stringify(
      {
        status: 'ok',
        fromSeq: before.demo.seq,
        toSeq: after.demo.seq,
        lastBallAgeMs: after.demo.lastBallAgeMs,
        redis: after.redis,
        ai: after.ai,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
