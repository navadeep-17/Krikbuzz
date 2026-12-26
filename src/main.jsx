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
import { apiRoot, readStorage } from './config.js';
import { useLive } from './hooks/useLive.jsx';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallChip } from './components/BallChip.jsx';
import { Commentary } from './components/Commentary.jsx';
import { Scorecard } from './components/Scorecard.jsx';
import { ResourceNotice } from './components/ResourceNotice.jsx';
import { Leaderboard } from './components/Leaderboard.jsx';
import { Prediction } from './components/Prediction.jsx';
import { Chat } from './components/Chat.jsx';
import { Ask } from './components/Ask.jsx';
import { AuthModal } from './components/AuthModal.jsx';
async function showWicket(options) {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active && registration.showNotification)
      await registration.showNotification('Wicket! 🏏', options);
    else new Notification('Wicket! 🏏', options);
  } catch {
    // A revoked permission or unsupported browser must never interrupt the feed.
  }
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
  const picksRequest = useRef(0);
  const loadPredictions = useCallback(() => {
    const request = ++picksRequest.current;
    if (!session) {
      setPredictions([]);
      setPicksError('');
      setPicksLoading(false);
      return;
    }
    setPicksLoading(true);
    return api(`${apiRoot}/predictions`, { token: session.token })
      .then((d) => {
        if (request !== picksRequest.current) return;
        setPredictions(d.predictions);
        setPicksError('');
      })
      .catch((error) => {
        if (request !== picksRequest.current) return;
        if (error.status === 401) {
          setSession(null);
          localStorage.removeItem('krikbuzz-session');
          setToast('Your session expired. Sign in to make your next call.');
        } else setPicksError(error.message);
      })
      .finally(() => {
        if (request === picksRequest.current) setPicksLoading(false);
      });
  }, [session]);
  const onMessage = (msg) => {
    if (msg.type === 'chat') mergeMessages([msg.message]);
    // An over can span hundreds of reconnecting clients. Refresh once per
    // completed replay, never once for every historical over in the gap.
    if (msg.type === 'leaderboard' || msg.type === 'replay_complete') {
      loadLeaderboard();
      loadPredictions();
    }
    if (msg.type === 'connected') {
      api(`${apiRoot}/summaries`)
        .then((d) => {
          if (d.summaries[0]) setSummary(d.summaries[0]);
        })
        .catch(() => {});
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
      void showWicket({
        body: `${msg.batter} is out. ${msg.state.runs}/${msg.state.wickets} (${msg.state.overs})`,
        icon: '/favicon.svg',
        tag: `wicket-${msg.seq}`,
      });
  };
  const { match, balls, connection, error, status } = useLive(onMessage);
  const previousSession = useRef(session);
  useEffect(() => {
    if (previousSession.current !== session) {
      previousSession.current = session;
      loadPredictions();
    }
  }, [session, loadPredictions]);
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
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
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
      {match && (
        <nav className="match-shortcuts" aria-label="Match shortcuts">
          {[
            ['Score', 'live-score', Activity],
            ['Predict', 'predictions', Target],
            ['Leaderboard', 'match-feed', Trophy],
            ['Chat', 'fan-chat', MessageCircle],
            ['Ask', 'ask-match', Sparkles],
          ].map(([label, id, Icon]) => (
            <button key={id} onClick={() => navigate(label, id)}>
              <Icon size={17} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
      )}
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
            {connection === 'live' && <span className="mini-live">LIVE</span>}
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
            <p>India vs Australia · Simulated T20 match</p>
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
                <div className="feed-column" id="match-feed" tabIndex={-1}>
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
                    available={connection === 'live'}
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
createRoot(document.getElementById('root')).render(<App />);
