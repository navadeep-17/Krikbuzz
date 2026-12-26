import { randomUUID } from 'node:crypto';
import express from 'express';
import { answerQuestion } from '../ask.js';
import { INTENTS } from '../intents.js';
import { concurrencyGate } from '../limits.js';
import { fail, textInput } from '../middleware.js';
import { publicName } from '../names.js';

const CHAT_WINDOW_MS = 10000,
  CHAT_LIMIT = 5;
const BLOCKED = {
  abuse: 'That reads as abuse aimed at someone. Rephrase it and try again.',
  hate: 'Hateful language is not allowed here.',
  harassment: 'Leave the person out of it and talk about the cricket.',
  threat: 'Threats are not allowed, even as a joke.',
  sexual: 'Sexual remarks about people are not allowed here.',
  'self-harm': 'Telling someone to hurt themselves is never OK.',
  spam: 'Links and promotions are not allowed in the match chat.',
};

export function socialRoutes({ db, hub, ai, guards }) {
  const router = express.Router();
  const { rate, auth, match } = guards;

  router.get('/:id/chat', match, async (req, res) => {
    const { rows } = await db.query(
      'SELECT c.id,c.text,c.created_at AS "createdAt",u.name,u.name_approved,u.id AS "userId" FROM chat c JOIN users u ON u.id=c.user_id WHERE c.match_id=$1 ORDER BY c.created_at DESC,c.id LIMIT 50',
      [req.params.id],
    );
    res.json({
      messages: rows.reverse().map(({ name_approved, ...row }) => ({
        ...row,
        createdAt: Number(row.createdAt),
        name: publicName({ name: row.name, name_approved }),
      })),
    });
  });

  const review = async (text) => {
    if (ai.review) return ai.review(text);
    return { allowed: await ai.moderate(text), category: 'abuse' };
  };
  router.post(
    '/:id/chat',
    auth,
    match,
    rate('moderation', 20, CHAT_WINDOW_MS),
    rate('moderation-hour', 300, 3600000), // one account must not drain the shared AI budget
    concurrencyGate(64),
    async (req, res) => {
      const text = req.body?.text;
      if (!textInput(text, 1, 280))
        throw fail(400, 'Messages must be between 1 and 280 characters.');
      let verdict;
      try {
        verdict = await review(text.trim());
      } catch {
        // No decision means no post: an outage never opens the door to unmoderated chat.
        throw fail(503, 'Moderation is temporarily unavailable. Your message was not posted.');
      }
      if (verdict.allowed !== true)
        throw fail(
          422,
          `This message was blocked by moderation. ${BLOCKED[verdict.category] || BLOCKED.abuse}`,
        );
      const message = await db.transaction(async (tx) => {
        // Locking the user makes the sliding window exact across replicas and matches.
        await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [req.user.id]);
        const now = Date.now();
        const {
          rows: [sent],
        } = await tx.query(
          'SELECT COUNT(*)::int AS n,MIN(created_at) AS oldest FROM chat WHERE user_id=$1 AND created_at>$2',
          [req.user.id, now - CHAT_WINDOW_MS],
        );
        if (sent.n >= CHAT_LIMIT) {
          const seconds = Math.max(
            1,
            Math.ceil((Number(sent.oldest) + CHAT_WINDOW_MS - now) / 1000),
          );
          res.set('Retry-After', String(seconds));
          throw fail(429, `Five messages per 10 seconds. You can post again in ${seconds}s.`);
        }
        const entry = {
          id: randomUUID(),
          text: text.trim(),
          createdAt: now,
          name: publicName(req.user),
          userId: req.user.id,
        };
        await tx.query(
          'INSERT INTO chat(id,match_id,user_id,text,created_at) VALUES($1,$2,$3,$4,$5)',
          [entry.id, req.params.id, req.user.id, entry.text, now],
        );
        return entry;
      });
      await hub.publish(req.params.id, { type: 'chat', message });
      res.status(201).json({ message });
    },
  );

  router.post(
    '/:id/ask',
    auth,
    match,
    rate('ask', 20, 60000),
    rate('ask-hour', 200, 3600000),
    async (req, res) => {
      const { question, context } = req.body || {};
      if (!textInput(question, 3, 300))
        throw fail(400, 'Ask a question between 3 and 300 characters.');
      // The previous plan may be echoed back for follow-ups. It is revalidated like any input.
      const previous =
        context && typeof context === 'object' && Object.hasOwn(INTENTS, context.intent ?? '')
          ? context
          : null;
      res.json(await answerQuestion(db, req.params.id, question, ai, previous));
    },
  );
  return router;
}
