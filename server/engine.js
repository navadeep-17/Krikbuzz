import { randomUUID } from 'node:crypto';
import {
  delivery,
  freshState,
  randomOutcome,
  fallbackCommentary,
  points,
  bucket,
  TEAMS,
} from './cricket.js';
export function createEngine(db, hub, ai, { interval = 2500, random = Math.random } = {}) {
  let timer,
    ticking = false;
  const jobs = new Set();
  function background(p) {
    jobs.add(p);
    p.catch(() => {}).finally(() => jobs.delete(p));
  }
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
        const { rows } = await tx.query(
          'SELECT id,bucket FROM predictions WHERE match_id=$1 AND innings=$2 AND over_no=$3 AND points IS NULL',
          [matchId, ball.innings, ball.over],
        );
        for (const prediction of rows)
          await tx.query('UPDATE predictions SET points=$1,actual=$2 WHERE id=$3', [
            points(prediction.bucket, actual),
            actual,
            prediction.id,
          ]);
      }
      return ball;
    });
    if (!ball) return null;
    await hub.publish(matchId, ball);
    if (ball.overComplete || ball.inningsComplete)
      await hub.publish(matchId, { type: 'leaderboard', innings: ball.innings, over: ball.over });
    background(
      (async () => {
        const result = await ai.commentary(ball);
        await db.query(
          "UPDATE balls SET payload=jsonb_set(jsonb_set(payload,'{commentary}',$1::jsonb),'{commentarySource}',$2::jsonb) WHERE match_id=$3 AND seq=$4",
          [JSON.stringify(result.text), JSON.stringify(result.source), matchId, ball.seq],
        );
        await hub.publish(matchId, {
          type: 'commentary',
          seq: ball.seq,
          commentary: result.text,
          commentarySource: result.source,
        });
        if (ball.inningsComplete) {
          const batters = Object.values(ball.state.batters).sort((a, b) => b.runs - a.runs);
          const highlights = [
            `${TEAMS[ball.state.batting].name} finished on ${ball.state.runs}/${ball.state.wickets} in ${ball.state.overs} overs.`,
            `${batters[0]?.name || 'No batter'} led with ${batters[0]?.runs || 0} runs.`,
            `${batters.reduce((n, b) => n + b.fours, 0)} fours and ${batters.reduce((n, b) => n + b.sixes, 0)} sixes in the innings.`,
          ];
          const bowlers = Object.values(ball.state.bowlers).sort(
            (a, b) => b.wickets - a.wickets || a.runs - b.runs,
          );
          if (bowlers.length)
            highlights.push(
              `${bowlers[0].name} took ${bowlers[0].wickets} wickets for ${bowlers[0].runs} runs.`,
            );
          highlights.push(`The final over contributed ${ball.completedOverRuns} runs.`);
          const result = ai.summary
            ? await ai.summary(highlights)
            : { highlights: highlights.slice(0, 3), source: 'stored-data' };
          const summary = { innings: ball.innings, ...result };
          await db.query(
            'INSERT INTO summaries(match_id,innings,payload) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
            [matchId, ball.innings, JSON.stringify(summary)],
          );
          await hub.publish(matchId, { type: 'summary', ...summary });
        }
      })(),
    );
    return ball;
  }
  return {
    simulate,
    async seed(count = 42) {
      await db.query('INSERT INTO matches(id,state) VALUES($1,$2) ON CONFLICT DO NOTHING', [
        'demo',
        JSON.stringify(freshState()),
      ]);
      const {
        rows: [m],
      } = await db.query('SELECT seq FROM matches WHERE id=$1', ['demo']);
      if (!m.seq) for (let i = 0; i < count; i++) await simulate('demo', true);
    },
    start() {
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
      await Promise.allSettled([...jobs]);
    },
  };
}
