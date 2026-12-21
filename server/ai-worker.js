import { randomUUID } from 'node:crypto';
import { TEAMS } from './cricket.js';
export function inningsHighlights(ball) {
  const s = ball.state;
  const batters = Object.values(s.batters).sort((a, b) => b.runs - a.runs);
  const leaders = batters.filter((b) => b.runs === batters[0]?.runs);
  const candidates = [
    `${TEAMS[s.batting].name} finished on ${s.runs}/${s.wickets} in ${s.overs} overs.`,
    leaders.length
      ? `${leaders.map((b) => b.name).join(' and ')} ${leaders.length > 1 ? 'jointly led' : 'led'} with ${leaders[0].runs} runs${leaders.length > 1 ? ' each' : ''}.`
      : 'No batter faced a delivery.',
    `${batters.reduce((n, b) => n + b.fours, 0)} fours and ${batters.reduce((n, b) => n + b.sixes, 0)} sixes in the innings.`,
  ];
  const bowlers = Object.values(s.bowlers).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  if (bowlers.length)
    candidates.push(
      `${bowlers[0].name} took ${bowlers[0].wickets} wickets for ${bowlers[0].runs} runs.`,
    );
  candidates.push(`The final over contributed ${ball.completedOverRuns} runs.`);
  return candidates;
}
export function createAIWorker(
  db,
  hub,
  ai,
  { concurrency = 2, leaseMs = 15000, retryMs = 30000, maxAttempts = 5 } = {},
) {
  const owner = randomUUID();
  let timer,
    stopped = false,
    running = null;
  async function run(job) {
    let result,
      fallback = false;
    try {
      if (job.kind === 'commentary') {
        result = await ai.commentary(job.payload);
        fallback = ai.enabled && result.source === 'template';
      } else {
        const candidates = inningsHighlights(job.payload);
        result = ai.summary
          ? await ai.summary(candidates)
          : { highlights: candidates.slice(0, 3), source: 'stored-data' };
        fallback = ai.enabled && !!ai.summary && result.source === 'stored-data';
      }
      let committed = false;
      await db.transaction(async (tx) => {
        // A worker whose lease was reclaimed must never overwrite a newer result.
        const {
          rows: [owned],
        } = await tx.query(
          'SELECT * FROM ai_jobs WHERE match_id=$1 AND seq=$2 AND kind=$3 FOR UPDATE',
          [job.match_id, job.seq, job.kind],
        );
        if (owned?.owner !== owner || owned.status !== 'running') return;
        if (job.kind === 'commentary') {
          await tx.query(
            "UPDATE balls SET payload=jsonb_set(jsonb_set(payload,'{commentary}',$1::jsonb),'{commentarySource}',$2::jsonb) WHERE match_id=$3 AND seq=$4",
            [JSON.stringify(result.text), JSON.stringify(result.source), job.match_id, job.seq],
          );
        } else {
          const summary = { innings: job.payload.innings, ...result };
          await tx.query(
            'INSERT INTO summaries(match_id,innings,payload) VALUES($1,$2,$3) ON CONFLICT(match_id,innings) DO UPDATE SET payload=EXCLUDED.payload',
            [job.match_id, job.payload.innings, JSON.stringify(summary)],
          );
        }
        const status = fallback ? (job.attempts >= maxAttempts ? 'failed' : 'pending') : 'done';
        await tx.query(
          "UPDATE ai_jobs SET status=$1,available_at=$2,finished_at=CASE WHEN $1='done' THEN $6::bigint ELSE NULL END,lease_until=0,owner=NULL WHERE match_id=$3 AND seq=$4 AND kind=$5",
          [
            status,
            Date.now() + retryMs * 2 ** Math.min(job.attempts - 1, 4),
            job.match_id,
            job.seq,
            job.kind,
            Date.now(),
          ],
        );
        committed = true;
      });
      if (committed)
        await hub.publish(
          job.match_id,
          job.kind === 'commentary'
            ? {
                type: 'commentary',
                seq: job.seq,
                commentary: result.text,
                commentarySource: result.source,
              }
            : { type: 'summary', innings: job.payload.innings, ...result },
        );
    } catch {
      // A failed DB write is recovered by the expiring lease. Provider failures use bounded retries.
      try {
        await db.query(
          'UPDATE ai_jobs SET status=$1,available_at=$2,lease_until=0,owner=NULL WHERE match_id=$3 AND seq=$4 AND kind=$5 AND owner=$6',
          [
            job.attempts >= maxAttempts ? 'failed' : 'pending',
            Date.now() + retryMs * 2 ** Math.min(job.attempts - 1, 4),
            job.match_id,
            job.seq,
            job.kind,
            owner,
          ],
        );
      } catch {}
    }
  }
  function kick() {
    if (stopped || running) return running || Promise.resolve();
    running = (async () => {
      const jobs = await db.transaction(async (tx) => {
        const now = Date.now();
        await tx.query(
          "UPDATE ai_jobs SET status='failed',owner=NULL,lease_until=0 WHERE status='running' AND lease_until<=$1 AND attempts>=$2",
          [now, maxAttempts],
        );
        const { rows } = await tx.query(
          "SELECT * FROM ai_jobs WHERE attempts<$3 AND ((status='pending' AND available_at<=$1) OR (status='running' AND lease_until<=$1)) ORDER BY seq,kind LIMIT $2 FOR UPDATE SKIP LOCKED",
          [now, concurrency, maxAttempts],
        );
        const claimed = [];
        for (const job of rows) {
          await tx.query(
            "UPDATE ai_jobs SET status='running',attempts=attempts+1,lease_until=$1,owner=$2 WHERE match_id=$3 AND seq=$4 AND kind=$5",
            [now + leaseMs, owner, job.match_id, job.seq, job.kind],
          );
          const {
            rows: [ball],
          } = await tx.query('SELECT payload FROM balls WHERE match_id=$1 AND seq=$2', [
            job.match_id,
            job.seq,
          ]);
          claimed.push({ ...job, attempts: job.attempts + 1, payload: ball.payload });
        }
        return claimed;
      });
      await Promise.all(jobs.map(run));
    })()
      .catch(() => {})
      .finally(() => {
        running = null;
      });
    return running;
  }
  return {
    kick,
    start() {
      if (timer) return;
      stopped = false;
      timer = setInterval(() => void kick(), 500);
      timer.unref();
      void kick();
    },
    async close() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
