import test from 'node:test';
import assert from 'node:assert/strict';
import { freshState, delivery, points, bucket, randomOutcome } from '../server/cricket.js';
test('extras add runs but do not advance overs or batter balls', () => {
  let b = delivery(freshState(), { runs: 1, extra: 'wide' }, 1);
  assert.equal(b.state.runs, 1);
  assert.equal(b.state.overs, '0.0');
  assert.equal(b.state.legalBalls, 0);
  assert.equal(b.state.batters[b.batter].balls, 0);
  for (let i = 0; i < 6; i++) b = delivery(b.state, { runs: 1 }, i + 2);
  assert.equal(b.state.overs, '1.0');
  assert.equal(b.state.runRate, 7);
  assert.equal(b.completedOverRuns, 7);
  assert.ok(b.overComplete);
});
test('strike changes on odd runs and over end; wicket replaces striker', () => {
  let b = delivery(freshState(), { runs: 1 }, 1);
  assert.equal(b.state.striker, 1);
  b = delivery(b.state, { runs: 0, wicket: true }, 2);
  assert.equal(b.state.wickets, 1);
  assert.equal(b.state.striker, 2);
  assert.ok(b.state.batters['Shubman Gill'].out);
});
test('all buckets and adjacent scoring', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 30].map(bucket), ['0-5', '0-5', '6-10', '6-10', '11+', '11+']);
  assert.equal(points('0-5', '0-5'), 10);
  assert.equal(points('0-5', '6-10'), 3);
  assert.equal(points('0-5', '11+'), 0);
});
test('partial final over completes innings after tenth wicket', () => {
  const s = freshState();
  s.wickets = 9;
  s.legalBalls = 4;
  s.overRuns = 8;
  const b = delivery(s, { wicket: true }, 1);
  assert.ok(b.inningsComplete);
  assert.equal(b.completedOverRuns, 8);
  assert.equal(b.state.overs, '0.5');
});
test('batter totals plus extras reconcile with the score and commentary uses only observed facts', async () => {
  const { localCommentary } = await import('../server/commentary.js');
  let state = freshState();
  for (const [i, outcome] of [
    { runs: 1, extra: 'wide' },
    { runs: 1, extra: 'no-ball' },
    { runs: 4 },
    { runs: 6 },
    { runs: 1 },
  ].entries())
    state = delivery(state, outcome, i + 1).state;
  assert.equal(state.extras.wide, 1);
  assert.equal(state.extras.noBall, 1);
  assert.equal(
    Object.values(state.batters).reduce((sum, b) => sum + b.runs, 0) +
      state.extras.wide +
      state.extras.noBall,
    state.runs,
  );
  const boundary = delivery(freshState(), { runs: 4 }, 1);
  assert.equal(localCommentary(boundary), `${boundary.batter} scores four off ${boundary.bowler}.`);
});
test('legacy score snapshots preserve previously recorded extras during upgrade', () => {
  const legacy = freshState();
  delete legacy.extras;
  legacy.runs = 3;
  const ball = delivery(legacy, { runs: 1, extra: 'wide' }, 1);
  assert.equal(ball.state.extras.unclassified, 3);
  assert.equal(ball.state.extras.wide, 1);
  assert.equal(ball.state.runs, 4);
});

test('simulated innings reconcile, respect bowling quotas and always finish with a valid result', () => {
  let state = freshState(),
    seq = 0,
    matches = 0;
  const kinds = new Set();
  while (matches < 60) {
    const before = state;
    const ball = delivery(state, randomOutcome(Math.random, state), ++seq);
    state = ball.state;
    if (ball.dismissal) kinds.add(ball.dismissal.kind);
    const total = (list, key) => Object.values(list).reduce((n, p) => n + p[key], 0);
    const extras = Object.values(state.extras).reduce((n, v) => n + v, 0);
    assert.equal(total(state.batters, 'runs') + extras, state.runs);
    assert.equal(
      total(state.bowlers, 'runs') + state.extras.bye + state.extras.legBye,
      state.runs,
      'byes are not charged to bowlers',
    );
    assert.equal(total(state.bowlers, 'legalBalls'), state.legalBalls);
    assert.ok(Object.values(state.bowlers).every((b) => b.legalBalls <= 24));
    if (before.freeHit) assert.ok(!ball.wicket || ball.dismissal.kind === 'run out');
    if (!ball.inningsComplete) continue;
    if (state.leg === 2) {
      matches++;
      const first = state.target - 1;
      const expected =
        state.runs > first ? state.batting : state.runs === first ? null : 1 - state.batting;
      assert.equal(state.result.winner, expected);
      assert.ok(state.legalBalls === 120 || state.wickets === 10 || state.runs >= state.target);
    } else assert.equal(state.result, null);
    state = freshState(state.innings + 1, state);
  }
  assert.deepEqual([...kinds].sort(), ['bowled', 'caught', 'lbw', 'run out', 'stumped']);
});
test('chase, defence and tie are decided from the stored first-innings total', () => {
  const first = { ...freshState(1), runs: 9, wickets: 4, legalBalls: 120 };
  const chase = freshState(2, first);
  assert.equal(chase.target, 10);
  assert.equal(chase.batting, 1 - first.batting);
  // A wide can win it: the innings ends without completing an over.
  const winning = delivery(
    { ...chase, runs: 9, wickets: 3, legalBalls: 50 },
    { runs: 1, extra: 'wide' },
    1,
  );
  assert.ok(winning.inningsComplete && !winning.overComplete);
  assert.equal(winning.state.result.text, 'Australia won by 7 wickets with 70 balls left');
  assert.deepEqual(winning.state.predictionWindow, { innings: 3, over: 1 });
  const tied = delivery({ ...chase, runs: 8, legalBalls: 119 }, { runs: 1 }, 1);
  assert.equal(tied.state.result.type, 'tied');
  const defended = delivery({ ...chase, runs: 7, legalBalls: 119 }, { runs: 0 }, 1);
  assert.equal(defended.state.result.text, 'India won by 2 runs');
  assert.equal(freshState(3).batting, 1, 'the side batting first alternates between matches');
});
test('no-balls, byes and strike rotation follow the laws', () => {
  let b = delivery(freshState(), { runs: 5, bat: 4, extra: 'no-ball' }, 1);
  assert.equal(b.legal, false);
  assert.deepEqual(
    [b.state.batters[b.batter].runs, b.state.batters[b.batter].balls, b.state.extras.noBall],
    [4, 1, 1],
  );
  assert.equal(b.state.striker, 0);
  assert.equal(b.state.freeHit, true);
  b = delivery(b.state, { runs: 1, extra: 'wide' }, 2);
  assert.equal(b.state.freeHit, true, 'a wide does not use up the free hit');
  assert.equal(b.state.striker, 0, 'the penalty run is not run');
  b = delivery(b.state, { runs: 1, extra: 'leg-bye' }, 3);
  assert.equal(b.legal, true);
  assert.equal(b.freeHit, true);
  assert.equal(b.state.striker, 1);
  assert.equal(b.state.bowlers[b.bowler].runs, 6, 'leg byes are not conceded by the bowler');
  const runOut = delivery(
    freshState(),
    { wicket: true, dismissal: { kind: 'run out', fielder: 'Tim David' } },
    1,
  );
  assert.equal(runOut.state.bowlers[runOut.bowler].wickets, 0);
  assert.equal(runOut.how, 'run out (Tim David)');
  let maiden = freshState();
  for (let i = 1; i <= 6; i++) maiden = delivery(maiden, { runs: 0 }, i).state;
  assert.equal(Object.values(maiden.bowlers)[0].maidens, 1);
});
