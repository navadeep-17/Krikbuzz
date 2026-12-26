import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { apiRoot } from '../config.js';

const CAP = 420;
export const FILTERS = {
  all: () => true,
  wickets: (b) => b.wicket,
  boundaries: (b) =>
    [4, 6].includes(b.bat ?? (b.extra ? 0 : b.runs)) && (!b.extra || b.extra === 'no-ball'),
  extras: (b) => !!b.extra,
};
const union = (a, b) =>
  [...new Map([...a, ...b].map((ball) => [ball.seq, ball])).values()].sort((x, y) => x.seq - y.seq);

/** Live deliveries plus however far back the reader has gone, in order and without repeats. */
export function useFeed(filter, balls, holding) {
  const [kept, setKept] = useState([]);
  const [state, setState] = useState({ busy: false, more: true, error: '' });
  const expanded = filter !== 'all' || kept.length > 0 || holding;

  const load = useCallback(
    async (before, signal) => {
      setState((s) => ({ ...s, busy: true, error: '' }));
      try {
        const query = `limit=30&filter=${filter}${before ? `&before=${before}` : ''}`;
        const page = await api(`${apiRoot}/commentary?${query}`, { signal });
        setKept((previous) => union(page.deliveries, previous));
        setState({ busy: false, more: page.more, error: '' });
      } catch (error) {
        if (!signal?.aborted) setState({ busy: false, more: true, error: error.message });
      }
    },
    [filter],
  );
  useEffect(() => {
    const controller = new AbortController();
    setKept([]);
    setState({ busy: false, more: true, error: '' });
    if (filter !== 'all') void load(null, controller.signal);
    return () => controller.abort();
  }, [filter, load]);
  // The live window holds 60 balls. If more than that arrived at once, wickets may have come and
  // gone unseen, so a filtered list starts again from the server.
  const lastSeen = useRef(0);
  useEffect(() => {
    if (!balls.length) return;
    const missed = lastSeen.current && balls[0].seq > lastSeen.current + 1;
    lastSeen.current = balls.at(-1).seq;
    if (!missed || filter === 'all') return;
    setKept([]);
    void load(null);
  }, [balls, filter, load]);
  // Once the reader has gone back, balls leaving the live window must stay on the page.
  useEffect(() => {
    if (expanded) setKept((previous) => union(previous, balls.filter(FILTERS[filter])).slice(-CAP));
  }, [balls, expanded, filter]);

  const entries = useMemo(() => {
    const all = union(kept, balls.filter(FILTERS[filter]));
    if (filter !== 'all') return all;
    // After a long absence the older part may no longer join up. Never show it as if it did.
    let start = all.length - 1;
    while (start > 0 && all[start - 1].seq === all[start].seq - 1) start--;
    return all.slice(Math.max(0, start));
  }, [kept, balls, filter]);
  const older = () => load(entries[0]?.seq);
  return {
    entries,
    older,
    ...state,
    more: state.more && entries.length < CAP && entries[0]?.seq !== 1,
  };
}
