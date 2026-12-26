import { randomUUID } from 'node:crypto';
import express from 'express';
import { predictionWindow } from '../../shared/predictions.js';
import { fail } from '../middleware.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

export function predictionRoutes({ db, standings, guards }) {
  const router = express.Router();
  const { auth, match } = guards;

  router.post('/:id/predictions', auth, match, async (req, res) => {
    const { innings, over, bucket } = req.body || {};
    if (
      !Number.isSafeInteger(innings) ||
      innings < 1 ||
      innings > 2147483647 ||
      !Number.isInteger(over) ||
      over < 1 ||
      over > 20 ||
      !BUCKETS.includes(bucket)
    )
      throw fail(400, 'Choose a valid innings, over (1–20), and bucket.');
    // Holding the match row means this pick lands entirely before or entirely after the ball
    // that would lock it. The unique constraint settles two picks racing each other.
    const prediction = await db.transaction(async (tx) => {
      const {
        rows: [m],
      } = await tx.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [req.params.id]);
      const {
        rows: [last],
      } = await tx.query('SELECT over_no FROM balls WHERE match_id=$1 AND seq=$2', [
        req.params.id,
        m.seq,
      ]);
      const open = predictionWindow(m.state, last?.over_no || 0);
      if (innings !== open.innings || over !== open.over)
        throw fail(409, 'This over is locked. Predict the next available over.');
      const pick = { id: randomUUID(), innings, over, bucket, points: null };
      try {
        await tx.query(
          'INSERT INTO predictions(id,match_id,user_id,innings,over_no,bucket) VALUES($1,$2,$3,$4,$5,$6)',
          [pick.id, req.params.id, req.user.id, innings, over, bucket],
        );
      } catch (error) {
        if (error.code === '23505') throw fail(409, 'You have already predicted this over.');
        throw error;
      }
      return pick;
    });
    standings.invalidate(req.params.id);
    res.status(201).json({ prediction });
  });

  router.get('/:id/predictions', auth, match, async (req, res) => {
    const { rows } = await db.query(
      'SELECT id,innings,over_no AS over,bucket,points,actual,actual_runs AS "actualRuns",cancelled FROM predictions WHERE match_id=$1 AND user_id=$2 ORDER BY innings DESC,over_no DESC LIMIT 100',
      [req.params.id, req.user.id],
    );
    res.json({
      predictions: rows.map((p) => ({
        ...p,
        status: p.cancelled ? 'cancelled' : p.points === null ? 'pending' : 'settled',
      })),
      ...(await standings.of(req.params.id, req.user.id)),
    });
  });

  router.get('/:id/leaderboard', match, async (req, res) => {
    res.json({ leaderboard: await standings.top(req.params.id) });
  });
  return router;
}
