import { predictionWindow } from '../shared/predictions.js';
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
  },
];
export function freshState(innings = 1) {
  return {
    innings,
    batting: (innings - 1) % 2,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    striker: 0,
    nonStriker: 1,
    nextBatter: 2,
    batters: {},
    bowlers: {},
    overRuns: 0,
    extras: { wide: 0, noBall: 0 },
    lastOver: null,
    deliveryOver: 0,
    overs: '0.0',
    runRate: 0,
    predictionWindow: { innings, over: 1 },
  };
}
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
export function delivery(state, outcome, seq) {
  const s = structuredClone(state);
  const { runs = 0, extra = null, wicket = false } = outcome;
  const legal = !extra;
  const batter = TEAMS[s.batting].players[s.striker];
  const bowler = TEAMS[1 - s.batting].players[7 + (Math.floor(s.legalBalls / 6) % 4)];
  const over = Math.floor(s.legalBalls / 6) + 1;
  const label = `${over - 1}.${(s.legalBalls % 6) + 1}${legal ? '' : extra === 'wide' ? 'wd' : 'nb'}`;
  s.batters[batter] ||= { name: batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
  s.bowlers[bowler] ||= { name: bowler, runs: 0, legalBalls: 0, wickets: 0 };
  s.extras ||= {
    wide: 0,
    noBall: 0,
    unclassified: s.runs - Object.values(s.batters).reduce((sum, b) => sum + b.runs, 0),
  };
  if (extra) s.extras[extra === 'wide' ? 'wide' : 'noBall'] += runs;
  s.runs += runs;
  s.overRuns += runs;
  s.bowlers[bowler].runs += runs;
  if (legal) {
    s.legalBalls++;
    s.batters[batter].balls++;
    s.bowlers[bowler].legalBalls++;
    s.batters[batter].runs += runs;
    if (runs === 4) s.batters[batter].fours++;
    if (runs === 6) s.batters[batter].sixes++;
  }
  if (wicket) {
    s.wickets++;
    s.batters[batter].out = true;
    s.bowlers[bowler].wickets++;
    s.striker = s.nextBatter++;
  } else if (legal && runs % 2) [s.striker, s.nonStriker] = [s.nonStriker, s.striker];
  const overComplete = legal && s.legalBalls % 6 === 0;
  const inningsComplete = s.legalBalls >= 120 || s.wickets >= 10;
  const completedRuns = s.overRuns;
  if (overComplete) {
    s.lastOver = { over, runs: s.overRuns, bucket: bucket(s.overRuns) };
    s.overRuns = 0;
    [s.striker, s.nonStriker] = [s.nonStriker, s.striker];
  }
  s.deliveryOver = over;
  s.predictionWindow = predictionWindow(s);
  s.overs = overs(s.legalBalls);
  s.runRate = s.legalBalls ? Number(((s.runs * 6) / s.legalBalls).toFixed(2)) : 0;
  const ball = {
    type: 'ball',
    seq,
    innings: s.innings,
    over,
    label,
    batter,
    bowler,
    runs,
    extra,
    wicket,
    legal,
    overComplete,
    inningsComplete,
    completedOverRuns: overComplete || inningsComplete ? completedRuns : null,
    state: s,
    createdAt: new Date().toISOString(),
  };
  return ball;
}
export function randomOutcome(random = Math.random) {
  const r = random();
  if (r < 0.025) return { runs: 1, extra: 'wide' };
  if (r < 0.04) return { runs: 1, extra: 'no-ball' };
  if (r < 0.075) return { runs: 0, wicket: true };
  if (r < 0.3) return { runs: 0 };
  if (r < 0.62) return { runs: 1 };
  if (r < 0.75) return { runs: 2 };
  if (r < 0.91) return { runs: 4 };
  return { runs: 6 };
}
export function fallbackCommentary(b) {
  if (b.wicket) return `${b.bowler} gets the breakthrough! ${b.batter} is on the way back.`;
  if (b.extra)
    return `${b.bowler} concedes a ${b.extra}. An extra run, and the delivery must be bowled again.`;
  if (b.runs === 6) return `${b.batter} scores six off ${b.bowler}.`;
  if (b.runs === 4) return `${b.batter} scores four off ${b.bowler}.`;
  if (b.runs === 0) return `${b.bowler} keeps it tight. No run for ${b.batter}.`;
  return `${b.batter} keeps the scoreboard moving with ${b.runs === 1 ? 'a single' : 'two runs'}.`;
}
