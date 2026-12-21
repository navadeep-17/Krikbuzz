import { randomBytes, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCallback);
export const digest = (token) => createHash('sha256').update(token).digest('hex');
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
export async function verifyPassword(password, stored) {
  const [salt, hex] = stored.split(':');
  const key = await scrypt(password, salt, 64);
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
    Date.now() + 7 * 86400000,
  ]);
  return { token, user: publicUser(user) };
}
