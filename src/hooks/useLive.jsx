import { api } from '../api.js';

import React, { useState, useEffect, useRef } from 'react';

import { apiRoot, matchId, readStorage } from '../config.js';
export function useLive(onMessage) {
  const [cached] = useState(() => {
    const saved = readStorage('krikbuzz-score');
    if (
      saved?.id !== matchId ||
      !Number.isSafeInteger(saved.seq) ||
      saved.seq < 0 ||
      !saved.state?.batters ||
      !saved.state?.bowlers ||
      !saved.teams?.[saved.state.batting]
    )
      return null;
    return saved;
  });
  const [match, setMatch] = useState(cached);
  const [balls, setBalls] = useState(() =>
      Array.isArray(cached?.recent)
        ? cached.recent.filter((b) => b?.state && b.seq <= cached.seq).slice(-60)
        : [],
    ),
    [connection, setConnection] = useState('connecting');
  const [error, setError] = useState(''),
    [status, setStatus] = useState(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;
  // Persist the score and its visible history atomically, once catch-up finishes.
  useEffect(() => {
    if (!match || connection === 'syncing') return;
    try {
      localStorage.setItem('krikbuzz-score', JSON.stringify({ ...match, recent: balls }));
    } catch {}
  }, [match, balls, connection]);
  useEffect(() => {
    let stopped = false,
      socket,
      retry,
      failures = 0,
      seq = cached?.seq ?? 0,
      initialized = !!cached,
      lastMessage = Date.now(),
      initializing = false;
    const controller = new AbortController();
    function receive(event) {
      if (stopped) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      lastMessage = Date.now();
      if (message.type === 'connected') setConnection(message.latestSeq > seq ? 'syncing' : 'live');
      if (message.type === 'replay_complete') setConnection('live');
      if (message.type === 'ball') {
        if (message.seq <= seq) return;
        if (message.seq !== seq + 1) {
          socket.close();
          return;
        }
        seq = message.seq;
        const { state, ...ball } = message;
        setMatch((previous) => ({ ...previous, state, seq: message.seq }));
        setBalls((previous) =>
          [...previous, { ...ball, state: { runs: state.runs, wickets: state.wickets } }].slice(
            -60,
          ),
        );
      }
      if (message.type === 'commentary')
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
      handler.current?.(message);
    }
    function schedule() {
      if (stopped) return;
      clearTimeout(retry);
      setConnection(navigator.onLine ? 'reconnecting' : 'offline');
      if (navigator.onLine)
        retry = setTimeout(
          initialize,
          Math.min(1000 * 2 ** failures++, 10000) + Math.random() * 400,
        );
    }
    function openSocket() {
      if (
        stopped ||
        !navigator.onLine ||
        socket?.readyState === WebSocket.OPEN ||
        socket?.readyState === WebSocket.CONNECTING
      )
        return;
      const current = new WebSocket(
        `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws?matchId=${matchId}&since=${seq}`,
      );
      socket = current;
      current.onopen = () => {
        if (stopped || socket !== current) return;
        failures = 0;
        lastMessage = Date.now();
        setError('');
        setConnection('syncing');
      };
      current.onmessage = (event) => {
        if (socket === current) receive(event);
      };
      current.onclose = () => {
        if (socket === current) schedule();
      };
      current.onerror = () => current.close();
    }
    async function initialize() {
      if (stopped) return;
      if (!navigator.onLine) {
        setConnection('offline');
        return;
      }
      if (initializing) return;
      // A restored database can have a lower cursor. Recheck after failed upgrades,
      // but never advance a valid saved cursor past unprocessed deliveries.
      if (initialized && failures < 2) {
        openSocket();
        return;
      }
      initializing = true;
      try {
        const { recent, ...snapshot } = await api(apiRoot + '?recent=1', {
          signal: controller.signal,
        });
        if (stopped) return;
        if (!initialized || snapshot.seq < seq) {
          seq = snapshot.seq;
          setMatch(snapshot);
          setBalls(recent);
        }
        initialized = true;
        setError('');
        openSocket();
      } catch (e) {
        if (!stopped) {
          setError(e.message);
          schedule();
        }
      } finally {
        initializing = false;
      }
    }
    const offline = () => {
      clearTimeout(retry);
      socket?.close();
      setConnection('offline');
    };
    const online = () => {
      clearTimeout(retry);
      if (!socket || socket.readyState > 1) void initialize();
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    const watchdog = setInterval(() => {
      if (
        socket?.readyState === WebSocket.OPEN &&
        navigator.onLine &&
        Date.now() - lastMessage > 12000
      )
        socket.close();
    }, 3000);
    void api('/api/status', { signal: controller.signal })
      .then(setStatus)
      .catch(() => {});
    void initialize();
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(retry);
      clearInterval(watchdog);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      socket?.close();
    };
  }, [cached]);
  return { match, balls, connection, error, status };
}
