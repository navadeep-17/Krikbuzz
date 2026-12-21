// Bounded batches only. Never removes balls, summaries, predictions or chat.
export async function maintain(db, now = Date.now()) {
  await db.query(
    "UPDATE ai_jobs SET finished_at=$1 WHERE (match_id,seq,kind) IN (SELECT match_id,seq,kind FROM ai_jobs WHERE status='done' AND finished_at IS NULL LIMIT 1000)",
    [now],
  );
  const completed = await db.query(
    "DELETE FROM ai_jobs WHERE (match_id,seq,kind) IN (SELECT match_id,seq,kind FROM ai_jobs WHERE status='done' AND finished_at<$1 ORDER BY finished_at LIMIT 1000)",
    [now - 86400000],
  );
  const sessions = await db.query(
    'DELETE FROM sessions WHERE token IN (SELECT token FROM sessions WHERE expires<$1 ORDER BY expires LIMIT 1000)',
    [now],
  );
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
      console.error('Maintenance deferred:', error.message);
    } finally {
      active = false;
    }
  }, 60000);
  timer.unref();
  return () => clearInterval(timer);
}
