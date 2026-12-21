import test from 'node:test';
import assert from 'node:assert/strict';
import { freshState, delivery, points, bucket } from '../server/cricket.js';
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
  const { fallbackCommentary } = await import('../server/cricket.js');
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
  assert.equal(
    fallbackCommentary(boundary),
    `${boundary.batter} scores four off ${boundary.bowler}.`,
  );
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
