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
export function localCounter() {
  const entries = new Map();
  return (key, ms, now = Date.now()) => {
    for (const [k, entry] of entries) if (entry.expires <= now) entries.delete(k);
    if (!entries.has(key) && entries.size >= 10000) throw Error('Local limiter capacity exceeded');
    const entry = entries.get(key) || { count: 0, expires: now + ms };
    entry.count++;
    entries.set(key, entry);
    return entry.count;
  };
}
