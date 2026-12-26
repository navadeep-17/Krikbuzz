import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { apiRoot, matchId, readStorage, writeStorage } from '../config.js';

const KEEP = 60;
// Beyond this many missed balls (about 25 minutes) a fresh snapshot is quicker than replaying.
// Nothing is lost: older commentary and innings load from the API when opened.
const MAX_REPLAY = 600;
const STORAGE_KEY = 'krikbuzz-score';

// Feed entries carry the score after the ball, not the whole match state.
const toEntry = ({ state, ...ball }) => ({
  ...ball,
  score: ball.score || { runs: state?.runs, wickets: state?.wickets, overs: state?.overs },
});

function readCache() {
  const saved = readStorage(STORAGE_KEY);
  const usable =
    saved?.id === matchId &&
    Number.isSafeInteger(saved.seq) &&
    saved.seq >= 0 &&
    saved.state?.batters &&
    saved.state?.bowlers &&
    saved.teams?.[saved.state.batting];
  return usable ? saved : null;
}

/**
 * Owns the live connection. The cursor only moves on a contiguous ball: anything older is a
 * duplicate and anything newer means a gap, which is repaired by reconnecting from the cursor.
 */
export function useLive(onMessage) {
  const [cached] = useState(readCache);
  const [match, setMatch] = useState(cached);
  const [balls, setBalls] = useState(() =>
    Array.isArray(cached?.recent)
      ? cached.recent
          .filter((b) => b?.seq <= cached.seq)
          .slice(-KEEP)
          .map(toEntry)
      : [],
  );
  const [connection, setConnection] = useState('connecting');
  const [error, setError] = useState('');
  const [savedAt, setSavedAt] = useState(cached?.savedAt || null);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  // Persist score and history together, at most every three seconds and when leaving.
  const latest = useRef(null);
  latest.current = match && { ...match, recent: balls };
  const persist = useRef(() => {});
  const savedTime = useRef(0);
  useEffect(() => {
    let written = 0;
    persist.current = () => {
      const value = latest.current;
      if (!value || value.seq === written) return;
      written = value.seq;
      savedTime.current = Date.now();
      writeStorage(STORAGE_KEY, { ...value, savedAt: Date.now() });
    };
    const flush = () => persist.current();
    const timer = setInterval(flush, 3000);
    const hidden = () => document.hidden && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, []);

  // Save the first score at once: a fan may lose signal seconds after opening the page.
  useEffect(() => {
    if (Date.now() - savedTime.current >= 3000) persist.current();
  }, [match?.seq]);

  useEffect(() => {
    let stopped = false,
      socket,
      retry,
      flushTimer,
      failures = 0,
      seq = cached?.seq ?? 0,
      initialized = !!cached,
      initializing = false,
      synced = false,
      lastMessage = Date.now(),
      queue = [];
    const controller = new AbortController();

    // A long catch-up can deliver hundreds of balls in one burst. They are all processed in
    // order, but rendered in batches rather than once each.
    function flush() {
      clearTimeout(flushTimer);
      flushTimer = null;
      if (!queue.length) return;
      const batch = queue;
      queue = [];
      const { state, seq: last } = batch.at(-1);
      setMatch((previous) => ({ ...previous, state, seq: last }));
      setBalls((previous) => [...previous, ...batch.slice(-KEEP).map(toEntry)].slice(-KEEP));
      setSavedAt(Date.now());
    }
    function receive(event) {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      lastMessage = Date.now();
      // After the first catch-up, a ball repaired from the log is as live as any other.
      if (synced) message.replay = false;
      if (message.type === 'ball') {
        if (message.seq <= seq) return;
        if (message.seq !== seq + 1) return socket.close();
        seq = message.seq;
        queue.push(message);
        if (!message.replay) flush();
        else flushTimer ??= setTimeout(flush, 80);
      } else if (message.type === 'connected') {
        if (message.latestSeq - seq > MAX_REPLAY) {
          initialized = false;
          const stale = socket;
          socket = null;
          stale.close();
          return void initialize();
        }
        setConnection(message.latestSeq > seq ? 'syncing' : 'live');
      } else if (message.type === 'replay_complete') {
        synced = true;
        flush();
        setConnection('live');
      } else if (message.type === 'commentary') {
        flush();
        setBalls((previous) =>
          previous.map((ball) =>
            ball.seq === message.seq
              ? {
                  ...ball,
                  commentary: message.commentary,
                  commentarySource: message.commentarySource,
                }
              : ball,
          ),
        );
      }
      handler.current?.(message);
    }
    function schedule() {
      if (stopped) return;
      clearTimeout(retry);
      flush();
      setConnection(navigator.onLine ? 'reconnecting' : 'offline');
      if (navigator.onLine)
        // Exponential backoff with full jitter spreads out a crowd that dropped together.
        retry = setTimeout(
          initialize,
          250 + Math.random() * Math.min(750 * 2 ** failures++, 10000),
        );
    }
    function openSocket() {
      if (stopped || !navigator.onLine || (socket && socket.readyState <= WebSocket.OPEN)) return;
      const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const current = new WebSocket(
        `${scheme}//${location.host}/ws?matchId=${matchId}&since=${seq}`,
      );
      socket = current;
      synced = false;
      current.onopen = () => {
        if (stopped || socket !== current) return;
        failures = 0;
        lastMessage = Date.now();
        setError('');
        setConnection('syncing');
      };
      current.onmessage = (event) => {
        if (!stopped && socket === current) receive(event);
      };
      current.onclose = () => {
        if (socket === current) schedule();
      };
      current.onerror = () => current.close();
    }
    async function initialize() {
      if (stopped || initializing) return;
      if (!navigator.onLine) return setConnection('offline');
      // Resume straight from the saved cursor. After repeated refusals check the server, whose
      // log may have been restored from a backup and be shorter than what we remember.
      if (initialized && failures < 2) return openSocket();
      initializing = true;
      try {
        const { recent, ...snapshot } = await api(`${apiRoot}?recent=1`, {
          signal: controller.signal,
        });
        if (stopped) return;
        if (!initialized || snapshot.seq < seq) {
          seq = snapshot.seq;
          setMatch(snapshot);
          setBalls(recent.map(toEntry));
          setSavedAt(Date.now());
        }
        initialized = true;
        setError('');
        openSocket();
      } catch (failure) {
        if (!stopped) {
          setError(failure.message);
          schedule();
        }
      } finally {
        initializing = false;
      }
    }
    const offline = () => {
      clearTimeout(retry);
      flush();
      persist.current();
      socket?.close();
      setConnection('offline');
    };
    const online = () => {
      clearTimeout(retry);
      failures = 0;
      if (!socket || socket.readyState > WebSocket.OPEN) void initialize();
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    // The match never pauses, so silence means a dead connection the browser has not noticed.
    const watchdog = setInterval(() => {
      if (socket?.readyState === WebSocket.OPEN && Date.now() - lastMessage > 12000) socket.close();
    }, 3000);
    void initialize();
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(retry);
      clearTimeout(flushTimer);
      clearInterval(watchdog);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      socket?.close();
    };
  }, [cached]);

  return { match, balls, connection, error, savedAt };
}
