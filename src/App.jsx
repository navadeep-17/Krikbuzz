import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, MessageCircle, MessageCircleQuestion, Target, Trophy, X } from 'lucide-react';
import { matchOf } from '../shared/predictions.js';
import { api } from './api.js';
import { apiRoot, bucketLabel, plural, readStorage, writeStorage } from './config.js';
import { Analysis } from './components/Analysis.jsx';
import { Ask } from './components/Ask.jsx';
import { AuthModal } from './components/AuthModal.jsx';
import { Notice, Skeleton, Tabs } from './components/Bits.jsx';
import { Chat } from './components/Chat.jsx';
import { Commentary } from './components/Commentary.jsx';
import { Header } from './components/Header.jsx';
import { InningsPicker } from './components/InningsPicker.jsx';
import { Leaderboard } from './components/Leaderboard.jsx';
import { Prediction } from './components/Prediction.jsx';
import { MiniScore, Scoreboard } from './components/Scoreboard.jsx';
import { Scorecard } from './components/Scorecard.jsx';
import { useAlerts } from './hooks/useAlerts.js';
import { useAppShell } from './hooks/useAppShell.js';
import { useInnings } from './hooks/useInnings.js';
import { useLive } from './hooks/useLive.js';
import { useMatchData } from './hooks/useMatchData.js';
import { useTheme, useView } from './hooks/usePreferences.js';

const SHORTCUTS = [
  ['score', 'Score', 'live-score', Activity],
  ['predict', 'Predict', 'predictions', Target],
  ['leaderboard', 'Leaderboard', 'match-feed', Trophy],
  ['chat', 'Chat', 'fan-chat', MessageCircle],
  ['ask', 'Ask', 'ask-match', MessageCircleQuestion],
];

async function tabAlert(ball) {
  const body = `${ball.batter}, ${ball.how || 'out'}. ${ball.state.runs}/${ball.state.wickets} after ${ball.state.overs} overs (simulated match).`;
  const options = { body, tag: `wicket-${ball.seq}`, icon: '/icons/icon-192.png' };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.active) await registration.showNotification('Wicket!', options);
    else new Notification('Wicket!', options);
  } catch {
    // A revoked permission must never interrupt the feed.
  }
}

/** Spoken summary for screen readers: the events a commentator would raise their voice for. */
function announcement(ball) {
  const score = `${ball.state.runs} for ${ball.state.wickets}`;
  if (ball.wicket) return `Wicket. ${ball.batter} ${ball.how || 'out'}. ${score}.`;
  if (ball.state.result && ball.inningsComplete) return `${ball.state.result.text}.`;
  if (ball.overComplete) return `End of over ${ball.over}. ${score}.`;
  if (ball.bat === 4 || ball.bat === 6)
    return `${ball.bat === 4 ? 'Four' : 'Six'} to ${ball.batter}. ${score}.`;
  return null;
}

/** Scorecard and analysis share the innings they are looking at, and load it only once open. */
function InningsViews({ tab, live, reports }) {
  const now = live.match.state.innings;
  const [picked, setPicked] = useState(null);
  const shown = picked && picked > now - 6 && picked < now ? picked : now;
  const innings = useInnings(shown, live, true);
  const second = shown % 2 === 0;
  const first = useInnings(second ? shown - 1 : shown, live, tab === 'analysis' && second);
  return (
    <>
      <InningsPicker
        id={`${tab}-innings`}
        current={now}
        value={shown}
        onChange={(n) => setPicked(n === now ? null : n)}
      />
      {tab === 'scorecard' ? (
        <Scorecard
          match={live.match}
          innings={{ ...innings, live: shown === now }}
          report={reports.find((r) => r.innings === shown)}
        />
      ) : (
        <Analysis match={live.match} innings={innings} first={second ? first : null} />
      )}
    </>
  );
}

export function App() {
  const [session, setSession] = useState(() => readStorage('krikbuzz-session'));
  const [auth, setAuth] = useState(null);
  const [toast, setToast] = useState(null);
  const [tab, setTab] = useState('commentary');
  const [rail, setRail] = useState('chat');
  const [view, setView] = useView();
  const [spoken, setSpoken] = useState('');
  const theme = useTheme();
  const alerts = useAlerts();
  const shell = useAppShell();

  const notify = useCallback(
    (text, tone = 'info') => setToast({ text, tone, id: Math.random() }),
    [],
  );
  const saveSession = useCallback((value) => {
    setSession(value);
    writeStorage('krikbuzz-session', value);
  }, []);
  const expired = useCallback(() => {
    saveSession(null);
    setAuth({ mode: 'login', reason: 'Your session expired. Sign in again to carry on.' });
  }, [saveSession]);
  const requireAuth = (reason) => setAuth({ mode: 'signup', reason });
  const settled = useCallback(
    (p) => {
      if (p.cancelled) return notify(`Over ${p.over} was not bowled, so your call is void.`);
      notify(
        `Over ${p.over} went for ${p.actualRuns}. You said ${bucketLabel(p.bucket)}: ${plural(p.points, 'point')}.`,
        p.points === 10 ? 'good' : 'info',
      );
    },
    [notify],
  );
  const data = useMatchData(session, expired, settled);

  const live = useLive((message) => {
    data.receive(message);
    if (message.type !== 'ball' || message.replay) return;
    const words = announcement(message);
    if (words) setSpoken(words);
    const { alerts: on } = alerts;
    if (!on) return;
    const over = on.scope === 'match' && matchOf(message.innings).matchNo > on.matchNo;
    if (over) alerts.expire();
    else if (message.wicket && on.mode === 'tab' && document.hidden) void tabAlert(message);
  });
  const { match, balls, connection, error, savedAt } = live;

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Sections open from the menu, the Back button or a notification link, all through `view`.
  const mounted = useRef(false);
  const ready = !!match;
  useEffect(() => {
    if (!ready) return;
    if (view === 'leaderboard') setTab('leaderboard');
    if (view === 'chat' || view === 'ask') setRail(view);
    if (!mounted.current && view === 'score') {
      mounted.current = true;
      return;
    }
    mounted.current = true;
    const target = document.getElementById(SHORTCUTS.find(([key]) => key === view)[2]);
    const frame = requestAnimationFrame(() => {
      target?.focus({ preventScroll: true });
      if (matchMedia('(max-width: 899px)').matches || view === 'score') window.scrollTo(0, 0);
      else target?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [view, ready]);
  const go = (next) => {
    if (next === 'leaderboard') setTab('leaderboard');
    if (next === 'chat' || next === 'ask') setRail(next);
    setView(next);
  };

  const signOut = async () => {
    const { token } = session;
    saveSession(null);
    await api('/api/auth/logout', { token, body: {} }).catch(() => {});
    notify('You have signed out.');
  };
  const simulate = () =>
    api(`${apiRoot}/simulate`, { token: session.token, body: {} })
      .then(() => notify('Extra ball bowled.'))
      .catch((failure) => (failure.status === 401 ? expired() : notify(failure.message, 'error')));

  return (
    <>
      <a
        className="skip-link"
        href="#match-centre"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('match-centre').focus();
        }}
      >
        Skip to the match
      </a>
      <Header
        session={session}
        view={view}
        go={go}
        theme={theme}
        alerts={alerts}
        matchNo={match ? matchOf(match.state.innings).matchNo : 1}
        onSignIn={() => setAuth({ mode: 'login' })}
        onSignOut={signOut}
        onSimulate={simulate}
        toast={notify}
      />
      <main id="match-centre" tabIndex={-1} data-view={view} data-rail={rail}>
        {!match ? (
          <div className="boot">
            {error ? (
              <Notice error={error} retry={() => location.reload()} />
            ) : (
              <>
                <div className="board board-loading" aria-hidden="true" />
                <Skeleton rows={6} label="Loading the match" />
              </>
            )}
          </div>
        ) : (
          <>
            <MiniScore match={match} connection={connection} onOpen={() => go('score')} />
            <Scoreboard match={match} balls={balls} connection={connection} savedAt={savedAt} />
            <div className="columns">
              <div className="feed-column" id="match-feed" tabIndex={-1}>
                <Tabs
                  label="Match views"
                  prefix="tab"
                  panel="match-panel"
                  value={tab}
                  onChange={setTab}
                  items={[
                    ['commentary', 'Commentary'],
                    ['scorecard', 'Scorecard'],
                    ['analysis', 'Analysis'],
                    ['leaderboard', 'Leaderboard'],
                  ]}
                />
                <section id="match-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
                  {tab === 'commentary' ? (
                    <Commentary balls={balls} report={data.reports[0]} connection={connection} />
                  ) : tab === 'leaderboard' ? (
                    <Leaderboard
                      board={data.board}
                      user={session?.user}
                      standing={data.picks.standing}
                      players={data.picks.players}
                      onPredict={() => go('predict')}
                    />
                  ) : (
                    <InningsViews tab={tab} live={live} reports={data.reports} />
                  )}
                </section>
              </div>
              <Prediction
                match={match}
                session={session}
                requireAuth={requireAuth}
                onExpired={expired}
                picks={data.picks}
                available={connection === 'live'}
                toast={notify}
              />
              <aside className="rail" aria-label="Chat and questions">
                <Tabs
                  label="Chat and questions"
                  prefix="rail"
                  panel={(key) => (key === 'chat' ? 'fan-chat' : 'ask-match')}
                  value={rail}
                  onChange={setRail}
                  items={[
                    ['chat', 'Fan chat'],
                    ['ask', 'Ask the match'],
                  ]}
                />
                <Chat
                  chat={data.chat}
                  session={session}
                  requireAuth={requireAuth}
                  onExpired={expired}
                  connection={connection}
                />
                <Ask
                  session={session}
                  requireAuth={requireAuth}
                  onExpired={expired}
                  available={connection !== 'offline'}
                />
              </aside>
            </div>
            <footer>
              This is a simulated match. The players are real, the cricket is not: every ball, score
              and result is generated here.
            </footer>
          </>
        )}
      </main>
      {match && (
        <nav className="shortcuts" aria-label="Match shortcuts">
          {SHORTCUTS.map(([key, label, , Icon]) => (
            <button
              key={key}
              aria-current={view === key ? 'page' : undefined}
              onClick={() => {
                if (view === key)
                  document.getElementById(SHORTCUTS.find(([k]) => k === key)[2])?.focus();
                go(key);
              }}
            >
              <Icon size={21} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
      )}
      {auth && (
        <AuthModal
          mode={auth.mode}
          reason={auth.reason}
          setMode={(mode) => setAuth({ mode })}
          close={() => setAuth(null)}
          onSuccess={(value, mode) => {
            saveSession(value);
            setAuth(null);
            const [firstName] = value.user.name.split(' ');
            notify(
              mode === 'signup'
                ? `Account created. Welcome, ${firstName}.`
                : `Welcome back, ${firstName}.`,
            );
          }}
        />
      )}
      <div className="sr-only" aria-live="polite">
        {connection === 'live' ? spoken : ''}
      </div>
      <div className="toasts" role="status">
        {shell.updateReady && (
          <div className="toast">
            A new version is ready.
            <button className="button small" onClick={shell.update}>
              Reload
            </button>
          </div>
        )}
        {toast && (
          <div className={`toast toast-${toast.tone}`} key={toast.id}>
            {toast.text}
            <button className="icon-plain" onClick={() => setToast(null)} aria-label="Dismiss">
              <X size={17} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
