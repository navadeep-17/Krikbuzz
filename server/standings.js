const SQL = `
  SELECT u.id, u.name, u.name_approved,
    COALESCE(SUM(p.points),0)::int AS points,
    COUNT(*) FILTER (WHERE p.points=10)::int AS correct,
    COUNT(p.points)::int AS settled,
    COUNT(*) FILTER (WHERE NOT p.cancelled)::int AS total
  FROM predictions p JOIN users u ON u.id=p.user_id
  WHERE p.match_id=$1
  GROUP BY u.id,u.name,u.name_approved
  ORDER BY points DESC,correct DESC,settled ASC,u.name,u.id`;

/**
 * Leaderboard for a match, aggregated from settled picks so totals can never drift.
 * Order: points, exact calls, then fewer attempts. Fans equal on all three share a rank and
 * are listed by name, which keeps the table identical on every replica and every refresh.
 */
export function createStandings(db, publicName, { ttlMs = 1000, topSize = 50 } = {}) {
  const cache = new Map();
  async function compute(matchId) {
    const { rows } = await db.query(SQL, [matchId]);
    let rank = 0,
      previous = null;
    return rows.map((row, index) => {
      const key = `${row.points}:${row.correct}:${row.settled}`;
      if (key !== previous) rank = index + 1;
      previous = key;
      return {
        rank,
        id: row.id,
        name: publicName(row),
        points: row.points,
        correct: row.correct,
        settled: row.settled,
        total: row.total,
        accuracy: row.settled ? Math.round((row.correct / row.settled) * 100) : null,
      };
    });
  }
  function all(matchId) {
    const hit = cache.get(matchId);
    if (hit && Date.now() - hit.at < ttlMs) return hit.rows;
    const rows = compute(matchId);
    cache.set(matchId, { at: Date.now(), rows });
    rows.catch(() => cache.delete(matchId));
    return rows;
  }
  return {
    invalidate: (matchId) => cache.delete(matchId),
    top: async (matchId) => (await all(matchId)).slice(0, topSize),
    async of(matchId, userId) {
      const rows = await all(matchId);
      return { players: rows.length, standing: rows.find((row) => row.id === userId) || null };
    },
  };
}
