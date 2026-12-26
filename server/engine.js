import { inningsOver } from '../shared/predictions.js';
import { createAIWorker, inningsHeadline, inningsHighlights } from './ai-worker.js';
import { localCommentary } from './commentary.js';
import { bucket, delivery, freshState, randomOutcome } from './cricket.js';
import { log } from './log.js';

export function createEngine(
  db,
  hub,
  ai,
  { interval = 2500, random = Math.random, standings = null, push = null } = {},
) {
  let timer,
    stopped = true,
    ticking = null;
  const worker = createAIWorker(db, hub, ai);

  /**
   * Produce at most one ball. The match row lock makes this safe on any number of replicas:
   * whoever takes the lock first advances the match and the rest see that it is no longer due.
   * Returns { ball, wait } where wait is the time until the next ball is due.
   */
  async function advance(matchId, force, outcome) {
    let wait = interval;
    const ball = await db.transaction(async (tx) => {
      const {
        rows: [match],
      } = await tx.query(
        'SELECT *,(EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint AS db_now FROM matches WHERE id=$1 FOR UPDATE',
        [matchId],
      );
      if (!match) throw Object.assign(new Error('Match not found'), { status: 404, expose: true });
      // Deadlines use the database clock, so replicas with skewed clocks still agree.
      const now = Number(match.db_now),
        due = Number(match.next_ball_at);
      if (!force && due > now) {
        wait = due - now;
        return null;
      }
      let state = match.state;
      if (inningsOver(state)) state = freshState(state.innings + 1, state);
      const ball = delivery(state, outcome || randomOutcome(random, state), match.seq + 1);
      const written = ai.instant?.(ball);
      ball.commentary = written || localCommentary(ball);
      ball.commentarySource = written ? 'ai-assisted' : 'template';

      // Keep the cadence exact: schedule from the previous deadline unless we fell behind.
      const next = !force && now - due < interval ? due + interval : now + interval;
      wait = next - now;
      await tx.query(
        'INSERT INTO balls(match_id,seq,innings,over_no,payload) VALUES($1,$2,$3,$4,$5)',
        [matchId, ball.seq, ball.innings, ball.over, JSON.stringify(ball)],
      );
      await tx.query('UPDATE matches SET seq=$1,state=$2,next_ball_at=$3 WHERE id=$4', [
        ball.seq,
        JSON.stringify(ball.state),
        next,
        matchId,
      ]);
      if (ball.overComplete || ball.inningsComplete) await settle(tx, matchId, ball);
      if (ball.inningsComplete) await closeInnings(tx, matchId, ball);
      if (ai.enabled && (!written || ai.isMoment?.(ball)))
        await tx.query("INSERT INTO ai_jobs(match_id,seq,kind) VALUES($1,$2,'commentary')", [
          matchId,
          ball.seq,
        ]);
      if (ball.wicket) await push?.enqueue(tx, matchId, ball);
      return ball;
    });
    return { ball, wait };
  }

  async function settle(tx, matchId, ball) {
    await tx.query(
      "UPDATE predictions SET points=CASE WHEN bucket=$1 THEN 10 WHEN bucket='6-10' OR $1='6-10' THEN 3 ELSE 0 END,actual=$1,actual_runs=$2 WHERE match_id=$3 AND innings=$4 AND over_no=$5 AND points IS NULL AND NOT cancelled",
      [bucket(ball.completedOverRuns), ball.completedOverRuns, matchId, ball.innings, ball.over],
    );
  }

  async function closeInnings(tx, matchId, ball) {
    await tx.query(
      'UPDATE predictions SET cancelled=TRUE WHERE match_id=$1 AND innings=$2 AND over_no>$3 AND points IS NULL',
      [matchId, ball.innings, ball.over],
    );
    // A factual report is readable the moment the innings ends; the model may refine it later.
    const summary = {
      innings: ball.innings,
      headline: inningsHeadline(ball),
      highlights: inningsHighlights(ball).slice(0, 3),
      source: 'stored-data',
    };
    await tx.query(
      'INSERT INTO summaries(match_id,innings,payload) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [matchId, ball.innings, JSON.stringify(summary)],
    );
    await tx.query("INSERT INTO ai_jobs(match_id,seq,kind) VALUES($1,$2,'summary')", [
      matchId,
      ball.seq,
    ]);
  }

  async function broadcast(matchId, ball) {
    await hub.publish(matchId, ball);
    if (ball.overComplete || ball.inningsComplete) {
      standings?.invalidate(matchId);
      // The event carries the table itself, so an over does not trigger one refetch per fan.
      const leaderboard = await standings?.top(matchId).catch(() => undefined);
      await hub.publish(matchId, {
        type: 'leaderboard',
        innings: ball.innings,
        over: ball.over,
        actual: bucket(ball.completedOverRuns),
        actualRuns: ball.completedOverRuns,
        inningsComplete: ball.inningsComplete,
        ...(leaderboard ? { leaderboard } : {}),
      });
    }
    void worker.kick();
    if (ball.wicket) push?.kick();
  }

  async function simulate(matchId = 'demo', force = false, outcome) {
    const { ball } = await advance(matchId, force, outcome);
    if (ball) await broadcast(matchId, ball);
    return ball;
  }

  async function tick() {
    let wait = 250;
    try {
      const result = await advance('demo', false);
      wait = result.wait;
      if (result.ball) await broadcast('demo', result.ball);
    } catch (error) {
      log.error('Simulator tick failed', { error: error.message });
    }
    if (!stopped)
      timer = setTimeout(() => (ticking = tick()), Math.max(5, Math.min(wait, interval)));
  }

  return {
    simulate,
    worker,
    async seed(count = 42) {
      await db.query('INSERT INTO matches(id,state) VALUES($1,$2) ON CONFLICT DO NOTHING', [
        'demo',
        JSON.stringify(freshState()),
      ]);
      const {
        rows: [claim],
      } = await db.query(
        'UPDATE matches SET bootstrap_started=TRUE WHERE id=$1 AND NOT bootstrap_started RETURNING seq',
        ['demo'],
      );
      if (claim?.seq === 0) for (let i = 0; i < count; i++) await simulate('demo', true);
    },
    start() {
      worker.start();
      stopped = false;
      ticking = tick();
    },
    async close() {
      stopped = true;
      clearTimeout(timer);
      await ticking;
      await worker.close();
    },
  };
}
