import { randomUUID } from 'node:crypto';
import express from 'express';
import { hashPassword, issueSession, needsRehash, publicUser, verifyPassword } from '../auth.js';
import { log } from '../log.js';
import { fail, textInput } from '../middleware.js';
import { approveName, normalizeName } from '../names.js';

export async function authRoutes({ db, ai, guards }) {
  const router = express.Router();
  const { rate, auth } = guards;
  const perAddress = rate('auth', Number(process.env.RATE_AUTH_PER_MINUTE || 120), 60000);
  // Slows password guessing against one account without locking out everyone behind its NAT.
  const perAccount = rate('login', 10, 60000, (req) =>
    typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '-',
  );

  // A provider outage must not close signups. The account is created with its name withheld
  // from public view ("Cricket fan") and the name is reviewed again at the next sign-in.
  async function reviewName(name) {
    try {
      return { name: await approveName(name, ai), approved: true };
    } catch (error) {
      if (error.status !== 503) throw error;
      return { name: normalizeName(name), approved: false };
    }
  }

  router.post('/signup', perAddress, async (req, res) => {
    const { email, password, name } = req.body || {};
    if (
      !textInput(email, 3, 254) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      !textInput(name, 2, 40) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    )
      throw fail(
        400,
        'Enter a valid email, a name (2–40 characters), and a password (8–128 characters).',
      );
    const reviewed = await reviewName(name);
    // The role is fixed here; whatever the client sent is ignored.
    const user = {
      id: randomUUID(),
      email: email.trim().toLowerCase(),
      name: reviewed.name,
      role: 'fan',
    };
    try {
      await db.query(
        'INSERT INTO users(id,email,name,password,role,name_approved) VALUES($1,$2,$3,$4,$5,$6)',
        [
          user.id,
          user.email,
          user.name,
          await hashPassword(password),
          user.role,
          reviewed.approved,
        ],
      );
    } catch (error) {
      if (error.code === '23505') throw fail(409, 'An account with this email already exists.');
      throw error;
    }
    res.status(201).json(await issueSession(db, user));
  });

  const decoy = await hashPassword(randomUUID());
  router.post('/login', perAddress, perAccount, async (req, res) => {
    const { email, password } = req.body || {};
    if (!textInput(email, 3, 254) || typeof password !== 'string' || password.length > 128)
      throw fail(400, 'Email and password are required.');
    const {
      rows: [user],
    } = await db.query('SELECT * FROM users WHERE email=$1', [email.trim().toLowerCase()]);
    // Hash either way, so response time does not reveal whether the account exists.
    const valid = await verifyPassword(password, user?.password || decoy);
    if (!user || !valid) throw fail(401, 'Email or password is incorrect.');
    if (needsRehash(user.password))
      await db.query('UPDATE users SET password=$1 WHERE id=$2 AND password=$3', [
        await hashPassword(password),
        user.id,
        user.password,
      ]);
    if (!user.name_approved && user.role === 'fan')
      void reviewName(user.name)
        .then(
          ({ approved }) =>
            approved && db.query('UPDATE users SET name_approved=TRUE WHERE id=$1', [user.id]),
        )
        .catch((error) => log.info('Display name still withheld', { reason: error.message }));
    res.json(await issueSession(db, user));
  });

  router.get('/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
  router.post('/logout', auth, async (req, res) => {
    // { everywhere: true } also revokes this account's sessions on other devices.
    if (req.body?.everywhere === true)
      await db.query('DELETE FROM sessions WHERE user_id=$1', [req.user.id]);
    else await db.query('DELETE FROM sessions WHERE token=$1', [req.sessionToken]);
    res.json({ ok: true });
  });
  return router;
}
