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
