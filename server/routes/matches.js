import express from 'express';
import { predictionWindow } from '../../shared/predictions.js';
import { overs, publicTeams } from '../cricket.js';
import { compactDelivery, createInningsStore } from '../innings.js';
import { concurrencyGate } from '../limits.js';
import { fail } from '../middleware.js';
import { streamBalls } from '../replay.js';

export function matchJSON(m) {
  const s = m.state;
  return {
    id: m.id,
    title: 'India vs Australia',
    format: 'T20',
    venue: 'Wankhede Stadium, Mumbai',
    series: 'Krikbuzz Exhibition Series',
    status: 'live',
    demo: true,
    simulated: true,
    teams: publicTeams,
    seq: m.seq,
    state: {
      ...s,
      predictionWindow: predictionWindow(s, m.last_over || s.deliveryOver || 0),
      overs: overs(s.legalBalls),
      runRate: s.legalBalls ? Number(((s.runs * 6) / s.legalBalls).toFixed(2)) : 0,
    },
  };
}

const FILTERS = {
  all: '',
  wickets: "AND (payload->>'wicket')::boolean",
  boundaries:
    "AND COALESCE(payload->>'bat',payload->>'runs') IN ('4','6') AND COALESCE(payload->>'extra','no-ball')='no-ball'",
  extras: "AND payload->>'extra' IS NOT NULL",
};
function integer(raw, fallback, min, max, name) {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || !/^\d{1,16}$/.test(raw) || Number(raw) < min)
    throw fail(400, `${name} must be a non-negative integer`);
  return Math.min(Number(raw), max);
}

export function matchRoutes({ db, engine, guards }) {
  const router = express.Router({ mergeParams: true });
  const { rate, auth, admin, match } = guards;
  const loadInnings = createInningsStore(db);

  router.get('/', async (_req, res) => {
    const { rows } = await db.query(
      'SELECT m.*,b.over_no AS last_over FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.seq=m.seq ORDER BY m.id',
    );
    res.json({ matches: rows.map(matchJSON) });
  });

  router.get('/:id', match, async (req, res) => {
    const snapshot = matchJSON(req.match);
    // Pin the feed to the score cursor. Later deliveries arrive over the socket.
    if (req.query.recent === '1') {
      const { rows } = await db.query(
        'SELECT payload FROM balls WHERE match_id=$1 AND seq<=$2 ORDER BY seq DESC LIMIT 60',
        [snapshot.id, snapshot.seq],
      );
      snapshot.recent = rows.reverse().map(({ payload }) => {
        const { state, ...ball } = payload;
        return { ...ball, state: { runs: state.runs, wickets: state.wickets } };
      });
    }
    res.json(snapshot);
  });

  // The full replay contract: every delivery after `since`, however long ago that was.
  router.get(
    '/:id/balls',
    rate('replay', Number(process.env.RATE_REPLAY_PER_MINUTE || 600), 60000),
    match,
    concurrencyGate(Number(process.env.REPLAY_MAX_CONCURRENT || 100)),
    async (req, res) => {
      const raw = req.query.since ?? '0';
      if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))
        throw fail(400, 'since must be a non-negative integer');
      await streamBalls(
        db,
        req,
        res,
        req.params.id,
        Math.min(Number(raw), 2147483647),
        req.match.seq,
      );
    },
  );

  // Bounded pages for reading back through the commentary, newest first.
  router.get('/:id/commentary', match, async (req, res) => {
    const before = integer(req.query.before, 2147483647, 1, 2147483647, 'before');
    const limit = integer(req.query.limit, 30, 1, 60, 'limit');
    const filter = req.query.filter ?? 'all';
    if (typeof filter !== 'string' || !Object.hasOwn(FILTERS, filter))
      throw fail(400, `filter must be one of ${Object.keys(FILTERS).join(', ')}`);
    const { rows } = await db.query(
      `SELECT payload FROM balls WHERE match_id=$1 AND seq<$2 ${FILTERS[filter]} ORDER BY seq DESC LIMIT $3`,
      [req.params.id, before, limit + 1],
    );
    const more = rows.length > limit;
    res.json({ deliveries: rows.slice(0, limit).map((r) => compactDelivery(r.payload)), more });
  });

  router.get('/:id/innings/:innings', match, async (req, res) => {
    const innings = integer(req.params.innings, 1, 1, 2147483647, 'innings');
    const data = await loadInnings(req.params.id, innings);
    if (!data) throw fail(404, 'No deliveries recorded for this innings');
    res.json(data);
  });

  router.get('/:id/summaries', match, async (req, res) => {
    const { rows } = await db.query(
      'SELECT payload FROM summaries WHERE match_id=$1 ORDER BY innings DESC LIMIT 20',
      [req.params.id],
    );
    res.json({ summaries: rows.map((r) => r.payload) });
  });

  router.post('/:id/simulate', auth, admin, match, rate('simulate', 5, 10000), async (req, res) => {
    res.json({ ball: await engine.simulate(req.params.id, true) });
  });
  return router;
}
