import { inningsOver, matchOf, predictionWindow } from '../shared/predictions.js';

// `attack` lists the five bowlers used by the spell plan below; `keeper` takes stumpings.
export const TEAMS = [
  {
    code: 'IND',
    name: 'India',
    flag: '🇮🇳',
    players: [
      'Rohit Sharma',
      'Shubman Gill',
      'Virat Kohli',
      'Suryakumar Yadav',
      'KL Rahul',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    attack: [9, 10, 8, 7, 5],
    spinners: [7, 8],
    keeper: 4,
  },
  {
    code: 'AUS',
    name: 'Australia',
    flag: '🇦🇺',
    players: [
      'Travis Head',
      'Matthew Short',
      'Mitchell Marsh',
      'Josh Inglis',
      'Glenn Maxwell',
      'Tim David',
      'Marcus Stoinis',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    attack: [7, 8, 9, 10, 6],
    spinners: [9],
    keeper: 3,
  },
];

// Who bowls each of the 20 overs, as an index into `attack`. Every bowler gets exactly four
// overs (the T20 maximum) and nobody bowls two in a row.
export const SPELLS = [0, 1, 0, 1, 2, 3, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 0, 1, 0, 1];
export function bowlerFor(battingTeam, over) {
  const fielding = TEAMS[1 - battingTeam];
  return fielding.players[fielding.attack[SPELLS[(over - 1) % 20]]];
}

// What the API exposes: simulator internals such as the bowling plan stay server-side.
export const publicTeams = TEAMS.map(({ code, name, flag, players }) => ({
  code,
  name,
  flag,
  players,
}));

export function overs(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}
export function bucket(runs) {
  return runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+';
}
export function points(prediction, actual) {
  const order = ['0-5', '6-10', '11+'];
  const distance = Math.abs(order.indexOf(prediction) - order.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

// Odd innings open a match; even innings chase. `previous` is the final state of the innings
// before this one and is the only source of a target.
export function freshState(innings = 1, previous = null) {
  const { matchNo, leg } = matchOf(innings);
  const chasing = leg === 2 && previous;
  const opener = (matchNo - 1) % 2;
  return {
    innings,
    matchNo,
    leg,
    batting: chasing ? 1 - previous.batting : leg === 1 ? opener : 1 - opener,
    target: chasing ? previous.runs + 1 : null,
    first: chasing
      ? {
          batting: previous.batting,
          runs: previous.runs,
          wickets: previous.wickets,
          overs: overs(previous.legalBalls),
        }
      : null,
    result: null,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    striker: 0,
    nonStriker: 1,
    nextBatter: 2,
    batters: {},
    bowlers: {},
    overRuns: 0,
    overConceded: 0,
    extras: { wide: 0, noBall: 0, bye: 0, legBye: 0 },
    partnership: { runs: 0, balls: 0 },
    lastWicket: null,
    freeHit: false,
    lastOver: null,
    deliveryOver: 0,
    overs: '0.0',
    runRate: 0,
    required: null,
    predictionWindow: { innings, over: 1 },
  };
}

const EXTRA_KEY = { wide: 'wide', 'no-ball': 'noBall', bye: 'bye', 'leg-bye': 'legBye' };

export function describeDismissal(dismissal, bowler) {
  if (!dismissal) return 'out';
  const { kind, fielder } = dismissal;
  if (kind === 'caught') return fielder === bowler ? `c & b ${bowler}` : `c ${fielder} b ${bowler}`;
  if (kind === 'stumped') return `st ${fielder} b ${bowler}`;
  if (kind === 'run out') return `run out (${fielder})`;
  return kind === 'lbw' ? `lbw b ${bowler}` : `b ${bowler}`;
}

function resultOf(s) {
  if (!Number.isInteger(s.target)) return null;
  const batting = TEAMS[s.batting].name,
    fielding = TEAMS[1 - s.batting].name;
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (s.runs >= s.target) {
    const margin = 10 - s.wickets,
      left = 120 - s.legalBalls;
    return {
      type: 'chased',
      winner: s.batting,
      margin,
      text: `${batting} won by ${count(margin, 'wicket')}${left ? ` with ${count(left, 'ball')} left` : ''}`,
    };
  }
  if (s.runs === s.target - 1) return { type: 'tied', winner: null, margin: 0, text: 'Match tied' };
  const margin = s.target - 1 - s.runs;
  return {
    type: 'defended',
    winner: 1 - s.batting,
    margin,
    text: `${fielding} won by ${count(margin, 'run')}`,
  };
}

/**
 * Apply one delivery and return the immutable ball event with the resulting state.
 * outcome: { runs, extra, bat, wicket, dismissal, detail }
 *   runs  total runs added to the score, including any penalty run
 *   bat   runs off the bat on a no-ball (otherwise derived)
 */
export function delivery(state, outcome, seq) {
  const s = structuredClone(state);
  const { runs = 0, extra = null, wicket = false, dismissal = null, detail = null } = outcome;
  const legal = extra !== 'wide' && extra !== 'no-ball';
  const bat = extra === 'no-ball' ? (outcome.bat ?? 0) : extra ? 0 : runs;
  const conceded = extra === 'bye' || extra === 'leg-bye' ? 0 : runs;
  const team = TEAMS[s.batting];
  const batter = team.players[s.striker];
  const over = Math.floor(s.legalBalls / 6) + 1;
  const bowler = bowlerFor(s.batting, over);
  const label = `${over - 1}.${(s.legalBalls % 6) + 1}${legal ? '' : extra === 'wide' ? 'wd' : 'nb'}`;
  const isFreeHit = Boolean(state.freeHit);

  for (const name of [batter, team.players[s.nonStriker]])
    if (name) s.batters[name] ||= { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
  s.bowlers[bowler] ||= { name: bowler, runs: 0, legalBalls: 0, wickets: 0, maidens: 0 };
  // Snapshots stored before extras were itemised keep an honest "unclassified" remainder.
  s.extras ||= {
    wide: 0,
    noBall: 0,
    unclassified: s.runs - Object.values(s.batters).reduce((sum, b) => sum + b.runs, 0),
  };

  if (extra) s.extras[EXTRA_KEY[extra]] = (s.extras[EXTRA_KEY[extra]] || 0) + runs - bat;
  s.runs += runs;
  s.overRuns += runs;
  if (s.overConceded !== undefined) s.overConceded += conceded;
  s.bowlers[bowler].runs += conceded;
  s.batters[batter].runs += bat;
  if (bat === 4) s.batters[batter].fours++;
  if (bat === 6) s.batters[batter].sixes++;
  // A no-ball counts as a ball faced; a wide does not.
  if (extra !== 'wide') s.batters[batter].balls++;
  if (legal) {
    s.legalBalls++;
    s.bowlers[bowler].legalBalls++;
  }
  if (s.partnership) {
    s.partnership.runs += runs;
    if (extra !== 'wide') s.partnership.balls++;
  }

  const how = wicket ? describeDismissal(dismissal, bowler) : null;
  if (wicket) {
    s.wickets++;
    Object.assign(s.batters[batter], { out: true, how });
    if (dismissal?.kind !== 'run out') s.bowlers[bowler].wickets++;
    s.lastWicket = {
      name: batter,
      runs: s.batters[batter].runs,
      balls: s.batters[batter].balls,
      how,
      score: `${s.runs}/${s.wickets}`,
      overs: overs(s.legalBalls),
      stand: s.partnership || null,
    };
    s.partnership = { runs: 0, balls: 0 };
    s.striker = s.nextBatter++;
  } else {
    const ran = legal ? runs : runs - 1; // The penalty run is not run by the batters.
    if (ran % 2) [s.striker, s.nonStriker] = [s.nonStriker, s.striker];
  }
  s.freeHit = extra === 'no-ball' || (isFreeHit && extra === 'wide');

  const overComplete = legal && s.legalBalls % 6 === 0;
  const inningsComplete = inningsOver(s);
  const completedRuns = s.overRuns;
  if (overComplete) {
    if (s.overConceded === 0) s.bowlers[bowler].maidens = (s.bowlers[bowler].maidens || 0) + 1;
    s.lastOver = { over, runs: s.overRuns, bucket: bucket(s.overRuns), bowler };
    s.overRuns = 0;
    s.overConceded = 0;
    [s.striker, s.nonStriker] = [s.nonStriker, s.striker];
  }
  s.deliveryOver = over;
  s.predictionWindow = predictionWindow(s);
  s.overs = overs(s.legalBalls);
  s.runRate = s.legalBalls ? Number(((s.runs * 6) / s.legalBalls).toFixed(2)) : 0;
  if (Number.isInteger(s.target)) {
    const need = Math.max(0, s.target - s.runs),
      balls = 120 - s.legalBalls;
    s.required = {
      runs: need,
      balls,
      rate: balls ? Number(((need * 6) / balls).toFixed(2)) : null,
    };
    if (inningsComplete) s.result = resultOf(s);
  }
  return {
    type: 'ball',
    seq,
    innings: s.innings,
    over,
    label,
    batter,
    bowler,
    runs,
    bat,
    extra,
    wicket,
    dismissal,
    how,
    detail,
    freeHit: isFreeHit,
    legal,
    overComplete,
    inningsComplete,
    completedOverRuns: overComplete || inningsComplete ? completedRuns : null,
    state: s,
    createdAt: new Date().toISOString(),
  };
}

// The simulator records how each ball was played. Commentary may only describe shots,
// zones and lengths that were stored here.
const SHOTS = {
  0: [
    ['defensive push', 'cover', 'a good-length ball'],
    ['forward defence', 'mid-off', 'a good-length ball'],
    ['drive', 'mid-off', 'a full ball'],
    ['cut', 'point', 'a short ball'],
    ['nudge', 'midwicket', 'a good-length ball'],
  ],
  1: [
    ['push', 'cover', 'a good-length ball'],
    ['drive', 'long off', 'a full ball'],
    ['drive', 'long on', 'a full ball'],
    ['flick', 'midwicket', 'a good-length ball'],
    ['cut', 'point', 'a short ball'],
    ['glance', 'fine leg', 'a good-length ball'],
    ['dab', 'third man', 'a short ball'],
    ['clip', 'square leg', 'a full ball'],
  ],
  4: [
    ['cover drive', 'cover', 'a full ball'],
    ['pull', 'midwicket', 'a short ball'],
    ['cut', 'point', 'a short ball'],
    ['straight drive', 'mid-off', 'a full ball'],
    ['on drive', 'mid-on', 'a full ball'],
    ['flick', 'square leg', 'a good-length ball'],
    ['glance', 'fine leg', 'a good-length ball'],
    ['upper cut', 'third man', 'a short ball'],
  ],
  6: [
    ['pull', 'square leg', 'a short ball'],
    ['slog sweep', 'midwicket', 'a good-length ball'],
    ['lofted drive', 'long off', 'a full ball'],
    ['lofted drive', 'long on', 'a full ball'],
    ['flick', 'square leg', 'a full ball'],
    ['scoop', 'fine leg', 'a yorker'],
  ],
};
const pick = (list, random) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
function shotFor(runs, random) {
  const [shot, zone, length] = pick(SHOTS[runs] || SHOTS[1], random);
  return { shot, zone, length };
}

function dismissalFor(state, random) {
  const over = Math.floor(state.legalBalls / 6) + 1;
  const fielding = TEAMS[1 - state.batting];
  const bowler = bowlerFor(state.batting, over);
  const spin = fielding.spinners.some((i) => fielding.players[i] === bowler);
  const keeper = fielding.players[fielding.keeper];
  const r = random();
  if (r < 0.2) return { dismissal: { kind: 'bowled' }, detail: null };
  if (r < 0.3) return { dismissal: { kind: 'lbw' }, detail: null };
  if (r < 0.38)
    return {
      dismissal: { kind: 'run out', fielder: pick(fielding.players, random) },
      detail: null,
    };
  if (r < 0.45 && spin) return { dismissal: { kind: 'stumped', fielder: keeper }, detail: null };
  const { shot, length } = shotFor(random() < 0.6 ? 6 : 4, random);
  // Zone is omitted on catches: the ball never reached one.
  return {
    dismissal: { kind: 'caught', fielder: pick(fielding.players, random) },
    detail: { shot, length },
  };
}

export function randomOutcome(random = Math.random, state = freshState()) {
  const over = Math.floor(state.legalBalls / 6) + 1;
  const attacking = over <= 6 || over >= 17;
  const r = random();
  if (r < 0.03) return { runs: random() < 0.04 ? 5 : 1, extra: 'wide' };
  if (r < 0.038) {
    const bat = pick([0, 0, 1, 1, 2, 4, 6], random);
    return { runs: 1 + bat, bat, extra: 'no-ball', detail: bat ? shotFor(bat, random) : null };
  }
  if (r < 0.05) return { runs: 1, extra: 'leg-bye' };
  if (r < 0.055) return { runs: pick([1, 1, 2, 4], random), extra: 'bye' };
  if (r < (attacking ? 0.112 : 0.098)) {
    // Bowled, caught, lbw and stumped are not possible off a free hit.
    if (state.freeHit) return { runs: 0, detail: shotFor(0, random) };
    return { runs: 0, wicket: true, ...dismissalFor(state, random) };
  }
  const weights = attacking
    ? [
        [0, 0.33],
        [1, 0.31],
        [2, 0.07],
        [3, 0.005],
        [4, 0.18],
        [6, 0.105],
      ]
    : [
        [0, 0.31],
        [1, 0.46],
        [2, 0.09],
        [3, 0.005],
        [4, 0.09],
        [6, 0.045],
      ];
  let left = random();
  for (const [runs, weight] of weights)
    if ((left -= weight) < 0) return { runs, detail: shotFor(runs, random) };
  return { runs: 0, detail: shotFor(0, random) };
}
