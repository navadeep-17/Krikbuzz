// Pure aggregation over stored deliveries. The server uses it to answer questions and the
// client uses it for the scorecard and charts, so a figure can only ever have one definition.
const batRuns = (ball) => ball.bat ?? (ball.extra ? 0 : ball.runs);
const isExtraDelivery = (ball) => ball.extra === 'wide' || ball.extra === 'no-ball';

export function analyse(deliveries) {
  const overs = [];
  const fallOfWickets = [];
  const partnerships = [];
  const scoring = { dot: 0, one: 0, two: 0, three: 0, four: 0, six: 0, extras: 0 };
  const zones = {};
  let runs = 0,
    wickets = 0,
    legalBalls = 0;
  const newStand = () => ({ runs: 0, balls: 0, batters: {}, from: runs });
  let stand = newStand();

  for (const ball of deliveries) {
    const bat = batRuns(ball);
    runs += ball.runs;
    if (!isExtraDelivery(ball)) legalBalls++;

    let over = overs.at(-1);
    if (!over || over.over !== ball.over) {
      over = { over: ball.over, runs: 0, wickets: 0, bowler: ball.bowler, balls: [] };
      overs.push(over);
    }
    over.runs += ball.runs;
    over.balls.push(ball);

    stand.runs += ball.runs;
    if (ball.extra !== 'wide') stand.balls++;
    stand.batters[ball.batter] = (stand.batters[ball.batter] || 0) + bat;

    if (ball.extra) scoring.extras++;
    else if (!ball.wicket || bat)
      scoring[{ 0: 'dot', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 6: 'six' }[bat] || 'extras']++;
    else scoring.dot++;
    const zone = ball.detail?.zone;
    if (zone && bat) zones[zone] = (zones[zone] || 0) + bat;

    if (ball.wicket) {
      wickets++;
      over.wickets++;
      fallOfWickets.push({
        wicket: wickets,
        runs,
        overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
        over: ball.over,
        batter: ball.batter,
        how: ball.how || 'out',
        seq: ball.seq,
      });
      partnerships.push({ ...stand, wicket: wickets, unbroken: false });
      stand = newStand();
    }
    over.total = runs;
    over.wicketsTotal = wickets;
    over.complete = Boolean(ball.overComplete);
  }
  if (stand.balls || stand.runs)
    partnerships.push({ ...stand, wicket: wickets + 1, unbroken: true });
  return { overs, fallOfWickets, partnerships, scoring, zones, runs, wickets, legalBalls };
}

// Runs and wickets from the most recent legal balls: a factual form guide, not a forecast.
export function recentForm(deliveries, legalCount = 12) {
  let legal = 0,
    runs = 0,
    wickets = 0;
  for (let i = deliveries.length - 1; i >= 0 && legal < legalCount; i--) {
    const ball = deliveries[i];
    runs += ball.runs;
    if (ball.wicket) wickets++;
    if (!isExtraDelivery(ball)) legal++;
  }
  return { runs, wickets, legalBalls: legal, rate: legal ? (runs * 6) / legal : 0 };
}
