import test from 'node:test';
import assert from 'node:assert/strict';
import { predictionWindow } from '../shared/predictions.js';
import { freshState, delivery } from '../server/cricket.js';
test('prediction window is shared and locks on any first delivery, including extras', () => {
  let s = freshState();
  assert.deepEqual(predictionWindow(s), { innings: 1, over: 1 });
  s = delivery(s, { runs: 1, extra: 'wide' }, 1).state;
  assert.deepEqual(s.predictionWindow, { innings: 1, over: 2 });
  for (let seq = 2; seq <= 7; seq++) s = delivery(s, { runs: 1 }, seq).state;
  assert.equal(s.legalBalls, 6);
  assert.deepEqual(s.predictionWindow, { innings: 1, over: 2 });
  s = delivery(s, { runs: 1, extra: 'no-ball' }, 8).state;
  assert.deepEqual(s.predictionWindow, { innings: 1, over: 3 });
});
test('next innings opens during the last over; all-out opens it immediately', () => {
  const s = freshState(9);
  s.legalBalls = 114;
  s.deliveryOver = 19;
  assert.deepEqual(predictionWindow(s), { innings: 9, over: 20 });
  const finalOver = delivery(s, { runs: 1, extra: 'wide' }, 100).state;
  assert.deepEqual(finalOver.predictionWindow, { innings: 10, over: 1 });
  const allOut = { ...freshState(9), wickets: 10, legalBalls: 17 };
  assert.deepEqual(predictionWindow(allOut), { innings: 10, over: 1 });
});
