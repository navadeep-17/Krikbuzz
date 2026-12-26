import { digest } from './auth.js';
import { localCounter } from './limits.js';
import { log } from './log.js';

export const fail = (status, message) =>
  Object.assign(new Error(message), { status, expose: true });
export const textInput = (value, min, max) =>
  typeof value === 'string' &&
  !value.includes('\0') &&
  value.trim().length >= min &&
  value.trim().length <= max;

const production = () => process.env.NODE_ENV === 'production';

export function securityHeaders(req, res, next) {
  const host = /^[\w.:[\]-]+$/.test(req.headers.host || '') ? req.headers.host : '';
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), geolocation=(), payment=(), microphone=(self)',
    // Older Safari does not treat 'self' as covering ws:, so this host is named explicitly.
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      `connect-src 'self'${host ? ` ws://${host} wss://${host}` : ''}`,
      "img-src 'self' data:",
      "font-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  });
  if (production()) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

export function createGuards(db, hub) {
  const countLocal = localCounter();

  // Limits are shared through Redis. If Redis is away each process enforces them alone: the
  // ceiling is looser for a while, but a cache outage must not take the whole API down.
  async function hit(key, ms) {
    if (hub.redis?.isReady) {
      try {
        return await hub.redis.eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n",
          { keys: [key], arguments: [String(ms)] },
        );
      } catch (error) {
        log.warn('Shared rate limiter unavailable, using local limits', { error: error.message });
      }
    }
    return countLocal(key, ms);
  }
  const rate =
    (prefix, limit, ms, identify = (req) => req.user?.id || req.ip) =>
    async (req, res, next) => {
      try {
        const window = Math.floor(Date.now() / ms);
        if ((await hit(`rate:${prefix}:${identify(req)}:${window}`, ms)) > limit) {
          res.set('Retry-After', String(Math.ceil(((window + 1) * ms - Date.now()) / 1000)));
          return next(fail(429, 'Too many requests. Please try again shortly.'));
        }
        next();
      } catch {
        next(fail(503, 'Service busy. Please retry shortly.'));
      }
    };

  async function auth(req, _res, next) {
    const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1];
    if (!token) throw fail(401, 'Sign in to join the action.');
    const {
      rows: [user],
    } = await db.query(
      'SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=$1 AND s.expires>$2',
      [digest(token), Date.now()],
    );
    if (!user) throw fail(401, 'Your session expired. Please sign in again.');
    req.user = user;
    req.sessionToken = digest(token);
    next();
  }
  const admin = (req, _res, next) =>
    next(req.user.role === 'admin' ? undefined : fail(403, 'Administrator access required.'));

  async function match(req, _res, next) {
    const {
      rows: [found],
    } = await db.query(
      'SELECT m.*,b.over_no AS last_over FROM matches m LEFT JOIN balls b ON b.match_id=m.id AND b.seq=m.seq WHERE m.id=$1',
      [req.params.id],
    );
    if (!found) throw fail(404, 'Match not found');
    req.match = found;
    next();
  }
  return { rate, auth, admin, match };
}

export function errorHandler(err, _req, res, _next) {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  // 22021: PostgreSQL refuses text containing a NUL character.
  const malformed = err.type === 'entity.parse.failed' || err.code === '22021';
  const status = err.status || (malformed ? 400 : 500);
  if (status >= 500 && !err.expose) log.error('Request failed', { error: err.message });
  const message = malformed
    ? 'The request could not be read.'
    : status >= 500 && !err.expose
      ? 'Service temporarily unavailable. Please try again.'
      : err.message;
  res.status(status).json({ error: message });
}
