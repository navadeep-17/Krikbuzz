import { analyse } from '../shared/analysis.js';
import { inningsOver, matchOf } from '../shared/predictions.js';
import { TEAMS, overs } from './cricket.js';
import { inningsDeliveries, lastBallOf } from './innings.js';
import { guardPlan, parseQuestion, scopePlan } from './intents.js';

export { parseQuestion };
export const REFUSAL =
  'I can answer from stored match data, but I don’t have enough data to answer that question. Ask about a recorded innings, player, over or recent deliveries.';

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = (items) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
const strikeRate = (p) =>
  p.balls ? ((p.runs * 100) / p.balls).toFixed(2) : 'not defined (no balls faced)';
const economy = (p) =>
  p.legalBalls ? ((p.runs * 6) / p.legalBalls).toFixed(2) : 'not defined (no legal deliveries)';

const SUGGESTIONS = {
  score: ['What is the run rate?', 'Who is batting?', 'What happened in the last over?'],
  top_scorer: ['What is the current partnership?', 'Who has taken the most wickets?'],
  top_bowler: ['Which bowler has the best economy?', 'What was the last wicket?'],
  result: ['Summarise the previous innings', 'Who is the top scorer?'],
  required: ['Who is batting?', 'What is the current partnership?'],
  default: ['Who is the top scorer?', 'What happened in the last over?', 'What is the score?'],
};

// Every handler reads the same frozen snapshot and returns text, or null when the data
// needed for an honest answer does not exist.
const HANDLERS = {
  score: ({ s, team }) =>
    `${team.name} are ${s.runs}/${s.wickets} after ${overs(s.legalBalls)} overs in innings ${s.innings}.` +
    (s.required && !inningsOver(s)
      ? ` They need ${count(s.required.runs, 'run')} from ${count(s.required.balls, 'ball')}.`
      : ''),
  async innings_summary({ s, team, batters, bowlers, deliveries }) {
    const { overs: byOver } = analyse(await deliveries());
    const top = [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
    const ace = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
    const big = [...byOver].sort((a, b) => b.runs - a.runs)[0];
    return [
      `${team.name} ${inningsOver(s) ? 'finished on' : 'are'} ${s.runs}/${s.wickets} after ${overs(s.legalBalls)} overs in innings ${s.innings}.`,
      top?.runs &&
        `${top.name} leads the batting with ${top.runs} from ${count(top.balls, 'ball')}.`,
      ace?.wickets && `${ace.name} has the best figures: ${ace.wickets}/${ace.runs}.`,
      big && `The biggest over was over ${big.over}, worth ${count(big.runs, 'run')}.`,
      s.result && `${s.result.text}.`,
    ]
      .filter(Boolean)
      .join(' ');
  },
  async score_after_over({ s, plan, deliveries }) {
    const over = analyse(await deliveries()).overs.find((o) => o.over === plan.over);
    return over?.complete
      ? `After ${count(plan.over, 'over')} of innings ${s.innings} the score was ${over.total}/${over.wicketsTotal}.`
      : null;
  },
  async over_summary({ s, plan, deliveries }) {
    const over = analyse(await deliveries()).overs.find((o) => o.over === plan.over);
    return over ? describeOver(over, s.innings) : null;
  },
  async last_over({ s, deliveries }) {
    const done = analyse(await deliveries()).overs.filter((o) => o.complete);
    return done.length ? describeOver(done.at(-1), s.innings) : null;
  },
  async recent({ s, plan, deliveries }) {
    const balls = (await deliveries()).slice(-plan.count);
    if (!balls.length) return null;
    return `The last ${balls.length} recorded deliveries in innings ${s.innings} produced ${balls.reduce((n, b) => n + b.runs, 0)} runs and ${balls.filter((b) => b.wicket).length} wickets, including ${balls.filter((b) => b.legal).length} legal balls and ${balls.filter((b) => !b.legal).length} extra deliveries. Sequence ${balls[0].seq}–${balls.at(-1).seq}.`;
  },
  async recent_overs({ s, plan, deliveries }) {
    const done = analyse(await deliveries())
      .overs.filter((o) => o.complete)
      .slice(-plan.count);
    if (!done.length) return null;
    return `The last ${count(done.length, 'completed over')} in innings ${s.innings} brought ${count(
      done.reduce((n, o) => n + o.runs, 0),
      'run',
    )} and ${count(
      done.reduce((n, o) => n + o.wickets, 0),
      'wicket',
    )} (over by over: ${done.map((o) => o.runs).join(', ')}).`;
  },
  last_ball: ({ last }) => last && `Ball ${last.label}: ${last.commentary}`,
  async highest_over({ s, deliveries }) {
    const { overs: byOver } = analyse(await deliveries());
    if (!byOver.length) return null;
    const best = Math.max(...byOver.map((o) => o.runs));
    return `Innings ${s.innings}: ${byOver
      .filter((o) => o.runs === best)
      .map((o) => `over ${o.over} scored ${o.runs} runs${o.complete ? '' : ' (still in progress)'}`)
      .join('; ')}.`;
  },
  run_rate: ({ s }) =>
    `The run rate in innings ${s.innings} is ${s.legalBalls ? ((s.runs * 6) / s.legalBalls).toFixed(2) : '0.00'} runs per over, based on ${s.legalBalls} legal deliveries.`,
  required({ s, team }) {
    if (!Number.isInteger(s.target))
      return s.leg === 1
        ? `${team.name} are batting first, so there is no target yet. They are ${s.runs}/${s.wickets}.`
        : null;
    if (inningsOver(s)) return s.result ? `The chase is over. ${s.result.text}.` : null;
    return `${team.name} need ${count(s.required.runs, 'run')} from ${count(s.required.balls, 'ball')} to win, a required rate of ${s.required.rate?.toFixed(2)} an over.`;
  },
  target({ s, team }) {
    if (!Number.isInteger(s.target)) return HANDLERS.required({ s, team });
    return `The target is ${s.target}. ${TEAMS[s.first.batting].name} made ${s.first.runs}/${s.first.wickets} in ${s.first.overs} overs.`;
  },
  remaining: ({ s }) =>
    inningsOver(s)
      ? `Innings ${s.innings} is complete.`
      : `${count(120 - s.legalBalls, 'legal ball')} remain in innings ${s.innings} (${overs(120 - s.legalBalls)} overs).`,
  top_scorer({ s, batters }) {
    const best = Math.max(0, ...batters.map((b) => b.runs));
    const leaders = batters.filter((b) => b.runs === best && b.balls);
    if (!best || !leaders.length) return 'No batter has scored a run yet.';
    return `${list(leaders.map((b) => b.name))} ${leaders.length > 1 ? 'are joint top scorers' : 'is the top scorer'} in innings ${s.innings} with ${count(best, 'run')}${leaders.length > 1 ? ' each' : ` from ${count(leaders[0].balls, 'ball')}`}.`;
  },
  top_bowler({ s, bowlers }) {
    const best = Math.max(0, ...bowlers.map((b) => b.wickets));
    if (!best) return `No bowler has taken a wicket in innings ${s.innings} yet.`;
    const leaders = bowlers.filter((b) => b.wickets === best).sort((a, b) => a.runs - b.runs);
    return `${list(leaders.map((b) => `${b.name} (${b.wickets}/${b.runs})`))} ${leaders.length > 1 ? 'share' : 'has'} the most wickets in innings ${s.innings}.`;
  },
  best_economy({ s, bowlers }) {
    const eligible = bowlers.filter((b) => b.legalBalls >= 6);
    if (!eligible.length) return 'No bowler has completed an over yet.';
    const rate = (b) => (b.runs * 6) / b.legalBalls;
    const best = Math.min(...eligible.map(rate));
    return `${list(eligible.filter((b) => rate(b) === best).map((b) => b.name))} ${eligible.filter((b) => rate(b) === best).length > 1 ? 'share' : 'has'} the best economy in innings ${s.innings}: ${best.toFixed(2)} an over (minimum one over bowled).`;
  },
  strike_rate({ s, plan, batters }) {
    const chosen = batters.filter((b) => plan.player === 'all' || b.name === plan.player);
    if (!chosen.length) return null;
    return `Innings ${s.innings}: ${chosen.map((b) => `${b.name}: ${b.runs} runs from ${b.balls} balls; strike rate ${strikeRate(b)}.`).join(' ')}`;
  },
  economy({ s, plan, bowlers }) {
    const chosen = bowlers.filter((b) => plan.player === 'all' || b.name === plan.player);
    if (!chosen.length) return null;
    return `Innings ${s.innings}: ${chosen.map((b) => `${b.name}: ${b.runs} runs conceded in ${overs(b.legalBalls)} overs; economy ${economy(b)}.`).join(' ')}`;
  },
  player_batting({ s, plan, batters }) {
    const b = batters.find((p) => p.name === plan.player);
    if (!b) return null;
    return `${b.name} ${b.out ? 'made' : 'has'} ${b.runs} from ${count(b.balls, 'ball')} in innings ${s.innings}, with ${count(b.fours, 'four')} and ${b.sixes} ${b.sixes === 1 ? 'six' : 'sixes'}. ${b.out ? `Dismissed: ${b.how || 'out'}.` : 'Not out.'}`;
  },
  player_bowling({ s, plan, bowlers }) {
    const b = bowlers.find((p) => p.name === plan.player);
    if (!b) return null;
    return `${b.name} has ${count(b.wickets, 'wicket')} for ${count(b.runs, 'run')} in ${overs(b.legalBalls)} overs in innings ${s.innings}; economy ${economy(b)}.`;
  },
  current_batters({ s, team }) {
    if (inningsOver(s)) return `Innings ${s.innings} has just ended, so nobody is at the crease.`;
    const at = (index) => {
      const name = team.players[index],
        b = s.batters[name];
      return name && `${name} ${b ? `${b.runs} (${b.balls})` : 'yet to face'}`;
    };
    return `${at(s.striker)} is on strike, with ${at(s.nonStriker)} at the other end.`;
  },
  current_bowler({ s, last }) {
    const b = last && s.bowlers[last.bowler];
    return b
      ? `${b.name} bowled the latest delivery and has ${b.wickets}/${b.runs} from ${overs(b.legalBalls)} overs.`
      : null;
  },
  async partnership({ s, deliveries }) {
    const stands = analyse(await deliveries()).partnerships;
    if (!stands.length) return null;
    const names = (stand) => list(Object.keys(stand.batters));
    const best = [...stands].sort((a, b) => b.runs - a.runs)[0],
      current = stands.at(-1);
    const highest = `The highest in innings ${s.innings} is ${count(best.runs, 'run')} for wicket ${best.wicket} (${names(best)}).`;
    if (!current.unbroken || inningsOver(s)) return highest;
    return `The current partnership is ${count(current.runs, 'run')} from ${count(current.balls, 'ball')} for wicket ${current.wicket}. ${highest}`;
  },
  wickets: ({ s, team }) =>
    `${s.wickets} ${s.wickets === 1 ? 'wicket has' : 'wickets have'} fallen in innings ${s.innings} (${team.name} batting).`,
  async last_wicket({ s, deliveries }) {
    const fall = analyse(await deliveries()).fallOfWickets.at(-1);
    if (!fall) return `No wicket has fallen in innings ${s.innings}.`;
    const b = s.batters[fall.batter];
    return `${fall.batter} was the last wicket: ${fall.how}, for ${b.runs} from ${count(b.balls, 'ball')}. The score was ${fall.runs}/${fall.wicket} after ${fall.overs} overs.`;
  },
  async fall_of_wickets({ s, deliveries }) {
    const falls = analyse(await deliveries()).fallOfWickets;
    if (!falls.length) return `No wicket has fallen in innings ${s.innings}.`;
    return `Innings ${s.innings}: ${falls.map((f) => `${f.runs}/${f.wicket} (${f.batter}, ${f.overs})`).join('; ')}.`;
  },
  boundaries: ({ s, team, batters }) =>
    `Innings ${s.innings} (${team.name} batting) has ${batters.reduce((n, b) => n + b.fours, 0)} fours and ${batters.reduce((n, b) => n + b.sixes, 0)} sixes.`,
  async dots({ s, deliveries }) {
    const balls = await deliveries();
    return `${count(balls.filter((b) => b.legal && !b.runs).length, 'dot ball')} from ${count(balls.filter((b) => b.legal).length, 'legal delivery').replace('deliverys', 'deliveries')} in innings ${s.innings}.`;
  },
  extras({ s, batters }) {
    const total = s.runs - batters.reduce((n, b) => n + b.runs, 0);
    let text = `Innings ${s.innings}: ${total} extras.`;
    if (s.extras)
      text += ` Wides: ${s.extras.wide}; no-balls: ${s.extras.noBall}; byes: ${s.extras.bye || 0}; leg byes: ${s.extras.legBye || 0}.${s.extras.unclassified ? ` Earlier unclassified extras: ${s.extras.unclassified}.` : ''}`;
    return text;
  },
  async result({ db, matchId, match }) {
    const { matchNo, leg } = matchOf(match.state.innings);
    const current = match.state.result;
    if (current) return `${current.text} in match ${matchNo}.`;
    const final = await lastBallOf(db, matchId, (matchNo - 1) * 2);
    const live = `Match ${matchNo} is still in progress (${leg === 1 ? 'first' : 'second'} innings).`;
    return final?.state.result
      ? `${live} In match ${matchNo - 1}, ${final.state.result.text}.`
      : live;
  },
  prediction: () =>
    'Predict the next unopened over: 10 points for the correct bucket and 3 for an adjacent bucket. Picks lock on the first delivery, including extras.',
};

function describeOver(over, innings) {
  const chips = over.balls.map((b) =>
    b.wicket
      ? 'W'
      : b.extra === 'wide'
        ? `${b.runs}wd`
        : b.extra === 'no-ball'
          ? `${b.runs}nb`
          : b.runs,
  );
  return `Over ${over.over} of innings ${innings}, bowled by ${over.bowler}, ${over.complete ? 'went for' : 'has gone for'} ${count(over.runs, 'run')} with ${count(over.wickets, 'wicket')}: ${chips.join(' ')}.${over.complete ? '' : ' It is still in progress.'}`;
}

// About the present moment, so an earlier innings cannot answer them.
const LIVE_ONLY = new Set(['required', 'target', 'remaining', 'current_batters', 'current_bowler']);

function resolveInnings(scope, state) {
  const { leg } = matchOf(state.innings);
  if (scope === 'previous') return state.innings - 1;
  if (scope === 'first') return state.innings - (leg - 1);
  if (scope === 'second') return leg === 2 ? state.innings : null;
  return scope;
}

export async function answerQuestion(db, matchId, question, ai, context = null) {
  const local = parseQuestion(question, context);
  let plan = local,
    source = 'stored-data';
  if (ai.enabled) {
    try {
      const proposed = ai.plan
        ? await ai.plan(question)
        : { ...local, intent: await ai.intent(question) };
      if (local.intent !== 'unsupported') {
        // The deterministic reading wins; the label says whether the model agreed with it.
        if (proposed?.intent === local.intent) source = 'ai-assisted';
      } else if (guardPlan(question, proposed)) {
        plan = scopePlan(question, proposed);
        source = 'ai-assisted';
      }
    } catch {
      source = 'fallback';
    }
  }
  const {
    rows: [match],
  } = await db.query('SELECT * FROM matches WHERE id=$1', [matchId]);
  const respond = (text, seq, innings) => ({
    answer: text || REFUSAL,
    refused: !text,
    source,
    asOfSeq: seq,
    innings,
    plan: text
      ? {
          intent: plan.intent,
          player: plan.player,
          innings: plan.innings,
          over: plan.over,
          count: plan.count,
        }
      : null,
    suggestions: SUGGESTIONS[plan.intent] || SUGGESTIONS.default,
  });
  if (plan.intent === 'unsupported') return respond(null, match.seq, match.state.innings);

  let state = match.state,
    seq = match.seq;
  if (plan.innings != null) {
    const requested = resolveInnings(plan.innings, state);
    if (!Number.isSafeInteger(requested) || requested < 1 || requested > state.innings)
      return respond(null, seq, state.innings);
    const final = await lastBallOf(db, matchId, requested, seq);
    if (!final) return respond(null, seq, requested);
    state = final.state;
    seq = final.seq;
  }
  // The fan named a side (or one of its players): read the innings that side played.
  if (plan.batting != null && state.batting !== plan.batting) {
    const earlier = state.innings - 1;
    if (plan.innings != null || matchOf(state.innings).leg === 1 || LIVE_ONLY.has(plan.intent))
      return respond(null, seq, state.innings);
    const final = await lastBallOf(db, matchId, earlier, seq);
    if (!final) return respond(null, seq, earlier);
    state = final.state;
    seq = final.seq;
  }
  let loaded;
  const last = await lastBallOf(db, matchId, state.innings, seq);
  const text = await HANDLERS[plan.intent]({
    db,
    matchId,
    match,
    plan,
    s: state,
    last,
    team: TEAMS[state.batting],
    batters: Object.values(state.batters),
    bowlers: Object.values(state.bowlers),
    deliveries: () => (loaded ||= inningsDeliveries(db, matchId, state.innings, seq)),
  });
  return respond(text, seq, state.innings);
}
