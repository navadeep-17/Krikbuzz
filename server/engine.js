import { createAIWorker, inningsHighlights } from './ai-worker.js';
import { delivery, freshState, randomOutcome, fallbackCommentary, bucket } from './cricket.js';
export function createEngine(db, hub, ai, { interval = 2500, random = Math.random } = {}) {
  let timer,
    ticking = false;
  const worker = createAIWorker(db, hub, ai);
  async function simulate(matchId = 'demo', force = false, outcome) {
    const ball = await db.transaction(async (tx) => {
      const {
        rows: [match],
      } = await tx.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [matchId]);
      if (!match) throw Object.assign(new Error('Match not found'), { status: 404 });
      if (!force && Number(match.next_ball_at) > Date.now()) return null;
      let state = match.state;
      if (state.legalBalls >= 120 || state.wickets >= 10) state = freshState(state.innings + 1);
      const ball = delivery(state, outcome || randomOutcome(random), match.seq + 1);
      ball.commentary = fallbackCommentary(ball);
      ball.commentarySource = 'template';
      await tx.query(
        'INSERT INTO balls(match_id,seq,innings,over_no,payload) VALUES($1,$2,$3,$4,$5)',
        [matchId, ball.seq, ball.innings, ball.over, JSON.stringify(ball)],
      );
      await tx.query('UPDATE matches SET seq=$1,state=$2,next_ball_at=$3 WHERE id=$4', [
        ball.seq,
        JSON.stringify(ball.state),
        Date.now() + interval,
        matchId,
      ]);
      if (ball.overComplete || ball.inningsComplete) {
        const actual = bucket(ball.completedOverRuns);
        await tx.query(
          "UPDATE predictions SET points=CASE WHEN bucket=$1 THEN 10 WHEN bucket='6-10' OR $1='6-10' THEN 3 ELSE 0 END,actual=$1,actual_runs=$2 WHERE match_id=$3 AND innings=$4 AND over_no=$5 AND points IS NULL AND NOT cancelled",
          [actual, ball.completedOverRuns, matchId, ball.innings, ball.over],
        );
      }
      if (ball.inningsComplete) {
        await tx.query(
          'UPDATE predictions SET cancelled=TRUE WHERE match_id=$1 AND innings=$2 AND over_no>$3 AND points IS NULL',
          [matchId, ball.innings, ball.over],
        );
        const summary = {
          innings: ball.innings,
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
      await tx.query("INSERT INTO ai_jobs(match_id,seq,kind) VALUES($1,$2,'commentary')", [
        matchId,
        ball.seq,
      ]);

      return ball;
    });
    if (!ball) return null;
    await hub.publish(matchId, ball);
    if (ball.overComplete || ball.inningsComplete)
      await hub.publish(matchId, { type: 'leaderboard', innings: ball.innings, over: ball.over });
    void worker.kick();
    return ball;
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
      timer = setInterval(
        async () => {
          if (ticking) return;
          ticking = true;
          try {
            await simulate();
          } catch (e) {
            console.error('Simulator tick failed:', e.message);
          } finally {
            ticking = false;
          }
        },
        Math.min(250, interval),
      );
      timer.unref();
    },
    async close() {
      clearInterval(timer);
      while (ticking) await new Promise((r) => setTimeout(r, 10));
      await worker.close();
    },
  };
}
