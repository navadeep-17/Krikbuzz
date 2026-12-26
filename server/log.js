// One JSON object per line in production so the host's log search can filter on fields.
// Repeats of the same message are collapsed: a dependency outage must not flood the logs.
const recent = new Map();
function write(level, message, fields = {}) {
  const key = `${level}:${message}`,
    now = Date.now(),
    last = recent.get(key);
  if (last && now - last.at < 10000 && level !== 'info') {
    last.suppressed++;
    return;
  }
  if (recent.size > 200) recent.clear();
  recent.set(key, { at: now, suppressed: 0 });
  const entry = { level, message, ...fields };
  if (last?.suppressed) entry.repeated = last.suppressed;
  const out = level === 'error' ? console.error : console.log;
  if (process.env.NODE_ENV === 'production')
    out(JSON.stringify({ time: new Date(now).toISOString(), ...entry }));
  else {
    const { level: _l, message: _m, ...rest } = entry;
    out(`[${level}] ${message}${Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : ''}`);
  }
}
export const log = {
  info: (message, fields) => write('info', message, fields),
  warn: (message, fields) => write('warn', message, fields),
  error: (message, fields) => write('error', message, fields),
};
