import { api } from './api.js';
import { predictionWindow } from '../shared/predictions.js';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  Radio,
  Bell,
  BellOff,
  Users,
  Trophy,
  Sparkles,
  Send,
  MessageCircle,
  X,
  Check,
  CircleHelp,
  WifiOff,
  RefreshCw,
  LogOut,
  Zap,
  ShieldCheck,
  Clock3,
  Activity,
  Mic,
  LoaderCircle,
  Target,
} from 'lucide-react';
import './styles.css';
const matchId = 'demo';
const apiRoot = `/api/matches/${matchId}`;
const readStorage = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const overLabel = (n) => `${Math.floor(n / 6)}.${n % 6}`;
function useLive(onMessage) {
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
function App() {
  const [session, setSession] = useState(() => readStorage('krikbuzz-session'));
  const [authMode, setAuthMode] = useState(null);
  const [toast, setToast] = useState('');
  const [tab, setTab] = useState('commentary');
  const [leaderboard, setLeaderboard] = useState([]);
  const [messages, setMessages] = useState([]);
  const [predictions, setPredictions] = useState([]);
  const [leaderboardError, setLeaderboardError] = useState(''),
    [chatError, setChatError] = useState(''),
    [picksError, setPicksError] = useState('');
  const [leaderboardLoading, setLeaderboardLoading] = useState(true),
    [picksLoading, setPicksLoading] = useState(false);
  const [notified, setNotified] = useState(false);
  const [menu, setMenu] = useState(false);
  const [summary, setSummary] = useState(null);
  const notificationRef = useRef(false);
  const [activeNav, setActiveNav] = useState('Match centre');
  const mergeMessages = useCallback(
    (incoming) =>
      setMessages((previous) => {
        const map = new Map([...previous, ...incoming].map((m) => [m.id, m]));
        return [...map.values()]
          .sort((a, b) => Number(a.createdAt) - Number(b.createdAt))
          .slice(-50);
      }),
    [],
  );
  const loadChat = useCallback(
    () =>
      api(`${apiRoot}/chat`)
        .then((d) => {
          mergeMessages(d.messages);
          setChatError('');
        })
        .catch((error) => setChatError(error.message)),
    [mergeMessages],
  );
  const loadLeaderboard = useCallback(() => {
    setLeaderboardLoading(true);
    return api(`${apiRoot}/leaderboard`)
      .then((d) => {
        setLeaderboard(d.leaderboard);
        setLeaderboardError('');
      })
      .catch((e) => setLeaderboardError(e.message))
      .finally(() => setLeaderboardLoading(false));
  }, []);
  const loadPredictions = useCallback(() => {
    if (!session) {
      setPredictions([]);
      setPicksError('');
      setPicksLoading(false);
      return;
    }
    setPicksLoading(true);
    return api(`${apiRoot}/predictions`, { token: session.token })
      .then((d) => {
        setPredictions(d.predictions);
        setPicksError('');
      })
      .catch((error) => {
        if (error.status === 401) {
          setSession(null);
          localStorage.removeItem('krikbuzz-session');
          setToast('Your session expired. Sign in to make your next call.');
        } else setPicksError(error.message);
      })
      .finally(() => setPicksLoading(false));
  }, [session]);
  const onMessage = (msg) => {
    if (msg.type === 'chat') mergeMessages([msg.message]);
    if (
      msg.type === 'leaderboard' ||
      (msg.type === 'ball' && (msg.overComplete || msg.inningsComplete))
    ) {
      loadLeaderboard();
      loadPredictions();
    }
    if (msg.type === 'connected') {
      api(`${apiRoot}/summaries`)
        .then((d) => {
          if (d.summaries[0]) setSummary(d.summaries[0]);
        })
        .catch(() => {});
      loadLeaderboard();
      loadPredictions();
      loadChat();
    }
    if (msg.type === 'summary') setSummary(msg);
    if (
      msg.type === 'ball' &&
      !msg.replay &&
      msg.wicket &&
      notificationRef.current &&
      document.hidden &&
      'Notification' in window &&
      Notification.permission === 'granted'
    )
      new Notification('Wicket! 🏏', {
        body: `${msg.batter} is out. ${msg.state.runs}/${msg.state.wickets} (${msg.state.overs})`,
        icon: '/favicon.svg',
        tag: `wicket-${msg.seq}`,
      });
  };
  const { match, balls, connection, error, status } = useLive(onMessage);
  useEffect(() => {
    loadChat();
    loadLeaderboard();
  }, [loadChat, loadLeaderboard]);
  useEffect(() => {
    loadPredictions();
  }, [loadPredictions]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  const requireAuth = () => {
    setAuthMode('signup');
  };
  const navigate = (label, id) => {
    setActiveNav(label);
    if (label === 'Leaderboard') setTab('leaderboard');
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const toggleNotifications = async () => {
    if (!('Notification' in window)) {
      setToast('This browser does not support wicket notifications.');
      return;
    }
    if (notified) {
      setNotified(false);
      notificationRef.current = false;
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      setNotified(true);
      notificationRef.current = true;
      setToast('Wicket alerts are on while this match is open.');
    } else setToast('Notifications are blocked. You can enable them in browser settings.');
  };
  const signout = async () => {
    try {
      await api('/api/auth/logout', { token: session.token, body: {} });
    } catch {}
    setSession(null);
    localStorage.removeItem('krikbuzz-session');
    setMenu(false);
    setToast('You have signed out.');
  };
  return (
    <>
      <a className="skip-link" href="#match-centre">
        Skip to match centre
      </a>
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="/" aria-label="Krikbuzz Live home">
            <span className="brand-mark">
              k<span>•</span>
            </span>
            <span>
              krikbuzz<span className="brand-live">LIVE</span>
            </span>
          </a>
          <nav aria-label="Main navigation">
            {[
              ['Match centre', 'match-centre'],
              ['Predictions', 'predictions'],
              ['Leaderboard', 'match-feed'],
            ].map(([label, id]) => (
              <button
                key={label}
                className={activeNav === label ? 'active' : ''}
                onClick={() => navigate(label, id)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="header-actions">
            <button
              className={`icon-button notification-button ${notified ? 'enabled' : ''}`}
              onClick={toggleNotifications}
              aria-label={notified ? 'Turn off wicket alerts' : 'Turn on wicket alerts'}
            >
              {notified ? <Bell size={19} /> : <BellOff size={19} />}
            </button>
            {session ? (
              <div className="user-wrap">
                <button className="user-button" onClick={() => setMenu(!menu)} aria-expanded={menu}>
                  <span className="avatar">{session.user.name.slice(0, 1).toUpperCase()}</span>
                  <span className="user-name">{session.user.name.split(' ')[0]}</span>
                  <ChevronDown size={14} />
                </button>
                {menu && (
                  <div className="user-menu">
                    <span>{session.user.email}</span>
                    {session.user.role === 'admin' && (
                      <button
                        onClick={async () => {
                          setMenu(false);
                          try {
                            await api(`${apiRoot}/simulate`, { token: session.token, body: {} });
                            setToast('Admin delivery added to the match.');
                          } catch (error) {
                            setToast(error.message);
                          }
                        }}
                      >
                        <Radio size={15} /> Simulate delivery
                      </button>
                    )}
                    <button onClick={signout}>
                      <LogOut size={15} /> Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button className="button button-dark small" onClick={() => setAuthMode('login')}>
                Sign in <ArrowUpRight size={15} />
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="page" id="match-centre" tabIndex={-1}>
        <div className="match-strip">
          <div className="strip-label">
            <span className="live-dot" /> ON THE PITCH
          </div>
          <div className="strip-match">
            <span>
              🇮🇳 <strong>IND</strong>
            </span>
            <span className="muted">vs</span>
            <span>
              🇦🇺 <strong>AUS</strong>
            </span>
            <span className="mini-live">LIVE</span>
          </div>
          <span className="strip-detail">
            T20 Exhibition <span>•</span> Wankhede, Mumbai
          </span>
          <span className="demo-label">
            <RefreshCw size={12} /> Always-live demo
          </span>
          <ChevronRight className="strip-arrow" size={16} />
        </div>
        <div className="page-heading">
          <div>
            <div className="eyebrow">THE GAME. CLOSER.</div>
            <h1>
              Front row. Every ball<span>.</span>
            </h1>
            <p>Your match-day ritual, reimagined.</p>
          </div>
          <div className="connection">
            <span className={`connection-dot ${connection === 'live' ? '' : 'disconnected'}`} />
            <span>
              {connection === 'live'
                ? 'Live updates'
                : connection === 'connecting'
                  ? 'Connecting…'
                  : connection === 'syncing'
                    ? 'Catching up…'
                    : connection === 'offline'
                      ? 'Offline · saved score'
                      : 'Reconnecting…'}
            </span>
            <span className="connection-divider" />
            <span className="muted">
              {connection === 'live' ? 'Ball by ball, in real time' : 'Catching up automatically'}
            </span>
          </div>
        </div>
        {connection !== 'live' && connection !== 'connecting' && (
          <div className="network-banner" role="status">
            <WifiOff size={17} />
            {connection === 'offline'
              ? 'You’re offline. Showing your last saved score.'
              : connection === 'syncing'
                ? 'Catching up on missed deliveries. Your score will be live in a moment.'
                : 'Connection interrupted. We’ll replay every missed delivery when you reconnect.'}
          </div>
        )}
        {!match ? (
          <div className="loading-card">
            <LoaderCircle className="spin" />
            <h2>Getting you to the crease</h2>
            <p>{error || 'Connecting to the live match…'}</p>
            {error && (
              <button className="button button-dark" onClick={() => location.reload()}>
                Try again
              </button>
            )}
          </div>
        ) : (
          <div className="dashboard">
            <div className="main-column">
              <Scoreboard match={match} balls={balls} connection={connection} />
              <div className="below-score">
                <div className="feed-column" id="match-feed">
                  <div className="tabs" role="tablist" aria-label="Match views">
                    {[
                      ['commentary', 'Commentary'],
                      ['scorecard', 'Scorecard'],
                      ['leaderboard', 'Leaderboard'],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        role="tab"
                        tabIndex={tab === key ? 0 : -1}
                        onKeyDown={(event) => {
                          const keys = ['commentary', 'scorecard', 'leaderboard'];
                          const index = keys.indexOf(key);
                          const next =
                            event.key === 'ArrowRight'
                              ? keys[(index + 1) % 3]
                              : event.key === 'ArrowLeft'
                                ? keys[(index + 2) % 3]
                                : event.key === 'Home'
                                  ? keys[0]
                                  : event.key === 'End'
                                    ? keys[2]
                                    : null;
                          if (next) {
                            event.preventDefault();
                            setTab(next);
                            document.getElementById(`tab-${next}`)?.focus();
                          }
                        }}
                        aria-selected={tab === key}
                        aria-controls="match-panel"
                        id={`tab-${key}`}
                        className={tab === key ? 'active' : ''}
                        onClick={() => setTab(key)}
                      >
                        {label}
                        {key === 'commentary' && <span className="tiny-dot" />}
                      </button>
                    ))}
                  </div>
                  <section
                    id="match-panel"
                    role="tabpanel"
                    aria-labelledby={`tab-${tab}`}
                    tabIndex={0}
                  >
                    {tab === 'commentary' ? (
                      <Commentary balls={balls} match={match} />
                    ) : tab === 'scorecard' ? (
                      <Scorecard match={match} />
                    ) : (
                      <Leaderboard
                        rows={leaderboard}
                        user={session?.user}
                        error={leaderboardError}
                        loading={leaderboardLoading}
                        retry={loadLeaderboard}
                      />
                    )}
                  </section>
                </div>
                <div className="insights-column">
                  <Prediction
                    match={match}
                    balls={balls}
                    session={session}
                    requireAuth={requireAuth}
                    predictions={predictions}
                    loadError={picksError}
                    loading={picksLoading}
                    reload={loadPredictions}
                    toast={setToast}
                  />
                  <div className="mini-leaderboard panel">
                    <div className="card-title">
                      <span className="icon-tile gold">
                        <Trophy size={17} />
                      </span>
                      <h3>The fan leaderboard</h3>
                      <ArrowUpRight size={16} />
                    </div>
                    {leaderboardError ? (
                      <ResourceNotice error={leaderboardError} retry={loadLeaderboard} />
                    ) : leaderboardLoading && !leaderboard.length ? (
                      <ResourceNotice loading />
                    ) : leaderboard.length ? (
                      leaderboard.slice(0, 3).map((r, i) => (
                        <div className="mini-rank" key={r.id}>
                          <span className={`rank rank-${i}`}>{i + 1}</span>
                          <span className="rank-name">{r.name}</span>
                          <strong>
                            {r.points}
                            <small> pts</small>
                          </strong>
                        </div>
                      ))
                    ) : (
                      <div className="compact-empty">
                        <p>The first spot is yours to claim.</p>
                        <span>Make a prediction to join the table.</span>
                      </div>
                    )}
                    <button
                      className="text-link"
                      onClick={() => {
                        setTab('leaderboard');
                        document
                          .getElementById('match-feed')
                          ?.scrollIntoView({ behavior: 'smooth' });
                      }}
                    >
                      View leaderboard <ArrowRight size={14} />
                    </button>
                  </div>
                  <div className="fair-play">
                    <ShieldCheck size={17} />
                    <span>
                      Big rivalry. Good vibes.
                      <br />
                      <strong>Keep the spirit of cricket alive.</strong>
                    </span>
                  </div>
                </div>
              </div>
              {summary && (
                <div className="summary panel">
                  <Sparkles size={18} />
                  <div>
                    <h3>Innings {summary.innings} · The story so far</h3>
                    {summary.highlights.map((h) => (
                      <p key={h}>{h}</p>
                    ))}
                  </div>
                  <button
                    className="icon-button"
                    aria-label="Dismiss summary"
                    onClick={() => setSummary(null)}
                  >
                    <X size={16} />
                  </button>
                </div>
              )}
            </div>
            <aside className="side-column">
              <Chat
                messages={messages}
                session={session}
                requireAuth={requireAuth}
                historyError={chatError}
                retry={loadChat}
                onPosted={(message) => mergeMessages([message])}
              />
              <Ask session={session} requireAuth={requireAuth} enabled={status?.ai.enabled} />
              <div className="demo-note">
                <Radio size={16} />
                <p>
                  <strong>Real cricket energy. Simulated match.</strong>
                  <br />A fresh delivery every few seconds. The game never stops.
                </p>
              </div>
            </aside>
          </div>
        )}
        <footer>
          <a className="footer-brand" href="/">
            krikbuzz<span>LIVE</span>
          </a>
          <span>Made for the love of the game.</span>
          <span className="footer-right">
            <span className="live-dot" /> Every ball has a story.
          </span>
        </footer>
      </main>
      {authMode && (
        <AuthModal
          mode={authMode}
          setMode={setAuthMode}
          close={() => setAuthMode(null)}
          onSuccess={(data) => {
            setSession(data);
            localStorage.setItem('krikbuzz-session', JSON.stringify(data));
            setAuthMode(null);
            setToast(`Welcome to the stands, ${data.user.name.split(' ')[0]}!`);
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
          <button onClick={() => setToast('')} aria-label="Dismiss notification">
            <X size={15} />
          </button>
        </div>
      )}
    </>
  );
}
function Scoreboard({ match, balls, connection }) {
  const s = match.state,
    team = match.teams[s.batting],
    other = match.teams[1 - s.batting];
  const current = balls
    .filter((b) => b.innings === s.innings && b.over === (balls.at(-1)?.over || 1))
    .slice(-8);
  const active = Object.values(s.batters)
    .filter((b) => !b.out)
    .slice(-2);
  const bowler = balls.at(-1)?.bowler;
  return (
    <section className="scoreboard" aria-label="Live scoreboard">
      <div className="scoreboard-glow" />
      <div className="score-topline">
        <div>
          <span className="pill-live">
            <span className="live-dot" />
            {connection === 'live' ? 'LIVE' : 'SAVED SCORE'}
          </span>
          <span className="score-series">
            {match.series} <span> / </span> T20
          </span>
        </div>
        <span className="innings-label">INNINGS {s.innings}</span>
      </div>
      <div className="teams">
        <div className="batting-team">
          <div className="team-name">
            <span className="flag">{team.flag}</span>
            <span>
              {team.name}
              <span className="batting-label">BATTING</span>
            </span>
          </div>
          <div className="big-score" aria-live="off">
            {s.runs}
            <span>/{s.wickets}</span>
            <small>({s.overs})</small>
          </div>
          <div className="score-context">
            {s.legalBalls >= 120 || s.wickets >= 10
              ? 'Innings complete · next innings coming up'
              : `${120 - s.legalBalls} legal balls remaining`}
          </div>
        </div>
        <div className="versus">vs</div>
        <div className="opponent">
          <div className="team-name">
            <span className="flag">{other.flag}</span>
            <span>{other.name}</span>
          </div>
          <div className="opponent-status">In the field</div>
          <span className="muted-light">{match.venue}</span>
        </div>
      </div>
      <div className="score-metrics">
        <div>
          <span>CURRENT RUN RATE</span>
          <strong>{s.runRate.toFixed(2)}</strong>
        </div>
        <div>
          <span>LAST OVER</span>
          <strong>{s.lastOver ? `${s.lastOver.runs} runs` : '—'}</strong>
        </div>
        <div className="recent-balls">
          <span>RECENT BALLS</span>
          <div>
            {current.length ? (
              current.map((b) => <BallChip key={b.seq} ball={b} small />)
            ) : (
              <span className="muted-light">Waiting for the first delivery</span>
            )}
          </div>
        </div>
      </div>
      <div className="players-live">
        <div className="batters-live">
          {active.length ? (
            active.map((b) => (
              <span key={b.name}>
                <span
                  className={`crease-dot ${match.teams[s.batting].players[s.striker] === b.name ? 'on' : ''}`}
                />
                {b.name}
                <strong>
                  {b.runs}
                  <small> ({b.balls})</small>
                </strong>
              </span>
            ))
          ) : (
            <span>Opening batters are walking out</span>
          )}
        </div>
        <div className="bowler-live">
          <span className="muted-light">Bowling</span> {bowler?.split(' ').at(-1) || '—'}{' '}
          {s.bowlers[bowler] && (
            <strong>
              {s.bowlers[bowler].wickets}-{s.bowlers[bowler].runs}
            </strong>
          )}
        </div>
      </div>
    </section>
  );
}
function BallChip({ ball, small = false }) {
  const label = ball.wicket ? 'W' : ball.extra ? (ball.extra === 'wide' ? 'wd' : 'nb') : ball.runs;
  return (
    <span
      className={`ball-chip ${small ? 'small' : ''} ${ball.wicket ? 'wicket' : ball.runs >= 4 ? 'boundary' : ball.extra ? 'extra' : ''}`}
      title={`${ball.label}: ${ball.commentary}`}
    >
      {label}
    </span>
  );
}
function Commentary({ balls, match }) {
  const s = match.state;
  const over = balls.at(-1)?.over || 1;
  const current = balls.filter((b) => b.innings === s.innings && b.over === over);
  const [filter, setFilter] = useState('all');
  const visible = [...balls]
    .reverse()
    .filter((b) => filter === 'all' || (filter === 'wickets' ? b.wicket : b.runs >= 4 && !b.extra));
  return (
    <div className="commentary">
      <div className="feed-title">
        <h2>The match, as it happens</h2>
        <div className="filter-control">
          <label className="sr-only" htmlFor="feed-filter">
            Filter commentary
          </label>
          <select id="feed-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All balls</option>
            <option value="boundaries">Boundaries</option>
            <option value="wickets">Wickets</option>
          </select>
          <ChevronDown size={12} />
        </div>
      </div>
      <div className="over-summary">
        <div>
          <span className="over-summary-label">OVER {over}</span>
          <strong>{current.reduce((n, b) => n + b.runs, 0)} runs</strong>
        </div>
        <div className="over-balls">
          {current.map((b) => (
            <BallChip key={b.seq} ball={b} small />
          ))}
        </div>
        <span className="over-summary-score">
          {s.runs}/{s.wickets}
        </span>
      </div>
      <div className="feed-entries">
        {visible.length ? (
          visible.map((b, i) => (
            <article className={`feed-entry ${i === 0 ? 'latest' : ''}`} key={b.seq}>
              <div className="delivery-time">
                <strong>{b.label}</strong>
                <span>INN {b.innings}</span>
              </div>
              <BallChip ball={b} />
              <div className="delivery-copy">
                <div className="delivery-head">
                  <strong>
                    {b.wicket
                      ? 'WICKET!'
                      : b.extra
                        ? `${b.extra === 'wide' ? 'Wide' : 'No ball'}`
                        : b.runs === 6
                          ? 'SIX!'
                          : b.runs === 4
                            ? 'FOUR!'
                            : b.runs === 0
                              ? 'Dot ball'
                              : `${b.runs} ${b.runs === 1 ? 'run' : 'runs'}`}
                  </strong>
                  {i === 0 && filter === 'all' && <span className="new-label">LATEST</span>}
                  <span className="delivery-score">
                    {b.state.runs}/{b.state.wickets}
                  </span>
                </div>
                <p>{b.commentary}</p>
                <span className="commentary-source">
                  {b.commentarySource === 'ai-assisted' ? (
                    <>
                      <Sparkles size={10} /> AI-assisted commentary
                    </>
                  ) : (
                    <>
                      <Activity size={10} /> Ball data commentary
                    </>
                  )}
                </span>
              </div>
            </article>
          ))
        ) : (
          <div className="empty-state">
            <Activity size={26} />
            <h3>
              {filter === 'all' ? 'The next chapter is on its way' : 'No matching deliveries yet'}
            </h3>
            <p>
              {filter === 'all' ? 'The first ball will appear here.' : 'Try viewing all balls.'}
            </p>
          </div>
        )}
      </div>
      <div className="feed-footnote">
        <ShieldCheck size={12} /> Commentary grounded in each delivery. No made-up stats.
      </div>
    </div>
  );
}
function Scorecard({ match }) {
  const s = match.state;
  return (
    <div className="scorecard panel">
      <div className="card-title">
        <h2>{match.teams[s.batting].name} scorecard</h2>
        <span className="muted">Innings {s.innings}</span>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Batter</th>
              <th scope="col">R</th>
              <th scope="col">B</th>
              <th scope="col">4s</th>
              <th scope="col">6s</th>
              <th scope="col">SR</th>
            </tr>
          </thead>
          <tbody>
            {Object.values(s.batters).map((b) => (
              <tr key={b.name}>
                <th scope="row">
                  {b.name}
                  <small>{b.out ? 'out' : 'not out'}</small>
                </th>
                <td>
                  <strong>{b.runs}</strong>
                </td>
                <td>{b.balls}</td>
                <td>{b.fours}</td>
                <td>{b.sixes}</td>
                <td>{b.balls ? ((b.runs / b.balls) * 100).toFixed(1) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="scorecard-extras">
        <strong>Extras</strong>
        <span>
          {s.runs - Object.values(s.batters).reduce((sum, b) => sum + b.runs, 0)} runs
          {s.extras
            ? ` · Wides ${s.extras.wide} · No-balls ${s.extras.noBall}${s.extras.unclassified ? ` · Earlier extras ${s.extras.unclassified}` : ''}`
            : ''}
        </span>
      </div>
      <div className="scorecard-total">
        <strong>
          Total {s.runs}/{s.wickets}
        </strong>
        <span>
          {s.overs} overs · RR {s.runRate.toFixed(2)}
        </span>
      </div>
      <h3 className="bowling-title">Bowling</h3>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Bowler</th>
              <th scope="col">O</th>
              <th scope="col">R</th>
              <th scope="col">W</th>
              <th scope="col">Econ</th>
            </tr>
          </thead>
          <tbody>
            {Object.values(s.bowlers).map((b) => (
              <tr key={b.name}>
                <th scope="row">{b.name}</th>
                <td>{overLabel(b.legalBalls)}</td>
                <td>{b.runs}</td>
                <td>
                  <strong>{b.wickets}</strong>
                </td>
                <td>{b.legalBalls ? ((b.runs * 6) / b.legalBalls).toFixed(1) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
function ResourceNotice({ error, loading, retry }) {
  return (
    <div className="resource-notice" role={error ? 'alert' : 'status'}>
      {loading ? (
        <>
          <LoaderCircle size={13} className="spin" /> Loading…
        </>
      ) : (
        <>
          <span>{error}</span>
          {retry && (
            <button onClick={retry}>
              <RefreshCw size={12} /> Retry
            </button>
          )}
        </>
      )}
    </div>
  );
}
function Leaderboard({ rows, user, error, loading, retry }) {
  return (
    <div className="panel leaderboard">
      <div className="card-title">
        <span className="icon-tile gold">
          <Trophy size={19} />
        </span>
        <div>
          <h2>The sharpest cricket minds</h2>
          <p>10 for a perfect pick. 3 for a near miss.</p>
        </div>
      </div>
      {error ? (
        <ResourceNotice error={error} retry={retry} />
      ) : loading && !rows.length ? (
        <ResourceNotice loading />
      ) : rows.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Fan</th>
              <th scope="col">Correct</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr className={r.id === user?.id ? 'your-row' : ''} key={r.id}>
                <td>
                  <span className={`rank rank-${r.rank - 1}`}>{r.rank}</span>
                </td>
                <th scope="row">
                  {r.name}
                  {r.id === user?.id && <small>You</small>}
                </th>
                <td>{r.correct}</td>
                <td>
                  <strong>{r.points}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="empty-state">
          <Trophy size={30} />
          <h3>A clean slate. A new champion.</h3>
          <p>Predict an over to put your name on the board.</p>
        </div>
      )}
    </div>
  );
}
function Prediction({
  match,
  balls,
  session,
  requireAuth,
  predictions,
  reload,
  toast,
  loadError,
  loading,
}) {
  const s = match.state;
  const window = s.predictionWindow || predictionWindow(s, balls.at(-1)?.over || 0);
  const { innings, over } = window;
  const available = true;
  const chosen = predictions.find((p) => p.innings === innings && p.over === over);
  const [selected, setSelected] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    setSelected(null);
    setError('');
  }, [over, innings]);
  const submit = async () => {
    if (!session) {
      requireAuth();
      return;
    }
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      await api(`${apiRoot}/predictions`, {
        token: session.token,
        body: { innings, over, bucket: selected },
      });
      reload();
      toast('Your prediction is in. Let the over decide!');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="prediction panel" id="predictions">
      <div className="card-title">
        <span className="icon-tile green">
          <Target size={18} />
        </span>
        <h3>Trust your cricket instinct</h3>
      </div>
      <div className="prediction-kicker">
        <span className="tiny-dot" />
        {innings !== s.innings ? `NEXT INNINGS · OVER ${over}` : `PREDICT OVER ${over}`}
      </div>
      <h2>
        What’s the next
        <br />
        over worth?
      </h2>
      <p>Call the runs. Climb the ranks.</p>
      <div className="bucket-options" role="group" aria-label="Predicted runs bucket">
        {['0-5', '6-10', '11+'].map((b) => (
          <button
            key={b}
            disabled={busy || loading || !!loadError || !!chosen || !available}
            aria-pressed={(chosen?.bucket || selected) === b}
            className={(chosen?.bucket || selected) === b ? 'selected' : ''}
            onClick={() => setSelected(b)}
          >
            {b.replace('-', '–')}
            <span>runs</span>
            {chosen?.bucket === b && <Check size={12} />}
          </button>
        ))}
      </div>
      <button
        className="button button-dark prediction-submit"
        disabled={
          busy || loading || !!loadError || !!chosen || !available || (!!session && !selected)
        }
        onClick={submit}
      >
        {busy ? <LoaderCircle size={16} className="spin" /> : chosen ? <Check size={16} /> : null}
        {chosen
          ? 'Prediction locked in'
          : !available
            ? 'Wait for next innings'
            : !session
              ? 'Sign in to predict'
              : 'Lock my prediction'}
        {!chosen && !busy && available && <ArrowRight size={15} />}
      </button>
      {loadError && <ResourceNotice error={loadError} retry={reload} />}
      {loading && (
        <span className="prediction-loading" role="status">
          Checking your picks…
        </span>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="prediction-rules">
        <span>
          <Zap size={12} />
          <strong>10 pts</strong> exact
        </span>
        <span>
          <strong>3 pts</strong> close
        </span>
        <CircleHelp
          size={13}
          aria-label="Adjacent buckets earn 3 points; the opposite bucket earns 0"
        />
      </div>
      {session && (
        <div className="prediction-history" aria-label="Your recent predictions">
          <div className="prediction-history-heading">
            <strong>Your recent calls</strong>
            <span>{predictions.reduce((total, p) => total + (p.points || 0), 0)} pts</span>
          </div>
          {predictions.length ? (
            predictions.slice(0, 4).map((p) => (
              <div className="prediction-history-row" key={p.id}>
                <span>
                  Inn {p.innings} · Over {p.over}
                  <small>
                    {p.bucket.replace('-', '–')} runs
                    {p.actualRuns != null ? ` · Actual: ${p.actualRuns}` : ''}
                  </small>
                </span>
                <span className={`prediction-result ${p.status || 'pending'}`}>
                  {p.cancelled ? 'Not played' : p.points === null ? 'Pending' : `+${p.points} pts`}
                </span>
              </div>
            ))
          ) : (
            <p>Make your first call above.</p>
          )}
        </div>
      )}
      <div className="prediction-lock">
        <Clock3 size={12} /> Locks on the first delivery of the over
      </div>
    </section>
  );
}
function Chat({ messages, session, requireAuth, historyError, retry, onPosted }) {
  const [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const scroll = useRef(null);
  const nearBottom = useRef(true);
  useEffect(() => {
    if (nearBottom.current && scroll.current)
      scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [messages]);
  const send = async (e) => {
    e.preventDefault();
    if (!session) {
      requireAuth();
      return;
    }
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const { message } = await api(`${apiRoot}/chat`, { token: session.token, body: { text } });
      onPosted?.(message);
      setText('');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="chat panel">
      <div className="chat-heading">
        <div>
          <MessageCircle size={19} />
          <h2>The stands</h2>
        </div>
        <span className="chat-live">
          <span className="tiny-dot" /> FAN CHAT
        </span>
      </div>
      <p className="chat-subtitle">Different jerseys. Same love for the game.</p>
      {historyError && <ResourceNotice error={historyError} retry={retry} />}
      <div
        className="chat-scroll"
        ref={scroll}
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        role="log"
        aria-label="Fan messages"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.length ? (
          messages.map((m) => (
            <div
              className={`chat-message ${m.userId === session?.user.id ? 'own' : ''}`}
              key={m.id}
            >
              <span className={`chat-avatar hue-${m.name.charCodeAt(0) % 4}`}>
                {m.name.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <div className="chat-message-top">
                  <strong>{m.name}</strong>
                  <time dateTime={new Date(Number(m.createdAt)).toISOString()}>
                    {new Date(Number(m.createdAt)).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p>{m.text}</p>
              </div>
            </div>
          ))
        ) : (
          <div className="chat-empty">
            <div className="empty-chat-art">
              <MessageCircle size={28} />
              <span>🏏</span>
            </div>
            <h3>Every match needs a crowd.</h3>
            <p>
              Be the first voice in the stands.
              <br />A good “What a shot!” goes a long way.
            </p>
            <span className="welcome-chip">The chat is open. Set the tone.</span>
          </div>
        )}
      </div>
      {error && (
        <p className="form-error chat-error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={send} className="chat-form">
        <label className="sr-only" htmlFor="chat-text">
          Your chat message
        </label>
        <input
          id="chat-text"
          placeholder={session ? 'Got something to cheer about?' : 'Join the conversation…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={280}
        />
        <button
          className="send-button"
          type="submit"
          aria-label={session ? 'Send message' : 'Sign in to chat'}
          disabled={busy || (!!session && !text.trim())}
        >
          {busy ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />}
        </button>
      </form>
      <div className="chat-bottom">
        <ShieldCheck size={12} />
        <span>AI moderated. Cricket banter welcome.</span>
      </div>
      {!session && (
        <button className="chat-signin" onClick={requireAuth}>
          Find your voice.{' '}
          <strong>
            Sign in to chat <ArrowUpRight size={12} />
          </strong>
        </button>
      )}
    </section>
  );
}
function Ask({ session, requireAuth, enabled }) {
  const [question, setQuestion] = useState(''),
    [answer, setAnswer] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const ask = async (q) => {
    if (busy) return;
    if (!session) {
      requireAuth();
      return;
    }
    if (q.trim().length < 3) return;
    setQuestion(q);
    setBusy(true);
    setError('');
    try {
      const d = await api(`${apiRoot}/ask`, { token: session.token, body: { question: q } });
      setAnswer(d);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const speech = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setError('Voice input is not supported in this browser. Type your question below.');
      return;
    }
    const r = new Recognition();
    r.lang = 'en-IN';
    r.onresult = (e) => {
      setQuestion(e.results[0][0].transcript);
    };
    r.onerror = () => setError('Could not hear you. Try typing your question.');
    r.start();
  };
  return (
    <section className="ask panel">
      <div className="card-title">
        <span className="icon-tile purple">
          <Sparkles size={18} />
        </span>
        <h3>Ask the match</h3>
        <span className="ai-badge">{enabled ? 'AI' : 'DATA'}</span>
      </div>
      <h2>
        A little insight.
        <br />A lot more cricket.
      </h2>
      <p>Your questions. Answers from the scorebook.</p>
      <div className="ask-suggestions">
        {['Who is the top scorer?', 'What’s the current run rate?'].map((q) => (
          <button key={q} disabled={busy} onClick={() => ask(q)}>
            {q}
            <ArrowUpRight size={13} />
          </button>
        ))}
      </div>
      {answer && (
        <div className="ask-answer" role="status">
          <span>
            <Sparkles size={12} /> FROM THE SCOREBOOK
          </span>
          <p>{answer.answer}</p>
          <small>
            As of ball #{answer.asOfSeq} · Innings {answer.innings}
          </small>
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label className="sr-only" htmlFor="ask-question">
          Your match question
        </label>
        <input
          id="ask-question"
          maxLength={300}
          placeholder="Ask a match question…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button
          type="button"
          onClick={speech}
          className="voice-button"
          aria-label="Dictate question"
        >
          <Mic size={15} />
        </button>
        <button
          type="submit"
          className="ask-submit"
          disabled={busy || question.trim().length < 3}
          aria-label="Ask question"
        >
          {busy ? <LoaderCircle className="spin" size={16} /> : <ArrowRight size={17} />}
        </button>
      </form>
      <div className="ask-grounded">
        <ShieldCheck size={12} />
        {enabled
          ? 'Grounded in live data. Never guesswork.'
          : 'Stored-data fallback · AI not configured'}
      </div>
    </section>
  );
}
function AuthModal({ mode, setMode, close, onSuccess }) {
  const dialog = useRef(null),
    [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onSuccess(await api(`/api/auth/${mode}`, { body: { name, email, password } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="auth-modal"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
      aria-labelledby="auth-title"
    >
      <button className="modal-close icon-button" onClick={close} aria-label="Close sign-in dialog">
        <X size={20} />
      </button>
      <span className="auth-icon">🏏</span>
      <div className="eyebrow">YOUR SEAT IN THE STANDS</div>
      <h2 id="auth-title">
        {mode === 'signup' ? 'The game’s better with you.' : 'Welcome back, cricket fan.'}
      </h2>
      <p>Make your calls. Find your crowd. Stay in the game.</p>
      <form onSubmit={submit}>
        {mode === 'signup' && (
          <label>
            Your name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              required
              minLength={2}
              maxLength={40}
              placeholder="What should we call you?"
              autoFocus
            />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            placeholder="you@example.com"
            autoFocus={mode === 'login'}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            required
            minLength={8}
            maxLength={128}
            placeholder="At least 8 characters"
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="button button-dark" type="submit" disabled={busy}>
          {busy ? <LoaderCircle size={16} className="spin" /> : null}
          {mode === 'signup' ? 'Create my account' : 'Sign in'}
          <ArrowRight size={16} />
        </button>
      </form>
      <div className="auth-switch">
        {mode === 'signup' ? 'Already in the stands?' : 'New to Krikbuzz?'}{' '}
        <button
          onClick={() => {
            setMode(mode === 'signup' ? 'login' : 'signup');
            setError('');
          }}
        >
          {mode === 'signup' ? 'Sign in' : 'Create an account'}
        </button>
      </div>
    </dialog>
  );
}
createRoot(document.getElementById('root')).render(<App />);
