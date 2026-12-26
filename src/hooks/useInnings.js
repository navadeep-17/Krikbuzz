import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { apiRoot, readStorage, writeStorage } from '../config.js';

const KEY = 'krikbuzz-innings';

/**
 * Every delivery of one innings. The past comes from the API once; the live innings is then
 * extended with balls that already arrived over the socket, so nothing is polled.
 */
export function useInnings(innings, live, enabled) {
  const [data, setData] = useState(() => readStorage(KEY));
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const isLive = innings === live.match.state.innings;
  // A snapshot taken mid-innings is only a starting point. Once the innings is in the past, only
  // the finished version will do.
  const base = data?.innings === innings && (isLive || data.complete) ? data : null;

  const merged = useMemo(() => {
    if (!isLive) return base;
    const fresh = live.balls.filter((b) => b.innings === innings);
    const known = base?.deliveries || [];
    const lastKnown = known.at(-1)?.seq ?? 0;
    const deliveries = [...known, ...fresh.filter((b) => b.seq > lastKnown)];
    // The socket only keeps recent balls; a hole or a late start means the log is incomplete.
    const whole =
      deliveries.length > 0 &&
      deliveries[0].over === 1 &&
      /^0\.1/.test(deliveries[0].label) &&
      deliveries.every((b, i) => !i || b.seq === deliveries[i - 1].seq + 1);
    return whole ? { innings, state: live.match.state, deliveries, live: true } : null;
  }, [base, isLive, innings, live.balls, live.match]);

  const missing = enabled && !merged;
  useEffect(() => {
    if (!missing) return;
    const controller = new AbortController();
    setError('');
    api(`${apiRoot}/innings/${innings}`, { signal: controller.signal })
      .then(setData)
      .catch((failure) => !controller.signal.aborted && setError(failure.message));
    return () => controller.abort();
  }, [missing, innings, attempt]);

  // Keep the live innings for the offline scorecard, refreshed once per over.
  const completedOvers = Math.floor((merged?.state.legalBalls || 0) / 6);
  useEffect(() => {
    if (!merged || !isLive) return;
    const { live: _live, ...snapshot } = merged;
    setData(snapshot);
    writeStorage(KEY, snapshot);
  }, [isLive, innings, completedOvers, Boolean(merged)]);

  return { data: merged, error, retry: () => setAttempt((n) => n + 1) };
}
