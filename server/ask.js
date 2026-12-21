import { TEAMS, overs } from './cricket.js';
import { fallbackIntent } from './ai.js';
export const REFUSAL =
  'I can answer from stored match data, but I don’t have enough data to answer that question. Ask about a recorded innings, player, over or recent deliveries.';
export function parseQuestion(question) {
  let text = question
    .trim()
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[?!.]+$/, '')
    .trim();
  let innings = null;
  const scope = text.match(
    /\s+(?:in|for|from)\s+(?:the\s+)?(previous innings|last innings|innings\s+\d+)$/,
  );
  if (scope) {
    innings = /\d/.test(scope[1]) ? Number(scope[1].match(/\d+/)[0]) : 'previous';
    text = text.slice(0, scope.index);
  }
  if (
    /^(?:summarize|summarise|show|what happened in) (?:the )?(?:previous|last) innings$/.test(text)
  ) {
    innings = 'previous';
    return { intent: 'score', innings };
  }
  if (/^(?:what(?:'s| is) (?:the )?)?(?:highest.scoring|most expensive) over$/.test(text))
    return { intent: 'highest_over', innings };
  if (/^(?:how many extras(?: have been conceded)?|what are the extras|extras)$/.test(text))
    return { intent: 'extras', innings };
  const recent = text.match(
    /^(?:summari[sz]e|analyse|analyze|show|what happened (?:in|over)) (?:the )?(?:last|recent) (\d+) (?:balls|deliveries)$/,
  );
  if (recent) return { intent: 'recent', count: Number(recent[1]), innings };
  const stats = text.match(
    /^(?:what(?:'s| is) |show )?(.+?)(?:'s)? (?:batting )?(strike rate|bowling economy|economy rate|economy)$/,
  );
  if (stats) {
    const target = stats[1].replace(/'s$/, '').trim();
    const candidates = TEAMS.flatMap((t) => t.players).filter(
      (name) => name.toLowerCase() === target || name.toLowerCase().split(' ').at(-1) === target,
    );
    return {
      intent: stats[2] === 'strike rate' ? 'strike_rate' : 'economy',
      player: candidates.length === 1 ? candidates[0] : null,
      innings,
    };
  }
  if (/^(?:show |what are (?:the )?)?(?:batting )?strike rates$/.test(text))
    return { intent: 'strike_rate', player: 'all', innings };
  if (/^(?:show |what are (?:the )?)?(?:bowling )?economy rates$/.test(text))
    return { intent: 'economy', player: 'all', innings };
  return { intent: fallbackIntent(text), innings, text };
}
export async function answerQuestion(db, matchId, question, ai) {
  const plan = parseQuestion(question);
  let source = ai.enabled ? 'ai-assisted' : 'stored-data',
    intent = plan.intent;
  if (
    intent &&
    intent !== 'unsupported' &&
    !plan.player &&
    !['recent', 'highest_over', 'extras'].includes(intent)
  ) {
    try {
      const classified = await ai.intent(plan.text || question);
      // A model cannot broaden the locally validated question's meaning or scope.
      if (classified !== intent) source = 'stored-data';
    } catch {
      source = 'fallback';
    }
  } else source = 'stored-data';
  const {
    rows: [match],
  } = await db.query('SELECT * FROM matches WHERE id=$1', [matchId]);
  let state = match.state,
    seq = match.seq;
  const requested = plan.innings === 'previous' ? state.innings - 1 : plan.innings;
  if (requested !== null) {
    if (!Number.isSafeInteger(requested) || requested < 1 || requested > state.innings)
      return { answer: REFUSAL, source, asOfSeq: seq, innings: state.innings };
    const {
      rows: [last],
    } = await db.query(
      'SELECT seq,payload FROM balls WHERE match_id=$1 AND innings=$2 AND seq<=$3 ORDER BY seq DESC LIMIT 1',
      [matchId, requested, seq],
    );
    if (!last) return { answer: REFUSAL, source, asOfSeq: seq, innings: requested };
    state = last.payload.state;
    seq = last.seq;
  }
  const s = state,
    batters = Object.values(s.batters),
    bowlers = Object.values(s.bowlers);
  let answer = REFUSAL;
  switch (intent) {
    case 'score':
      answer = `${TEAMS[s.batting].name} are ${s.runs}/${s.wickets} after ${overs(s.legalBalls)} overs in innings ${s.innings}.`;
      break;
    case 'top_scorer': {
      const best = Math.max(...batters.map((b) => b.runs));
      const leaders = batters.filter((b) => b.runs === best);
      answer = leaders.length
        ? `${leaders.map((b) => b.name).join(' and ')} ${leaders.length > 1 ? 'are joint top scorers' : 'is the top scorer'} in innings ${s.innings} with ${best} runs${leaders.length > 1 ? ' each' : ` from ${leaders[0].balls} balls`}.`
        : 'No batter has faced a ball yet.';
      break;
    }
    case 'run_rate':
      answer = `The run rate in innings ${s.innings} is ${s.legalBalls ? ((s.runs * 6) / s.legalBalls).toFixed(2) : '0.00'} runs per over, based on ${s.legalBalls} legal deliveries.`;
      break;
    case 'wickets':
      answer = `${s.wickets} wickets have fallen in innings ${s.innings}.`;
      break;
    case 'boundaries':
      answer = `Innings ${s.innings} has ${batters.reduce((n, b) => n + b.fours, 0)} fours and ${batters.reduce((n, b) => n + b.sixes, 0)} sixes.`;
      break;
    case 'extras': {
      const total = s.runs - batters.reduce((n, b) => n + b.runs, 0);
      answer = `Innings ${s.innings}: ${total} extras.`;
      if (s.extras)
        answer += ` Wides: ${s.extras.wide}; no-balls: ${s.extras.noBall}.${s.extras.unclassified ? ` Earlier unclassified extras: ${s.extras.unclassified}.` : ''}`;
      break;
    }
    case 'strike_rate':
    case 'economy': {
      const batting = intent === 'strike_rate',
        players = (batting ? batters : bowlers).filter(
          (p) => plan.player === 'all' || p.name === plan.player,
        );
      if (players.length)
        answer =
          `Innings ${s.innings}: ` +
          players
            .map((p) =>
              batting
                ? `${p.name}: ${p.runs} runs from ${p.balls} balls; strike rate ${p.balls ? ((p.runs * 100) / p.balls).toFixed(2) : 'not defined (no balls faced)'}.`
                : `${p.name}: ${p.runs} runs conceded in ${overs(p.legalBalls)} overs; economy ${p.legalBalls ? ((p.runs * 6) / p.legalBalls).toFixed(2) : 'not defined (no legal deliveries)'}.`,
            )
            .join(' ');
      break;
    }
    case 'highest_over': {
      const { rows } = await db.query(
        "SELECT over_no,SUM((payload->>'runs')::int)::int AS runs,BOOL_OR((payload->>'overComplete')::boolean OR (payload->>'inningsComplete')::boolean) AS complete FROM balls WHERE match_id=$1 AND innings=$2 AND seq<=$3 GROUP BY over_no ORDER BY runs DESC,over_no",
        [matchId, s.innings, seq],
      );
      if (rows.length)
        answer =
          `Innings ${s.innings}: ` +
          rows
            .filter((r) => r.runs === rows[0].runs)
            .map(
              (r) =>
                `over ${r.over_no} scored ${r.runs} runs${r.complete ? '' : ' (still in progress)'}`,
            )
            .join('; ') +
          '.';
      break;
    }
    case 'recent': {
      if (!Number.isInteger(plan.count) || plan.count < 1 || plan.count > 30) break;
      const { rows } = await db.query(
        'SELECT payload FROM balls WHERE match_id=$1 AND innings=$2 AND seq<=$3 ORDER BY seq DESC LIMIT $4',
        [matchId, s.innings, seq, plan.count],
      );
      if (rows.length) {
        const balls = rows.map((r) => r.payload);
        answer = `The last ${balls.length} recorded deliveries in innings ${s.innings} produced ${balls.reduce((n, b) => n + b.runs, 0)} runs and ${balls.filter((b) => b.wicket).length} wickets, including ${balls.filter((b) => b.legal).length} legal balls and ${balls.filter((b) => b.extra).length} extra deliveries. Sequence ${balls.at(-1).seq}–${balls[0].seq}.`;
      }
      break;
    }
    case 'last_ball': {
      const {
        rows: [last],
      } = await db.query('SELECT payload FROM balls WHERE match_id=$1 AND seq=$2', [matchId, seq]);
      answer = last?.payload.commentary || 'No deliveries recorded yet.';
      break;
    }
    case 'prediction':
      answer =
        'Predict the next unopened over: 10 points for the correct bucket and 3 for an adjacent bucket. Picks lock on the first delivery, including extras.';
      break;
  }
  return { answer, source, asOfSeq: seq, innings: s.innings };
}
