import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { taskQueue } from './limits.js';

const scrypt = promisify(scryptCallback);
// scrypt is deliberately slow and uses 32 MB per hash. A short queue keeps a signup burst from
// exhausting memory or starving the thread pool, and nobody gets turned away.
const hashing = taskQueue(Number(process.env.AUTH_HASH_CONCURRENCY || 4));
const COST = { N: 32768, r: 8, p: 1 };
const SESSION_MS = 7 * 86400000;

export const digest = (token) => createHash('sha256').update(token).digest('hex');

const derive = (password, salt, { N, r, p }) =>
  hashing(() => scrypt(password, salt, 64, { N, r, p, maxmem: 256 * N * r }));

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, COST);
  return `scrypt:${COST.N}:${COST.r}:${COST.p}:${salt}:${key.toString('hex')}`;
}

// Accounts created before the cost was stored in the hash use "salt:key" at Node's defaults.
function parseHash(stored) {
  const parts = stored.split(':');
  if (parts[0] === 'scrypt') {
    const [, N, r, p, salt, hex] = parts;
    return { cost: { N: Number(N), r: Number(r), p: Number(p) }, salt, hex };
  }
  return { cost: { N: 16384, r: 8, p: 1 }, salt: parts[0], hex: parts[1] };
}
export const needsRehash = (stored) => parseHash(stored).cost.N < COST.N;

export async function verifyPassword(password, stored) {
  const { cost, salt, hex } = parseHash(stored);
  const key = await derive(password, salt, cost);
  return timingSafeEqual(key, Buffer.from(hex, 'hex'));
}

export function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

export async function issueSession(db, user) {
  const token = randomBytes(32).toString('base64url');
  await db.query('INSERT INTO sessions(token,user_id,expires) VALUES($1,$2,$3)', [
    digest(token),
    user.id,
    Date.now() + SESSION_MS,
  ]);
  return { token, user: publicUser(user) };
}
