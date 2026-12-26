import { TEAMS } from './cricket.js';

// Commentary is language with holes in it. A template (written here or by the model) may only
// contain placeholders; this module fills them from the stored delivery. The model therefore
// never emits a number, a name, a shot or a direction, and validateTemplate() rejects any
// template that tries.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The outcome class decides which facts exist and which words would be false.
export function situationOf(ball) {
  if (ball.wicket) return `wicket:${ball.dismissal?.kind || 'unspecified'}`;
  if (ball.extra === 'no-ball') return ball.bat ? 'no-ball:runs' : 'no-ball';
  if (ball.extra === 'wide') return ball.runs > 1 ? 'wide:runs' : 'wide';
  if (ball.extra) return ball.extra;
  const name = { 0: 'dot', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 6: 'six' }[ball.runs];
  return `${name || 'runs'}${ball.detail ? ':shot' : ''}`;
}
// A second sentence is added when the ball closes an over or an innings.
export function closingOf(ball) {
  if (ball.inningsComplete)
    return ball.state.result ? `match:${ball.state.result.type}` : 'innings';
  return ball.overComplete ? 'over' : null;
}

export function factsOf(ball) {
  const s = ball.state,
    batter = s.batters[ball.batter] || { runs: 0, balls: 0 },
    bowler = s.bowlers[ball.bowler] || { runs: 0, wickets: 0 };
  const facts = {
    batter: ball.batter,
    bowler: ball.bowler,
    score: `${s.runs}/${s.wickets}`,
    batter_score: `${batter.runs} off ${batter.balls}`,
    bowler_figures: `${bowler.wickets}/${bowler.runs}`,
    over_runs: plural(ball.completedOverRuns ?? s.overRuns, 'run'),
    team: TEAMS[s.batting].name,
  };
  if (ball.detail?.shot) facts.shot = ball.detail.shot;
  if (ball.detail?.zone) facts.zone = ball.detail.zone;
  if (ball.detail?.length) facts.length = ball.detail.length;
  if (ball.dismissal?.fielder) facts.fielder = ball.dismissal.fielder;
  if (ball.extra) facts.extra_runs = plural(ball.runs, 'run');
  if (ball.overComplete || ball.inningsComplete) facts.over = String(ball.over);
  if (s.result) facts.result = s.result.text;
  if (s.required && !ball.inningsComplete)
    facts.chase = `${plural(s.required.runs, 'run')} needed from ${plural(s.required.balls, 'ball')}`;
  return facts;
}

const SHOT_FACTS = ['batter', 'bowler', 'shot', 'zone', 'length'];
const BASIC_FACTS = ['batter', 'bowler'];
// Per situation: allowed placeholders, a plain description for the model, and our own templates.
export const SITUATIONS = {
  'dot:shot': {
    facts: SHOT_FACTS,
    brief: 'A dot ball: no run scored. The batter played {shot} towards {zone} off {length}.',
    lines: [
      '{batter} plays the {shot} towards {zone}. No run.',
      '{bowler} lands {length} and {batter} finds the fielder at {zone}. No run.',
      'No run. {batter} plays the {shot} straight to the fielder at {zone}.',
      '{bowler} keeps {batter} quiet with {length}.',
    ],
  },
  dot: {
    facts: BASIC_FACTS,
    brief: 'A dot ball: no run scored.',
    lines: ['{bowler} keeps it tight. No run for {batter}.', 'No run. {bowler} to {batter}.'],
  },
  'one:shot': {
    facts: SHOT_FACTS,
    brief: 'A single: exactly one run, from {shot} into {zone} off {length}.',
    lines: [
      '{batter} plays the {shot} into {zone} and takes a single.',
      'A single for {batter}, worked into {zone} off {bowler}.',
      '{bowler} offers {length}; {batter} uses the {shot} and rotates the strike.',
      '{batter} finds a gap at {zone} and they cross for one.',
    ],
  },
  one: {
    facts: BASIC_FACTS,
    brief: 'A single: exactly one run.',
    lines: ['{batter} keeps the scoreboard moving with a single.'],
  },
  'two:shot': {
    facts: SHOT_FACTS,
    brief: 'Exactly two runs, from {shot} into {zone}.',
    lines: [
      '{batter} plays the {shot} into {zone} and comes back for two.',
      'Two more to {batter}, placed into the gap at {zone}.',
      '{bowler} is worked away through {zone}. They run two.',
    ],
  },
  two: {
    facts: BASIC_FACTS,
    brief: 'Exactly two runs.',
    lines: ['{batter} keeps the scoreboard moving with two runs.'],
  },
  'three:shot': {
    facts: SHOT_FACTS,
    brief: 'Exactly three runs, all run, from {shot} into {zone}.',
    lines: ['{batter} threads the {shot} through {zone} and they run three.'],
  },
  'four:shot': {
    facts: SHOT_FACTS,
    brief: 'A boundary four, from {shot} through {zone} off {length}.',
    lines: [
      'Four! {batter} plays the {shot} through {zone}.',
      '{length_cap} from {bowler}, and {batter} puts it away through {zone} for four.',
      '{batter} times the {shot} and it races through {zone}. Four.',
      'Four more. {bowler} is punished through {zone} by {batter}.',
    ],
  },
  four: {
    facts: BASIC_FACTS,
    brief: 'A boundary four.',
    lines: ['{batter} scores four off {bowler}.'],
  },
  'six:shot': {
    facts: SHOT_FACTS,
    brief: 'A six, hit clean over the rope, from {shot} over {zone} off {length}.',
    lines: [
      'Six! {batter} launches the {shot} over {zone}.',
      '{batter} clears the rope at {zone}. That is six off {bowler}.',
      '{length_cap} from {bowler} disappears over {zone}. Six to {batter}.',
      'All the way. {batter} picks out {zone} with the {shot} for six.',
    ],
  },
  six: { facts: BASIC_FACTS, brief: 'A six.', lines: ['{batter} scores six off {bowler}.'] },
  runs: {
    facts: BASIC_FACTS,
    brief: 'Runs scored off the bat.',
    lines: ['{batter} adds to the total off {bowler}.'],
  },
  wide: {
    facts: BASIC_FACTS,
    brief: 'A wide: one extra run, and the ball must be bowled again.',
    lines: [
      'Wide from {bowler}. An extra run, and it has to be re-bowled.',
      '{bowler} strays out of {batter}’s reach. Wide called.',
    ],
  },
  'wide:runs': {
    facts: [...BASIC_FACTS, 'extra_runs'],
    brief: 'A wide that beat the keeper; {extra_runs} added in total.',
    lines: ['Wide from {bowler}, and it beats the keeper. {extra_runs} added to the total.'],
  },
  'no-ball': {
    facts: BASIC_FACTS,
    brief: 'A no-ball with nothing off the bat. The next ball is a free hit.',
    lines: ['No-ball from {bowler}. {batter} has a free hit coming.'],
  },
  'no-ball:runs': {
    facts: [...BASIC_FACTS, 'extra_runs'],
    brief:
      'A no-ball the batter also scored from; {extra_runs} added in total. The next ball is a free hit.',
    lines: [
      'No-ball from {bowler}, and {batter} cashes in. {extra_runs} from it, with a free hit to follow.',
    ],
  },
  bye: {
    facts: [...BASIC_FACTS, 'extra_runs'],
    brief: 'Byes: the ball passed everyone without touching the bat. {extra_runs} added.',
    lines: ['Past {batter} and past the keeper. {extra_runs} in byes.'],
  },
  'leg-bye': {
    facts: [...BASIC_FACTS, 'extra_runs'],
    brief: 'A leg bye off the pads. {extra_runs} added, none to the batter.',
    lines: ['Off the pads of {batter}, and they steal a leg bye.'],
  },
  'wicket:bowled': {
    facts: [...BASIC_FACTS, 'batter_score', 'bowler_figures'],
    brief: 'Wicket: bowled. {batter} is out for {batter_score}.',
    lines: [
      'Bowled him! {bowler} hits the stumps and {batter} goes for {batter_score}.',
      '{bowler} gets through {batter} and into the stumps. Gone for {batter_score}.',
    ],
  },
  'wicket:lbw': {
    facts: [...BASIC_FACTS, 'batter_score', 'bowler_figures'],
    brief: 'Wicket: leg before wicket. {batter} is out for {batter_score}.',
    lines: ['Trapped in front! {bowler} has {batter} lbw for {batter_score}.'],
  },
  'wicket:caught': {
    facts: [...BASIC_FACTS, 'fielder', 'shot', 'length', 'batter_score', 'bowler_figures'],
    brief:
      'Wicket: caught by {fielder} (who may also be the bowler). {batter} tried the {shot} and is out for {batter_score}.',
    lines: [
      'Taken! {batter} goes for the {shot} and {fielder} holds the catch. Out for {batter_score}.',
      '{bowler} strikes. {batter} is caught by {fielder} for {batter_score}.',
    ],
  },
  'wicket:stumped': {
    facts: [...BASIC_FACTS, 'fielder', 'batter_score', 'bowler_figures'],
    brief: 'Wicket: stumped by the keeper {fielder}. {batter} is out for {batter_score}.',
    lines: ['Stumped! {batter} is out of the crease and {fielder} does the rest. {batter_score}.'],
  },
  'wicket:run out': {
    facts: [...BASIC_FACTS, 'fielder', 'batter_score'],
    brief: 'Wicket: run out by {fielder}, not credited to the bowler. Out for {batter_score}.',
    lines: ['Run out! {fielder} beats {batter} to it. Gone for {batter_score}.'],
  },
  'wicket:unspecified': {
    facts: [...BASIC_FACTS, 'batter_score', 'bowler_figures'],
    brief: 'Wicket. {batter} is out for {batter_score}.',
    lines: ['{bowler} gets the breakthrough! {batter} is on the way back for {batter_score}.'],
  },
  over: {
    facts: ['over', 'over_runs', 'score', 'team', 'chase', 'bowler_figures', 'bowler'],
    brief: 'A second sentence closing the over: {over_runs} came from it and {team} are {score}.',
    lines: [
      '{over_runs} from the over. {team} are {score}.',
      'End of over {over}: {score}, with {over_runs} from it.',
    ],
  },
  innings: {
    facts: ['score', 'team'],
    brief: 'A second sentence closing the first innings: {team} finish on {score}.',
    lines: ['That is the innings. {team} finish on {score}.'],
  },
  'match:chased': {
    facts: ['result', 'score', 'team'],
    brief: 'A second sentence ending the match. The chase succeeded: {result}.',
    lines: ['And that is the match. {result}.'],
  },
  'match:defended': {
    facts: ['result', 'score', 'team'],
    brief: 'A second sentence ending the match. The total was defended: {result}.',
    lines: ['It is all over. {result}.'],
  },
  'match:tied': {
    facts: ['result', 'score', 'team'],
    brief: 'A second sentence ending the match: scores are level. {result}.',
    lines: ['Scores level at the end. {result}.'],
  },
};

// Words that would assert something the ball record does not contain.
const UNSUPPORTED =
  /\b(crowd|maiden|ton|tons|duck|ducks|drop(?:s|ped)?|fans?|stands?|stadium|roar\w*|cheer\w*|applau\w*|record\w*|histor\w*|career|centur\w*|hundred|fifty|half[- ]century|milestone|hat[- ]?trick|debut|captain|review\w*|umpire|drs|injur\w*|world|cup|tournament|season|series|final|legend\w*|greatest|best|worst|fastest|slowest|always|never|usual\w*|again|favou?rite|yesterday|tomorrow|today|weather|rain|wind|pitch|swing\w*|seam\w*|spin\w*|googly|pace|kph|mph|metres?|meters?|inside|outside|edge[sd]?|helmet|slip|gully)\b/i;
// Facts that exist but must come from their placeholder so they match the stored value.
const MUST_BE_PLACEHOLDER =
  /\b(cover|point|midwicket|mid-?wicket|mid-?on|mid-?off|square leg|fine leg|third man|long[- ]?on|long[- ]?off|drive[sn]?|drove|driving|pull(?:s|ed)?|cuts?|sweep\w*|swept|flick\w*|glanc\w*|scoop\w*|hook\w*|dab\w*|yorker|bouncer|full toss|short ball|full ball|good[- ]length)\b/i;
// Outcome vocabulary and the situations where each word is true.
const OUTCOME_WORDS = [
  [/\b(fours?|boundary)\b/i, /^four/],
  [/\b(six(?:es)?|sixer|maximum|rope)\b/i, /^six/],
  [/\b(single|one)\b/i, /^one/],
  [/\b(two|couple|brace)\b/i, /^two/],
  [/\b(three)\b/i, /^three/],
  [
    /\b(wickets?|dismiss\w*|departs?|stumps|castled|timber|bowled him|out for|gone for)\b/i,
    /^wicket/,
  ],
  [/\b(caught|catch|holds on|taken)\b/i, /^wicket:caught/],
  [/\b(lbw|in front|leg before)\b/i, /^wicket:lbw/],
  [/\b(stumped|stumping)\b/i, /^wicket:stumped/],
  [/\b(run out|direct hit)\b/i, /^wicket:run out/],
  [/\b(no run|dot)\b/i, /^dot/],
  [/\bwide\b/i, /^wide/],
  [/\b(no-?ball|free hit)\b/i, /^no-ball/],
  [/\b(leg[- ]?byes?)\b/i, /^leg-bye/],
  [/\bbyes?\b/i, /^(bye|leg-bye)/],
  [/\b(won|wins?|victory|defeat\w*|match|chased?)\b/i, /^match/],
  [/\b(tie[sd]?|level)\b/i, /^match:tied/],
  [/\binnings\b/i, /^(innings|match)/],
];
// Names the model must never write itself, wherever they fall in the sentence.
const REAL_NAMES = new RegExp(
  `\\b(?:${[
    ...new Set(TEAMS.flatMap((team) => team.players.flatMap((player) => player.split(' ')))),
    ...'Dhoni Smith Warner Maxwell Pant Iyer Siraj Shami Ashwin Labuschagne Green Lyon Khawaja Stokes Root Babar Williamson'.split(
      ' ',
    ),
  ].join('|')})\\b`,
);
const TEAM_WORDS = /\b(?:india|indian|indians|australia|australian|australians|aussies?)\b/i;
const NUMBER_WORDS =
  /\b(five|seven|eight|nine|ten|eleven|twelve|dozen|twenty|thirty|forty|first|second|third|fourth|fifth|double|triple|twice|half)\b/i;

export function validateTemplate(text, key) {
  const situation = SITUATIONS[key];
  if (!situation || typeof text !== 'string') return false;
  const clean = text.trim();
  if (
    clean.length < 10 ||
    clean.length > 170 ||
    /[\n\r<>[\]`"*_#\\]/.test(clean.replace(/\{\w+\}/g, ''))
  )
    return false;
  const used = [...clean.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  if (!used.length || used.some((name) => !situation.facts.includes(name))) return false;
  const words = clean.replace(/\{\w+\}/g, 'X');
  if (/[{}\d]/.test(words)) return false;
  if (REAL_NAMES.test(words) || TEAM_WORDS.test(words)) return false;
  if (UNSUPPORTED.test(words) || MUST_BE_PLACEHOLDER.test(words) || NUMBER_WORDS.test(words))
    return false;
  if (OUTCOME_WORDS.some(([word, where]) => word.test(words) && !where.test(key))) return false;
  // A capital in the middle of a sentence is an invented name.
  return !/[^.!?X\s]\s+[A-WYZ][a-z]/.test(words);
}

export function render(template, facts) {
  let missing = false;
  const text = template.replace(/\{(\w+)\}/g, (_match, name) => {
    const cap = name.endsWith('_cap');
    const value = facts[cap ? name.slice(0, -4) : name];
    if (value === undefined) missing = true;
    return cap && value ? value[0].toUpperCase() + value.slice(1) : value;
  });
  if (missing) return null;
  return text.replace(/(^|[.!?]\s+)([a-z])/g, (_m, lead, letter) => lead + letter.toUpperCase());
}

// Rotates through a list using the global sequence, so consecutive balls differ and the same
// ball always renders the same way on every replica.
function choose(list, seq, facts) {
  for (let i = 0; i < list.length; i++) {
    const text = render(list[(seq * 7 + i) % list.length], facts);
    if (text) return text;
  }
  return null;
}

export function localCommentary(ball) {
  const facts = factsOf(ball),
    closing = closingOf(ball);
  const main = choose(SITUATIONS[situationOf(ball)].lines, ball.seq, facts);
  const end = closing && choose(SITUATIONS[closing].lines, ball.seq, facts);
  return end ? `${main} ${end}` : main;
}

/** Render from model-written templates, or null when the bank cannot cover this ball. */
export function bankCommentary(ball, bank) {
  const facts = factsOf(ball),
    closing = closingOf(ball);
  const main = choose(bank.get(situationOf(ball)) || [], ball.seq, facts);
  if (!main) return null;
  if (!closing) return main;
  const end = choose(bank.get(closing) || SITUATIONS[closing].lines, ball.seq, facts);
  return `${main} ${end}`;
}

// Wickets and match-ending balls earn their own model call. `tags` are verified context the
// model may allude to in words; they never carry figures.
export function momentOf(ball) {
  if (!ball.wicket && !ball.inningsComplete) return null;
  const s = ball.state,
    tags = [];
  if (ball.wicket) {
    const balls = s.batters[ball.batter]?.balls;
    if (s.batters[ball.batter]?.runs === 0) tags.push('the batter fell without scoring');
    else if (s.batters[ball.batter]?.runs >= 40) tags.push('the batter was well set');
    if (balls <= 3) tags.push('the batter had only just arrived');
    if (s.bowlers[ball.bowler]?.wickets >= 3 && ball.dismissal?.kind !== 'run out')
      tags.push('the bowler has been the pick of the attack');
    if (s.wickets === 10) tags.push('the batting side is all out');
  }
  if (s.required && !ball.inningsComplete && s.required.rate > 12)
    tags.push('the chase is getting steep');
  return { key: situationOf(ball), tags };
}
