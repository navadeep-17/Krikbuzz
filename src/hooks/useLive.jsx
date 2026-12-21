import { api } from '../api.js';

import React, { useState, useEffect, useRef } from 'react';

import { apiRoot, matchId, readStorage } from '../config.js';
export function useLive(onMessage) {
  const [match, setMatch] = useState(() => readStorage('krikbuzz-score'));
  const [balls, setBalls] = useState([]),
    [connection, setConnection] = useState('connecting');
  const [error, setError] = useState(''),
    [status, setStatus] = useState(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;
  useEffect(() => {
    let stopped = false,
      socket,
      retry,
      failures = 0,
      seq = 0,
      initialized = false,
      lastMessage = Date.now();
    const persisted = readStorage('krikbuzz-score');
    if (
      persisted?.id === matchId &&
      Number.isSafeInteger(persisted.seq) &&
      persisted.seq >= 0 &&
      persisted.state
    ) {
      seq = persisted.seq;
      initialized = true;
    }
    const controller = new AbortController();
    const save = (next) => {
      setMatch(next);
      try {
        localStorage.setItem('krikbuzz-score', JSON.stringify(next));
      } catch {}
    };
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
        setMatch((previous) => {
          const next = { ...previous, state: message.state, seq };
          try {
            localStorage.setItem('krikbuzz-score', JSON.stringify(next));
          } catch {}
          return next;
        });
        setBalls((previous) => [...previous, message].slice(-60));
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
      if (initialized) {
        openSocket();
        return;
      }
      try {
        const m = await api(apiRoot, { signal: controller.signal });
        const history = await api(`${apiRoot}/balls?since=${Math.max(0, m.seq - 40)}`, {
          signal: controller.signal,
        });
        if (stopped) return;
        const latest = history.balls.at(-1);
        seq = latest?.seq || m.seq;
        save(latest ? { ...m, state: latest.state, seq } : m);
        setBalls(history.balls.slice(-60));
        initialized = true;
        setError('');
        openSocket();
      } catch (e) {
        if (!stopped) {
          setError(e.message);
          schedule();
        }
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
  }, []);
  return { match, balls, connection, error, status };
}
