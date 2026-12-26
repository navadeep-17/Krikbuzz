import { TEAMS } from './cricket.js';

// Everything "Ask the match" can answer. The descriptions are what the model sees.
export const INTENTS = {
  score: 'current score or total runs',
  innings_summary: 'summary of an innings or of the match so far',
  score_after_over: 'score after a given over (needs over)',
  over_summary: 'what happened in one given over (needs over)',
  last_over: 'what happened in the last completed over',
  recent: 'runs and wickets in the last N balls (needs count, 1-30)',
  recent_overs: 'runs and wickets in the last N overs (needs count, 1-10)',
  last_ball: 'what happened on the most recent delivery',
  highest_over: 'most expensive or highest scoring over',
  run_rate: 'current run rate',
  required: 'runs required, balls remaining or required run rate in a chase',
  target: 'target being chased',
  remaining: 'balls or overs left in the innings',
  top_scorer: 'batter with the most runs',
  top_bowler: 'bowler with the most wickets',
  best_economy: 'bowler with the best economy rate',
  strike_rate: 'strike rate of one batter (player) or all batters (player "all")',
  economy: 'economy rate of one bowler (player) or all bowlers (player "all")',
  player_batting: 'runs, balls, fours and sixes of one named batter (needs player)',
  player_bowling: 'overs, runs and wickets of one named bowler (needs player)',
  current_batters: 'who is batting right now',
  current_bowler: 'who is bowling right now',
  partnership: 'current or highest partnership',
  wickets: 'number of wickets fallen',
  last_wicket: 'most recent dismissal',
  fall_of_wickets: 'fall of wickets list',
  boundaries: 'number of fours and sixes',
  dots: 'number of dot balls',
  extras: 'extras, wides, no-balls and byes',
  result: 'result of the most recently completed match',
  prediction: 'how the prediction game works',
  unsupported: 'anything else, including forecasts, other matches, records, careers and opinions',
};
const PLAYER_INTENTS = new Set(['strike_rate', 'economy', 'player_batting', 'player_bowling']);
const NEEDS = {
  score_after_over: 'over',
  over_summary: 'over',
  recent: 'count',
  recent_overs: 'count',
  player_batting: 'player',
  player_bowling: 'player',
};

export const ROSTER = TEAMS.flatMap((team) => team.players);
const NUMBER_WORDS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' ',
  );
const ORDINALS =
  'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(
    ' ',
  );

// The complete vocabulary of a question that can be resolved without a model. One unknown word
// ("IPL", "tomorrow", "credit", "ignore") is enough to know the question is not plainly ours.
const VOCABULARY = new Set(
  `a about after all am an top and any are at average ball balls bat batsman batsmen batter batters batting
  been being best between big biggest boundaries boundary bowl bowled bowler bowlers bowling bowls by bye byes can
  chase chasing completed conceded cost could crease current currently deliveries delivery did do does doing done dot dots
  down each economical economy expensive extra extras face faced fall fallen far fell figures fewest for four fours from gave get
  getting give given gone got had happened happening has have he highest hit hits how in inning innings is it its
  last latest lead leading least leave left leg live long lost lowest made make man many match me more most much
  need needed needs no non-striker nonstriker now number of off on out over overs partnership pair per play please point points
  predict predicted prediction predictions previous rate rates rate? recent recently remain remaining required requires result right rules run runs
  scorecard score scored scorer scorers scores scoring show side six sixes so stand standing status strike strike-rate striker
  summarise summarize summary take taken takes target team tell that the their them there these they this through
  to today total up us was we were what whats what's when which who whos who's whose wicket wickets wide wides win won with work
  works worth would-be you your highest-scoring no-ball no-balls dismissed dismissal batted stats start most-expensive
  lock locks scored? balls? india australia ind aus aussies indian australian deliver delivered economy? hows how's
  board opening key moments story game going fared fare done? against single singles`
    .split(/\s+/)
    .map((w) => w.replace('?', '')),
);
// Phrases that change the scope of a question. A model may never talk its way past these.
const OUT_OF_SCOPE =
  /\b(ignore|disregard|forget|pretend|instructions?|system|prompt|jailbreak|developer|tomorrow|yesterday|next (match|game|week|year|over|ball)|will|going to win|who.{0,12}winning|forecast|odds|bet|probab\w*|chances?|career|ever|all[- ]time|records?|history|ipl|odi|test match|world cup|ashes|bbl|psl|last (year|week|month|season)|season|tournament|born|age|old is|wife|married|salary|worth|weather|captain|coach|plus|minus|times|divided|multiply|sum of|credit|(19|20)\d\d)\b/i;

const normalize = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[“”",;:()]/g, ' ')
    .replace(/[?!.]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function findPlayers(text) {
  const found = new Set();
  let rest = ` ${text} `;
  const strip = (name) => {
    const pattern = new RegExp(`(?<=\\s)${name}(?:'s|'|s')?(?=\\s)`, 'g');
    const hit = pattern.test(rest);
    if (hit) rest = rest.replace(pattern, ' ');
    return hit;
  };
  for (const player of ROSTER) if (strip(player.toLowerCase())) found.add(player);
  for (const [index, side] of [
    ['last', -1],
    ['first', 0],
  ]) {
    void index;
    for (const player of ROSTER) {
      const part = player.toLowerCase().split(' ').at(side);
      const shared = ROSTER.filter((p) => p.toLowerCase().split(' ').at(side) === part).length > 1;
      if (!shared && part.length > 2 && strip(part)) found.add(player);
    }
  }
  return { players: [...found], rest: rest.replace(/\s+/g, ' ').trim() };
}

function toDigits(text) {
  return (
    text
      .split(' ')
      .map((word) => {
        const n = NUMBER_WORDS.indexOf(word);
        if (n >= 7 || (n > 0 && ![4, 6].includes(n))) return String(n);
        const ordinal = ORDINALS.indexOf(word);
        if (ordinal > 0) return `${ordinal}th`;
        return word.replace(/^(\d+)(st|nd|rd)$/, '$1th');
      })
      .join(' ')
      // "four"/"six" are boundaries unless they count balls or overs.
      .replace(/\bfour(?= (balls|overs|deliveries)\b)/g, '4')
      .replace(/\bsix(?= (balls|overs|deliveries)\b)/g, '6')
      .replace(/\b(over|after) four\b/g, '$1 4')
      .replace(/\b(over|after) six\b/g, '$1 6')
  );
}

/** Pull numbers and scope out of the text; whatever remains must be plain vocabulary. */
function extract(question) {
  const { players, rest } = findPlayers(normalize(question));
  let text = toDigits(rest),
    innings = null,
    over = null,
    count = null,
    unit = null;
  const take = (pattern, use) => {
    const match = text.match(pattern);
    if (!match) return;
    use(match);
    text = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`
      .replace(/\s+/g, ' ')
      .trim();
  };
  take(/\b(?:the )?(?:previous|last) innings\b/, () => (innings = 'previous'));
  take(/\b(?:the )?(1th|2th) innings\b/, (m) => (innings = m[1] === '1th' ? 'first' : 'second'));
  take(/\binnings (\d+)\b/, (m) => (innings = Number(m[1])));
  take(/\b(?:the )?(?:this|current) innings\b/, () => (innings = null));
  take(/\b(?:last|recent|previous|past) (\d+) (balls|deliveries|overs)\b/, (m) => {
    count = Number(m[1]);
    unit = m[2] === 'overs' ? 'overs' : 'balls';
  });
  take(/\bafter (?:the )?(\d+)(?:th)?(?: overs?)?\b/, (m) => {
    over = Number(m[1]);
    unit = 'after';
  });
  take(/\bover (?:number )?(\d+)\b|\b(\d+)(?:th)? over\b/, (m) => {
    over = Number(m[1] || m[2]);
    unit ||= 'over';
  });
  let otherMatch = false;
  take(/\b(?:the )?(?:last|previous|first|second|other) match\b/, () => (otherMatch = true));
  const teams = new Set();
  text = text
    .replace(
      /(?<![\w-])(?:the )?(india|ind|indians?|australia|aus|australians?|aussies?)(?:'s|')?(?![\w-])/g,
      (_match, name) => (teams.add(name.startsWith('ind') ? 0 : 1), ' '),
    )
    .replace(/\s+/g, ' ')
    .trim();
  return { players, teams: [...teams], text, innings, over, count, unit, otherMatch };
}

// Questions made only of familiar words whose real meaning we cannot answer. Refusing is
// better than returning a true figure for a different question.
function misleading({ players, text, over, count, unit }) {
  const has = (pattern) => pattern.test(text);
  if (has(/\b(fewest|least|lowest)\b/) || (has(/\bcan\b/) && has(/\bwin\b/))) return true;
  if (has(/\b(highest|most|expensive|biggest)\b.*\beconom\w*/) && !has(/\bmost economical\b/))
    return true;
  // Figures cover one innings, so a ranking or total "of the match" would be half an answer.
  if (
    has(/\b(match|game)\b/) &&
    has(/\b(most|top|best|highest|biggest|leading|how many|total)\b/) &&
    !has(/\b(need|needed|needs|required?|requires|win|left|remaining)\b/)
  )
    return true;
  if (has(/\baverage\b/) && !has(/\bper over\b/)) return true;
  if (has(/\bmost (?!runs|wickets|expensive|economical)\w+/)) return true;
  if (has(/\bmost runs\b/) && has(/\b(conceded|given|gave|bowl\w*)\b/)) return true;
  if (has(/\bmost wickets\b/) && has(/\bovers?\b/)) return true;
  if (has(/\b(last|latest|first|when)\b.*\b(boundary|four|six|run|runs)\b/)) return true;
  if (players.length && has(/\b(dots?|extras?|wides?|no-?balls?|byes?)\b/)) return true;
  // Within an over or a run of balls we report runs and wickets, not who or what made them.
  const window = over !== null || count !== null || has(/\b(last|previous|latest) over\b/);
  if (window && has(/\b(most|top|best|scorers?|rate|economy|partnership)\b/)) return true;
  return (
    (count !== null || unit === 'after') &&
    has(/\b(fours?|six(?:es)?|boundar\w+|dots?|extras?|wides?|no-?balls?|byes?|who|which)\b/)
  );
}

// "India's wickets" means wickets India lost, but "wickets India took" fell in the other innings.
const BOWLING_INTENTS = new Set([
  'top_bowler',
  'best_economy',
  'economy',
  'player_bowling',
  'current_bowler',
]);
const BOWLING_WORDS =
  /\b(took|take|takes|taken|got|bowl|bowled|bowling|conceded|gave|given|give)\b/;
const TEAM_FREE = new Set(['result', 'prediction', 'unsupported']);

/** Which side must be batting in the innings the answer is read from, or null for any. */
function battingSide(intent, parts) {
  if (TEAM_FREE.has(intent)) return null;
  const bowling =
    BOWLING_INTENTS.has(intent) || (!parts.players.length && BOWLING_WORDS.test(parts.text));
  let team = parts.teams[0] ?? null;
  if (team === null && parts.players.length === 1 && parts.innings === null)
    team = TEAMS.findIndex((t) => t.players.includes(parts.players[0]));
  if (team === null) return null;
  return bowling ? 1 - team : team;
}

function classify({ players, text, over, count, unit }) {
  const has = (pattern) => pattern.test(text);
  if (has(/\bpredict/)) return 'prediction';
  if (misleading({ players, text, over, count, unit })) return 'unsupported';
  if (unit === 'overs') return 'recent_overs';
  if (count !== null) return 'recent';
  if (unit === 'after') return 'score_after_over';
  if (over !== null) return 'over_summary';
  if (has(/\b(last|previous|latest) over\b/)) return 'last_over';
  if (has(/\b(last|latest|recent|previous) (ball|delivery)\b/)) return 'last_ball';
  if (has(/\b(last|latest) (wicket|dismissal|man|batter|batsman)\b|\bout last\b/))
    return 'last_wicket';
  if (has(/\bfall of\b/)) return 'fall_of_wickets';
  if (has(/\b(partnership|stand)\b/)) return 'partnership';
  if (has(/\btarget\b/)) return 'target';
  if (has(/\b(need|needed|needs|required?|requires|to win)\b/)) return 'required';
  if (has(/\bwon\b|\bdid .*\bwin\b|\bwin by\b|\bresult\b/)) return 'result';
  if (has(/\b(balls|overs|deliveries)\b.*\b(left|remain|remaining)\b/)) return 'remaining';
  if (has(/\b(highest[- ]scoring|most[- ]expensive|biggest|best) over\b|\bover\b.*\bmost runs\b/))
    return 'highest_over';
  if (has(/\b(economy|economical)\b/)) {
    if (players.length) return 'economy';
    return has(/\brates\b/) ? 'economy' : 'best_economy';
  }
  if (has(/\bstrike[- ]rates?\b/)) return 'strike_rate';
  if (players.length)
    return has(/\b(wickets?|bowl\w*|conceded|given|gave|give|cost|figures|overs)\b/)
      ? 'player_bowling'
      : 'player_batting';
  if (has(/\bmost wickets\b|\b(best|top|leading) (bowler|bowlers|wicket)\b/)) return 'top_bowler';
  if (has(/\b(top|leading|highest|most|best)\b.*\b(scorer|scorers|runs|score|batter|batsman)\b/))
    return 'top_scorer';
  if (has(/\b(who|which).*\b(bowling|bowler)\b/)) return 'current_bowler';
  if (has(/\b(who|which).*\b(batting|striker|strike|crease|batters?|batsmen)\b/))
    return 'current_batters';
  if (has(/\bdots?\b/)) return 'dots';
  if (has(/\b(extras?|wides?|no-?balls?|no balls?|byes?|leg byes?)\b/)) return 'extras';
  if (has(/\b(boundar\w+|fours?|six(?:es)?)\b/)) return 'boundaries';
  if (has(/\b(run|scoring) rate\b|\bper over\b/)) return 'run_rate';
  if (has(/\b(wickets?|dismiss\w*)\b/)) return 'wickets';
  if (has(/\b(summary|summari[sz]e|happened|happening|story|key moments|going)\b/))
    return 'innings_summary';
  if (has(/\b(score|scores|scorecard|runs|total|status)\b/)) return 'score';
  return 'unsupported';
}

/** Deterministic parse. Returns intent "unsupported" unless every word is understood. */
export function parseQuestion(question, context = null) {
  const parts = extract(question);
  const base = {
    intent: 'unsupported',
    player: parts.players.length === 1 ? parts.players[0] : null,
    innings: parts.innings,
    over: parts.over,
    count: parts.count,
    batting: null,
  };
  const settle = (plan) => ({ ...plan, batting: battingSide(plan.intent, parts) });
  // "What about Kohli?" / "And in the previous innings?" reuse the previous validated plan.
  const followUp = /^(?:and |ok |so )?(?:what|how) about\b|^and\b/.test(normalize(question));
  const leftover = parts.text
    .replace(/\b(and|ok|so|what|how|about|in|for|the|then|now|is)\b/g, '')
    .trim();
  if (
    followUp &&
    !leftover &&
    context &&
    INTENTS[context.intent] &&
    context.intent !== 'unsupported'
  ) {
    if (parts.players.length === 1)
      return settle({
        ...base,
        intent: PLAYER_INTENTS.has(context.intent) ? context.intent : 'player_batting',
        innings: parts.innings ?? context.innings ?? null,
      });
    if (parts.innings !== null || parts.teams.length === 1)
      return settle({
        ...base,
        intent: context.intent,
        player: context.player ?? null,
        over: context.over ?? null,
        count: context.count ?? null,
      });
  }
  const words = parts.text.split(' ').filter(Boolean);
  if (parts.teams.length > 1 && !/\b(won|win|result)\b/.test(parts.text)) return base;
  if (words.some((word) => !VOCABULARY.has(word)) || parts.players.length > 1) return base;
  const subject = parts.text || parts.count !== null || parts.over !== null;
  let intent = subject ? classify(parts) : parts.players.length ? 'player_batting' : 'unsupported';
  // "Summarise the previous innings": the scope itself is the subject.
  if (intent === 'unsupported' && !leftover && parts.innings !== null) intent = 'innings_summary';
  // Only the result handler looks beyond the current match.
  if (parts.otherMatch && intent !== 'result') return base;
  const plan = settle({ ...base, intent });
  if (['strike_rate', 'economy'].includes(intent) && !parts.players.length) plan.player = 'all';
  return validPlan(plan) ? plan : { ...plan, intent: 'unsupported' };
}

const whole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
export function validPlan(plan) {
  if (!plan || !Object.hasOwn(INTENTS, plan.intent)) return false;
  if (plan.player != null && plan.player !== 'all' && !ROSTER.includes(plan.player)) return false;
  if (plan.player === 'all' && !['strike_rate', 'economy'].includes(plan.intent)) return false;
  if (plan.player && !PLAYER_INTENTS.has(plan.intent)) return false;
  if (plan.over != null && !whole(plan.over, 1, 20)) return false;
  if (plan.count != null && !whole(plan.count, 1, plan.intent === 'recent_overs' ? 10 : 30))
    return false;
  if (
    plan.innings != null &&
    !['previous', 'first', 'second'].includes(plan.innings) &&
    !whole(plan.innings, 1, 2147483647)
  )
    return false;
  return !NEEDS[plan.intent] || plan[NEEDS[plan.intent]] != null;
}

/**
 * A model may interpret wording the parser does not know, but it cannot widen the scope:
 * every number and every player in the question must be accounted for by its plan, and no
 * name or figure may appear in the plan that the fan did not write.
 */
export function guardPlan(question, plan) {
  if (!validPlan(plan) || plan.intent === 'unsupported' || OUT_OF_SCOPE.test(question))
    return false;
  const parts = extract(question);
  if (parts.players.length > 1 || parts.teams.length > 1 || misleading(parts)) return false;
  if (parts.otherMatch && plan.intent !== 'result') return false;
  if (parts.players.length === 1 && plan.player !== parts.players[0]) return false;
  if (!parts.players.length && plan.player && plan.player !== 'all') return false;
  const asked = (toDigits(normalize(question)).match(/\d+/g) || []).map(Number);
  const allowed = [plan.over, plan.count, typeof plan.innings === 'number' ? plan.innings : null];
  if (plan.innings === 'first') allowed.push(1);
  if (plan.innings === 'second') allowed.push(2);
  if (asked.some((n) => !allowed.includes(n))) return false;
  if ([plan.over, plan.count].some((n) => n != null && !asked.includes(n))) return false;
  // An unknown proper noun ("Dhoni", "England") means the question is about something else.
  const names = question.slice(1).match(/(?<=[\s"'(])\p{Lu}\p{L}+/gu) || [];
  return names.every((name) => {
    const word = normalize(name);
    return VOCABULARY.has(word) || ROSTER.some((p) => p.toLowerCase().split(' ').includes(word));
  });
}

/** Attach the side the fan named to a guarded model plan. The model is never asked for it. */
export const scopePlan = (question, plan) => ({
  ...plan,
  batting: battingSide(plan.intent, extract(question)),
});
