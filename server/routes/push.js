import express from 'express';
import { matchOf } from '../../shared/predictions.js';
import { fail } from '../middleware.js';
import { validSubscription } from '../push.js';

export function pushRoutes({ push, guards }) {
  const router = express.Router();
  const { rate, match } = guards;
  router.get('/push/key', (_req, res) => res.json({ publicKey: push.publicKey }));

  // Alerts need no account: an endpoint is an unguessable capability held by one browser.
  router.post('/matches/:id/push', rate('push', 20, 60000), match, async (req, res) => {
    const { subscription, scope = 'match' } = req.body || {};
    if (!validSubscription(subscription)) throw fail(400, 'Invalid push subscription.');
    if (!['match', 'always'].includes(scope)) throw fail(400, 'scope must be match or always.');
    const { matchNo } = matchOf(req.match.state.innings);
    await push.subscribe(req.params.id, subscription, scope === 'match' ? matchNo : null);
    res.status(201).json({ ok: true, scope, matchNo });
  });
  router.delete('/matches/:id/push', rate('push', 20, 60000), async (req, res) => {
    const endpoint = req.body?.endpoint;
    if (typeof endpoint !== 'string' || endpoint.length > 1024)
      throw fail(400, 'endpoint is required.');
    res.json({ removed: await push.unsubscribe(endpoint) });
  });
  return router;
}
