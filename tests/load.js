import { WebSocket } from 'ws';
const base = process.env.BASE_URL || 'http://localhost:3000';
const clients = Number(process.env.CLIENTS || 50),
  duration = Number(process.env.DURATION_MS || 15000);
const initial = await fetch(`${base}/api/matches/demo`).then((r) => r.json());
const fans = [];
let failed = false;
try {
  for (let i = 0; i < clients; i++) {
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${initial.seq}`);
    const fan = { ws, seq: initial.seq, seen: [], latencies: [] };
    fans.push(fan);
    ws.on('message', (raw) => {
      const b = JSON.parse(raw);
      if (b.type !== 'ball') return;
      if (b.seq !== fan.seq + 1) {
        failed = true;
        console.error(`Client ${i}: expected ${fan.seq + 1}, received ${b.seq}`);
      }
      fan.seq = b.seq;
      fan.seen.push(b.seq);
      fan.latencies.push(Date.now() - Date.parse(b.createdAt));
    });
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    });
  }
  await new Promise((r) => setTimeout(r, duration));
  const min = Math.min(...fans.map((f) => f.seq));
  const max = Math.max(...fans.map((f) => f.seq));
  const latencies = fans.flatMap((f) => f.latencies).sort((a, b) => a - b);
  const result = {
    clients,
    deliveriesPerFan: Math.min(...fans.map((f) => f.seen.length)),
    allCaughtUp: min === max,
    maxLatencyMs: latencies.at(-1),
    p95LatencyMs: latencies[Math.floor(latencies.length * 0.95)],
  };
  console.log(JSON.stringify(result, null, 2));
  if (failed || min !== max || !latencies.length || result.maxLatencyMs >= 1000)
    process.exitCode = 1;
} finally {
  fans.forEach((f) => f.ws.terminate());
}
