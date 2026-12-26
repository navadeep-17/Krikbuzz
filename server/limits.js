/** Reject beyond `limit` concurrent requests. For work that is long-lived, such as full replays. */
export function concurrencyGate(limit) {
  let active = 0;
  return (_req, res, next) => {
    if (active >= limit) {
      res.set('Retry-After', '2');
      return res.status(503).json({ error: 'Service busy. Please retry shortly.' });
    }
    active++;
    let released = false;
    const release = () => {
      if (!released) {
        released = true;
        active--;
      }
    };
    res.once('finish', release);
    res.once('close', release);
    next();
  };
}

/** Run at most `limit` tasks at once and queue the rest. For short CPU-heavy work like scrypt. */
export function taskQueue(limit, maxQueued = 500) {
  let active = 0;
  const waiting = [];
  return async function run(task) {
    if (active >= limit) {
      if (waiting.length >= maxQueued)
        throw Object.assign(new Error('Service busy. Please retry shortly.'), {
          status: 503,
          expose: true,
        });
      await new Promise((resolve) => waiting.push(resolve));
    } else active++;
    try {
      return await task();
    } finally {
      // Hand the slot straight to the next waiter so the count stays exact.
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

export function localCounter() {
  const entries = new Map();
  let lastSweep = 0;
  return (key, ms, now = Date.now()) => {
    if (now - lastSweep > 1000 || entries.size >= 10000) {
      lastSweep = now;
      for (const [k, entry] of entries) if (entry.expires <= now) entries.delete(k);
    }
    let entry = entries.get(key);
    if (entry && entry.expires <= now) entry = undefined;
    if (!entry && entries.size >= 10000) throw Error('Local limiter capacity exceeded');
    entry ||= { count: 0, expires: now + ms };
    entry.count++;
    entries.set(key, entry);
    return entry.count;
  };
}
