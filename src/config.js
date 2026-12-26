export const matchId = 'demo';
export const apiRoot = `/api/matches/${matchId}`;

export const readStorage = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
export const writeStorage = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing or a full quota: the app works, it just will not remember.
  }
};

export const overLabel = (balls) => `${Math.floor(balls / 6)}.${balls % 6}`;
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
export const surname = (name = '') => name.split(' ').at(-1);
export const bucketLabel = (bucket) => bucket.replace('-', '–');
export const clock = (at) =>
  new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const inningsName = (innings) =>
  `Match ${Math.ceil(innings / 2)}, ${innings % 2 ? 'first' : 'second'} innings`;

export function outcomeOf(ball) {
  if (ball.wicket) return { kind: 'wicket', word: 'Wicket', chip: 'W' };
  if (ball.extra) {
    const [word, suffix] = {
      wide: ['Wide', 'wd'],
      'no-ball': ['No-ball', 'nb'],
      bye: [ball.runs === 1 ? 'Bye' : 'Byes', 'b'],
      'leg-bye': [ball.runs === 1 ? 'Leg bye' : 'Leg byes', 'lb'],
    }[ball.extra];
    const penaltyOnly = ball.runs === 1 && (ball.extra === 'wide' || ball.extra === 'no-ball');
    return { kind: 'extra', word, chip: penaltyOnly ? suffix : `${ball.runs}${suffix}` };
  }
  if (ball.runs === 6) return { kind: 'six', word: 'Six', chip: '6' };
  if (ball.runs === 4) return { kind: 'four', word: 'Four', chip: '4' };
  if (!ball.runs) return { kind: 'dot', word: 'No run', chip: '0' };
  return { kind: 'run', word: plural(ball.runs, 'run'), chip: String(ball.runs) };
}
