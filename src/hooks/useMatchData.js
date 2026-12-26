import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { apiRoot } from '../config.js';

/** Everything around the score: chat, standings, this fan's picks and innings reports. */
export function useMatchData(session, onExpired, onSettled) {
  const [messages, setMessages] = useState([]);
  const [chatState, setChatState] = useState({ loaded: false, error: '' });
  const [board, setBoard] = useState({ rows: [], loading: true, error: '' });
  const [picks, setPicks] = useState({ items: [], standing: null, players: 0, error: '' });
  const [reports, setReports] = useState([]);
  const token = session?.token;
  const hooks = useRef({});
  hooks.current = { onExpired, onSettled };

  const merge = useCallback((incoming) => {
    setMessages((previous) =>
      [...new Map([...previous, ...incoming].map((m) => [m.id, m])).values()]
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(-100),
    );
  }, []);
  const loadChat = useCallback(
    () =>
      api(`${apiRoot}/chat`)
        .then((d) => {
          merge(d.messages);
          setChatState({ loaded: true, error: '' });
        })
        .catch((error) => setChatState({ loaded: true, error: error.message })),
    [merge],
  );
  const loadBoard = useCallback(() => {
    setBoard((b) => ({ ...b, loading: true }));
    return api(`${apiRoot}/leaderboard`)
      .then((d) => setBoard({ rows: d.leaderboard, loading: false, error: '' }))
      .catch((error) => setBoard((b) => ({ ...b, loading: false, error: error.message })));
  }, []);
  const loadReports = useCallback(
    () =>
      api(`${apiRoot}/summaries`)
        .then((d) => setReports(d.summaries))
        .catch(() => {}),
    [],
  );

  const current = useRef(null);
  const pending = useRef(new Set());
  const loadPicks = useCallback(async () => {
    if (!token) return;
    const request = {};
    current.current = request;
    try {
      const { predictions, standing, players } = await api(`${apiRoot}/predictions`, { token });
      if (current.current !== request) return;
      for (const p of predictions)
        if (pending.current.has(p.id) && p.status !== 'pending') hooks.current.onSettled(p);
      pending.current = new Set(predictions.filter((p) => p.status === 'pending').map((p) => p.id));
      setPicks({ items: predictions, standing, players, error: '' });
    } catch (error) {
      if (current.current !== request) return;
      if (error.status === 401) hooks.current.onExpired();
      else setPicks((p) => ({ ...p, error: error.message }));
    }
  }, [token]);
  useEffect(() => {
    pending.current = new Set();
    current.current = null;
    setPicks({ items: [], standing: null, players: 0, error: '' });
    void loadPicks();
  }, [loadPicks]);

  const standingsDue = useRef(null);
  useEffect(() => () => clearTimeout(standingsDue.current), []);
  const receive = useCallback(
    (message) => {
      if (message.type === 'chat') merge([message.message]);
      else if (message.type === 'summary')
        setReports((previous) =>
          [message, ...previous.filter((r) => r.innings !== message.innings)]
            .sort((a, b) => b.innings - a.innings)
            .slice(0, 20),
        );
      else if (message.type === 'leaderboard') {
        clearTimeout(standingsDue.current);
        // The event carries the table. Only fans with a call riding on the over ask for more.
        if (message.leaderboard) setBoard({ rows: message.leaderboard, loading: false, error: '' });
        else void loadBoard();
        if (pending.current.size) void loadPicks();
      } else if (message.type === 'ball' && !message.replay && message.overComplete) {
        // Normally the standings event follows at once. If it was lost (Redis away), ask instead,
        // spread out so that a crowd does not ask together.
        clearTimeout(standingsDue.current);
        standingsDue.current = setTimeout(
          () => {
            void loadBoard();
            void loadPicks();
          },
          2000 + Math.random() * 4000,
        );
      } else if (message.type === 'replay_complete' || message.type === 'resync') {
        void loadChat();
        void loadBoard();
        void loadReports();
        void loadPicks();
      }
    },
    [merge, loadBoard, loadChat, loadPicks, loadReports],
  );
  return {
    receive,
    chat: { messages, ...chatState, retry: loadChat, onPosted: (m) => merge([m]) },
    board: { ...board, retry: loadBoard },
    picks: {
      ...picks,
      reload: async () => {
        await Promise.all([loadPicks(), loadBoard()]);
      },
    },
    reports,
  };
}
