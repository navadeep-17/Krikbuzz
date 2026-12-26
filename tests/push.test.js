import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import webpush from 'web-push';
import ece from 'http_ece';
import { testDB, until } from './helpers.js';
import { createApp } from '../server/app.js';
import { validSubscription } from '../server/push.js';

function browser(name) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    subscription: {
      endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
      keys: { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') },
    },
  };
}
test('only real push service endpoints are accepted', () => {
  const { subscription } = browser('ok');
  assert.ok(validSubscription(subscription));
  for (const endpoint of [
    'http://fcm.googleapis.com/x',
    'https://localhost/x',
    'https://169.254.169.254/latest/meta-data',
    'https://fcm.googleapis.com.evil.test/x',
    'https://fcm.googleapis.com:8443/x',
  ])
    assert.equal(validSubscription({ ...subscription, endpoint }), false, endpoint);
  assert.equal(validSubscription({ endpoint: subscription.endpoint, keys: {} }), false);
});
test('a wicket reaches a subscribed browser once, encrypted, and dead endpoints are removed', async (t) => {
  const db = await testDB({ embedded: true });
  const received = [];
  // Real VAPID signing and payload encryption; only the network hop is replaced.
  const pushSend = async (subscription, payload, options) => {
    const request = webpush.generateRequestDetails(subscription, payload, options);
    if (subscription.endpoint.endsWith('/gone'))
      throw Object.assign(Error('gone'), { statusCode: 410 });
    received.push({ endpoint: subscription.endpoint, ...request });
  };
  const ai = { enabled: false, commentary: async () => ({ text: '', source: 'template' }) };
  const runtime = await createApp({
    db,
    ai,
    simulate: false,
    seedCount: 0,
    redisURL: '',
    pushSend,
  });
  runtime.server.listen(0, '127.0.0.1');
  await once(runtime.server, 'listening');
  t.after(async () => {
    await runtime.close();
    await db.close();
  });
  const call = async (path, method, body) => {
    const r = await fetch(`http://127.0.0.1:${runtime.server.address().port}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const phone = browser('phone'),
    gone = browser('gone');
  assert.ok((await call('/push/key', 'GET')).publicKey.length > 80);
  assert.equal(
    (await call('/matches/demo/push', 'POST', { subscription: { endpoint: 'x' } })).status,
    400,
  );
  for (const { subscription } of [phone, gone])
    assert.equal((await call('/matches/demo/push', 'POST', { subscription })).status, 201);
  await runtime.engine.simulate('demo', true, { runs: 1 });
  const wicket = await runtime.engine.simulate('demo', true, {
    wicket: true,
    dismissal: { kind: 'bowled' },
  });
  await until(() => received.length === 1);
  await runtime.push.kick();
  await runtime.push.kick();
  assert.equal(received.length, 1, 'never sent twice');
  assert.match(received[0].headers.Authorization, /^vapid t=.+, k=.+/);
  const message = JSON.parse(
    ece.decrypt(received[0].body, {
      version: 'aes128gcm',
      privateKey: phone.ecdh,
      authSecret: phone.auth.toString('base64url'),
    }),
  );
  assert.equal(message.tag, `wicket-demo-${wicket.seq}`);
  assert.match(message.title, new RegExp(wicket.batter));
  const left = await db.query('SELECT endpoint FROM push_subscriptions');
  assert.deepEqual(
    left.rows.map((r) => r.endpoint),
    [phone.subscription.endpoint],
  );
  assert.equal(
    (await call('/matches/demo/push', 'DELETE', { endpoint: phone.subscription.endpoint })).removed,
    true,
  );
  await runtime.engine.simulate('demo', true, { wicket: true });
  await runtime.push.kick();
  assert.equal(received.length, 1, 'unsubscribed browsers hear nothing');
});
