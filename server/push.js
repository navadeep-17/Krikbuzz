import webpush from 'web-push';
import { matchOf } from '../shared/predictions.js';
import { TEAMS } from './cricket.js';
import { log } from './log.js';

// Browsers only ever hand out endpoints on their vendor's push service. Accepting any other
// host would let a caller make this server send requests to an address of their choosing.
const PUSH_HOSTS =
  /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/;

export function validSubscription(value) {
  try {
    const url = new URL(value?.endpoint);
    const key = Buffer.from(value.keys.p256dh, 'base64url'),
      auth = Buffer.from(value.keys.auth, 'base64url');
    return (
      value.endpoint.length <= 1024 &&
      url.protocol === 'https:' &&
      !url.port &&
      PUSH_HOSTS.test(url.hostname) &&
      key.length === 65 &&
      auth.length === 16
    );
  } catch {
    return false;
  }
}

// Keys come from the environment, or are generated once and shared by every replica through
// the database. Changing them invalidates existing subscriptions.
async function loadKeys(db) {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
  if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY)
    return { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY };
  await db.query("INSERT INTO app_settings(key,value) VALUES('vapid',$1) ON CONFLICT DO NOTHING", [
    JSON.stringify(webpush.generateVAPIDKeys()),
  ]);
  const { rows } = await db.query("SELECT value FROM app_settings WHERE key='vapid'");
  return rows[0].value;
}

/** Durable wicket alerts. `send` is replaceable so tests can use a local push service. */
export async function createPush(
  db,
  { send, pageSize = 200, concurrency = 20, maxAgeMs = 60000 } = {},
) {
  const keys = await loadKeys(db);
  const subject =
    process.env.VAPID_SUBJECT ||
    process.env.PUBLIC_ORIGIN ||
    'https://github.com/navadeep-17/Krikbuzz';
  const counters = { sent: 0, expired: 0, failed: 0 };
  send ??= (subscription, payload, options) =>
    webpush.sendNotification(subscription, payload, options);
  let timer,
    running = null,
    stopped = false;

  async function deliver(event) {
    const payload = JSON.stringify(event.body);
    const { matchNo } = event.body;
    let cursor = '';
    for (;;) {
      const { rows } = await db.query(
        'SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE match_id=$1 AND endpoint>$2 AND (until_match IS NULL OR until_match>=$3) ORDER BY endpoint LIMIT $4',
        [event.match_id, cursor, matchNo, pageSize],
      );
      if (!rows.length) return;
      cursor = rows.at(-1).endpoint;
      for (let i = 0; i < rows.length; i += concurrency)
        await Promise.all(rows.slice(i, i + concurrency).map((row) => sendOne(row, payload)));
    }
  }
  async function sendOne(row, payload) {
    try {
      await send(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        payload,
        {
          TTL: 60,
          urgency: 'high',
          timeout: 5000,
          vapidDetails: { subject, ...keys },
        },
      );
      counters.sent++;
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        counters.expired++;
        await db.query('DELETE FROM push_subscriptions WHERE endpoint=$1', [row.endpoint]);
      } else {
        counters.failed++;
        log.warn('Push delivery failed', { status: error.statusCode || null });
      }
    }
  }
  async function drain() {
    const now = Date.now();
    // Claiming before sending means a crash can lose an alert but can never repeat one.
    const { rows } = await db.query(
      'UPDATE push_events SET claimed_at=$1 WHERE (match_id,seq) IN (SELECT match_id,seq FROM push_events WHERE claimed_at IS NULL ORDER BY seq LIMIT 5 FOR UPDATE SKIP LOCKED) RETURNING *',
      [now],
    );
    for (const event of rows) if (now - Number(event.created_at) <= maxAgeMs) await deliver(event);
    return rows.length;
  }
  function kick() {
    if (stopped || running) return running || Promise.resolve();
    running = drain()
      .catch((error) => log.warn('Push worker failed', { error: error.message }))
      .finally(() => {
        running = null;
      });
    return running;
  }

  return {
    publicKey: keys.publicKey,
    metrics: () => ({ ...counters }),
    kick,
    /** Runs inside the ball's transaction: an alert exists exactly when its wicket does. */
    async enqueue(tx, matchId, ball) {
      const s = ball.state,
        team = TEAMS[s.batting];
      const body = {
        title: `Wicket! ${ball.batter} ${ball.how || 'out'}`,
        body: `${team.name} ${s.runs}/${s.wickets} (${s.overs})${s.required ? `, need ${s.required.runs} from ${s.required.balls}` : ''}. Simulated match.`,
        tag: `wicket-${matchId}-${ball.seq}`,
        seq: ball.seq,
        matchNo: matchOf(ball.innings).matchNo,
        url: '/#/score',
      };
      await tx.query(
        'INSERT INTO push_events(match_id,seq,body,created_at) SELECT $1,$2,$3,$4 WHERE EXISTS (SELECT 1 FROM push_subscriptions WHERE match_id=$1)',
        [matchId, ball.seq, JSON.stringify(body), Date.now()],
      );
    },
    async subscribe(matchId, subscription, untilMatch) {
      await db.query(
        'INSERT INTO push_subscriptions(endpoint,match_id,p256dh,auth,until_match,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(endpoint) DO UPDATE SET match_id=EXCLUDED.match_id,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,until_match=EXCLUDED.until_match',
        [
          subscription.endpoint,
          matchId,
          subscription.keys.p256dh,
          subscription.keys.auth,
          untilMatch,
          Date.now(),
        ],
      );
    },
    async unsubscribe(endpoint) {
      const { rows } = await db.query(
        'DELETE FROM push_subscriptions WHERE endpoint=$1 RETURNING endpoint',
        [endpoint],
      );
      return rows.length > 0;
    },
    start() {
      timer = setInterval(() => void kick(), 5000);
      timer.unref();
    },
    async close() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
