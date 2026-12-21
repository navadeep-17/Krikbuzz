import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryLatency } from './load-metrics.js';
test('replay flags cannot exempt delayed deliveries to a connected fan', () => {
  assert.equal(
    deliveryLatency({ createdAt: new Date(2000).toISOString(), replay: true }, 4000, 1000),
    2000,
  );
  assert.equal(
    deliveryLatency({ createdAt: new Date(2000).toISOString(), replay: false }, 4000, 3000),
    null,
  );
  assert.throws(() => deliveryLatency({ createdAt: 'invalid' }, 4000, 1000));
  assert.throws(
    () => deliveryLatency({ createdAt: new Date(5000).toISOString() }, 4000, 1000),
    /skew/,
  );
});
