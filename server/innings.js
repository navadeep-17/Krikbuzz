// Compact view of an innings: every delivery without its embedded state snapshot.
export function compactDelivery(ball) {
  const { state, type: _type, createdAt: _createdAt, completedOverRuns: _c, ...rest } = ball;
  return { ...rest, score: { runs: state.runs, wickets: state.wickets, overs: state.overs } };
}

export async function inningsDeliveries(db, matchId, innings, maxSeq = 2147483647) {
  const { rows } = await db.query(
    'SELECT payload FROM balls WHERE match_id=$1 AND innings=$2 AND seq<=$3 ORDER BY seq',
    [matchId, innings, maxSeq],
  );
  return rows.map((row) => compactDelivery(row.payload));
}

export async function lastBallOf(db, matchId, innings, maxSeq = 2147483647) {
  const { rows } = await db.query(
    'SELECT payload FROM balls WHERE match_id=$1 AND innings=$2 AND seq<=$3 ORDER BY seq DESC LIMIT 1',
    [matchId, innings, maxSeq],
  );
  return rows[0]?.payload || null;
}

// A finished innings never changes, so its scorecard is computed once per process. The live
// innings is shared between identical requests for one second.
export function createInningsStore(db, { max = 40, liveTtlMs = 1000 } = {}) {
  const cache = new Map();
  return function load(matchId, innings) {
    const key = `${matchId}:${innings}`,
      hit = cache.get(key);
    if (hit && (hit.final || Date.now() - hit.at < liveTtlMs)) return hit.value;
    const entry = { at: Date.now(), final: false };
    entry.value = (async () => {
      const last = await lastBallOf(db, matchId, innings);
      if (!last) return null;
      const deliveries = await inningsDeliveries(db, matchId, innings, last.seq);
      entry.final = last.inningsComplete;
      return {
        innings,
        seq: last.seq,
        complete: last.inningsComplete,
        state: last.state,
        deliveries,
      };
    })();
    entry.value.catch(() => cache.delete(key));
    cache.delete(key);
    cache.set(key, entry);
    if (cache.size > max) cache.delete(cache.keys().next().value);
    return entry.value;
  };
}
