import { matchOf } from '../shared/predictions.js';
import { log } from './log.js';

const DAY = 86400000;
// Bounded batches only. Never removes balls, summaries, predictions or chat.
export async function maintain(db, now = Date.now()) {
  await db.query(
    "UPDATE ai_jobs SET finished_at=$1 WHERE (match_id,seq,kind) IN (SELECT match_id,seq,kind FROM ai_jobs WHERE status='done' AND finished_at IS NULL LIMIT 1000)",
    [now],
  );
  const completed = await db.query(
    "DELETE FROM ai_jobs WHERE (match_id,seq,kind) IN (SELECT match_id,seq,kind FROM ai_jobs WHERE status='done' AND finished_at<$1 ORDER BY finished_at LIMIT 1000)",
    [now - DAY],
  );
  const sessions = await db.query(
    'DELETE FROM sessions WHERE token IN (SELECT token FROM sessions WHERE expires<$1 ORDER BY expires LIMIT 1000)',
    [now],
  );
  // Work abandoned a week ago will never be retried; its factual commentary is already stored.
  await db.query(
    "DELETE FROM ai_jobs WHERE (match_id,seq,kind) IN (SELECT j.match_id,j.seq,j.kind FROM ai_jobs j JOIN balls b ON b.match_id=j.match_id AND b.seq=j.seq WHERE j.status='failed' AND (b.payload->>'createdAt')::timestamptz<to_timestamp($1/1000.0) LIMIT 1000)",
    [now - 7 * DAY],
  );
  await db.query(
    'DELETE FROM push_events WHERE (match_id,seq) IN (SELECT match_id,seq FROM push_events WHERE created_at<$1 LIMIT 1000)',
    [now - DAY],
  );
  // "This match only" alert subscriptions end with their match.
  const { rows: matches } = await db.query('SELECT id,state FROM matches');
  for (const { id, state } of matches)
    if (state.innings)
      await db.query('DELETE FROM push_subscriptions WHERE match_id=$1 AND until_match<$2', [
        id,
        matchOf(state.innings).matchNo,
      ]);
  return { completedJobs: completed.rowCount, expiredSessions: sessions.rowCount };
}
export function startMaintenance(db) {
  let active = false;
  const timer = setInterval(async () => {
    if (active) return;
    active = true;
    try {
      await maintain(db);
    } catch (error) {
      log.warn('Maintenance deferred', { error: error.message });
    } finally {
      active = false;
    }
  }, 60000);
  timer.unref();
  return () => clearInterval(timer);
}
