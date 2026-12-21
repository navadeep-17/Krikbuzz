import { WebSocket } from 'ws';
import { once } from 'node:events';
const base = process.env.BASE_URL || 'http://localhost:3000';
const clients = Number(process.env.CLIENTS || 50),
  duration = Number(process.env.DURATION_MS || 15000);
const initial = await fetch(`${base}/api/matches/demo`).then((r) => r.json());
const fans = [];
let failed = false;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function connect(fan, index) {
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${fan.seq}`);
  fan.ws = ws;
  ws.on('message', (raw) => {
    const ball = JSON.parse(raw);
    if (ball.type !== 'ball') return;
    if (ball.seq !== fan.seq + 1) {
      failed = true;
      console.error(`Client ${index}: expected ${fan.seq + 1}, received ${ball.seq}`);
    }
    fan.seq = ball.seq;
    fan.seen.push(ball.seq);
    if (!ball.replay) fan.latencies.push(Date.now() - Date.parse(ball.createdAt));
  });
  ws.on('error', (error) => {
    failed = true;
    console.error(`Client ${index}: ${error.message}`);
  });
  await once(ws, 'open');
}
try {
  for (let index = 0; index < clients; index++) {
    const fan = { seq: initial.seq, seen: [], latencies: [] };
    fans.push(fan);
    await connect(fan, index);
  }
  await wait(duration / 3);
  const reconnecting = fans
    .map((fan, index) => ({ fan, index }))
    .filter(({ index }) => index % 5 === 0);
  for (const { fan } of reconnecting) fan.ws.terminate();
  await wait(duration / 3);
  await Promise.all(reconnecting.map(({ fan, index }) => connect(fan, index)));
  await wait(duration / 3);
  const snapshot = await fetch(`${base}/api/matches/demo`).then((r) => r.json());
  const deadline = Date.now() + 5000;
  while (fans.some((fan) => fan.seq < snapshot.seq) && Date.now() < deadline) await wait(20);
  const expected = Array.from(
    { length: snapshot.seq - initial.seq },
    (_, index) => initial.seq + index + 1,
  );
  const latencies = fans.flatMap((fan) => fan.latencies).sort((a, b) => a - b);
  const result = {
    clients,
    reconnectedClients: reconnecting.length,
    fromSeq: initial.seq,
    toSeq: snapshot.seq,
    deliveriesPerFan: expected.length,
    everyBallToEveryFan: fans.every(
      (fan) =>
        JSON.stringify(fan.seen.filter((seq) => seq <= snapshot.seq)) === JSON.stringify(expected),
    ),
    allCaughtUp: fans.every((fan) => fan.seq >= snapshot.seq),
    maxLiveLatencyMs: latencies.at(-1),
    p95LiveLatencyMs: latencies[Math.floor(latencies.length * 0.95)],
  };
  console.log(JSON.stringify(result, null, 2));
  if (
    failed ||
    !result.everyBallToEveryFan ||
    !result.allCaughtUp ||
    !latencies.length ||
    result.maxLiveLatencyMs >= 1000
  )
    process.exitCode = 1;
} finally {
  fans.forEach((fan) => fan.ws?.terminate());
}
