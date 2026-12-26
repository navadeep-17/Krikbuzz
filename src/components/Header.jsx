import React, { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, ChevronDown, LogOut, Moon, Radio, Sun } from 'lucide-react';
import { alertSupport } from '../hooks/useAlerts.js';

/** A button with a panel. Closes on Escape, outside click, or focus leaving it. */
function Popover({ button, children, className }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event) => !root.current.contains(event.target) && setOpen(false);
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return (
    <div
      className={`popover ${className || ''}`}
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        root.current.querySelector('button').focus();
      }}
      onBlur={(event) =>
        event.relatedTarget && !root.current.contains(event.relatedTarget) && setOpen(false)
      }
    >
      {button({ 'aria-expanded': open, onClick: () => setOpen(!open) })}
      {open && <div className="popover-panel">{children(() => setOpen(false))}</div>}
    </div>
  );
}

function AlertSettings({ control, matchNo, toast }) {
  const { alerts, enable, disable } = control;
  const [busy, setBusy] = useState(false);
  const support = alertSupport();
  const choose = async (scope) => {
    setBusy(true);
    try {
      if (scope === 'off') await disable();
      else await enable(scope, matchNo);
      toast(scope === 'off' ? 'Wicket alerts are off.' : 'Wicket alerts are on.');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const current = alerts ? alerts.scope : 'off';
  return (
    <fieldset disabled={busy || support === 'none'}>
      <legend>Wicket alerts</legend>
      {[
        ['off', 'Off'],
        ['match', 'For this match'],
        ['always', 'For every match'],
      ].map(([scope, label]) => (
        <label key={scope}>
          <input
            type="radio"
            name="alerts"
            checked={current === scope}
            onChange={() => choose(scope)}
          />
          {label}
        </label>
      ))}
      <p>
        {support === 'none'
          ? 'This browser does not support notifications. On iPhone, add Krikbuzz to your Home Screen first.'
          : support === 'tab' || alerts?.mode === 'tab'
            ? 'This browser can only alert you while Krikbuzz is open in a tab.'
            : 'Alerts arrive even when Krikbuzz is closed.'}
      </p>
    </fieldset>
  );
}

export function Header({
  session,
  view,
  go,
  theme,
  alerts,
  matchNo,
  onSignIn,
  onSignOut,
  onSimulate,
  toast,
}) {
  return (
    <header className="site-header">
      <div className="header-inner">
        <a className="brand" href="#/score" aria-label="Krikbuzz Live, match centre">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <circle cx="16" cy="16" r="14" fill="#c8402c" />
            <path
              d="M11 3.500c4 3.500 6 7.800 6 12.500s-2 9-6 12.500M20 3c4.300 3.700 6.300 8 6.300 13s-2 9.300-6.300 13"
              fill="none"
              stroke="#fff"
              strokeWidth="1.900"
              strokeDasharray="2.800 1.900"
            />
          </svg>
          <span>
            Krikbuzz <span>Live</span>
          </span>
        </a>
        <nav aria-label="Main navigation">
          {[
            ['score', 'Match'],
            ['predict', 'Predict'],
            ['leaderboard', 'Leaderboard'],
            ['ask', 'Ask'],
          ].map(([key, label]) => (
            <button
              key={key}
              aria-current={view === key ? 'page' : undefined}
              onClick={() => go(key)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="header-actions">
          <Popover
            button={(props) => (
              <button className="icon-plain" aria-label="Wicket alerts" {...props}>
                {alerts.alerts ? <BellRing size={20} /> : <Bell size={20} />}
              </button>
            )}
          >
            {() => <AlertSettings control={alerts} matchNo={matchNo} toast={toast} />}
          </Popover>
          <button
            className="icon-plain"
            onClick={theme.toggle}
            aria-label={theme.theme === 'dark' ? 'Use light theme' : 'Use dark theme'}
          >
            {theme.theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          {session ? (
            <Popover
              className="account"
              button={(props) => (
                <button
                  className="user-button"
                  aria-label={`Account: ${session.user.name}`}
                  {...props}
                >
                  <span className="initials tone-0" aria-hidden="true">
                    {[...session.user.name][0].toUpperCase()}
                  </span>
                  <span className="user-name">{session.user.name.split(' ')[0]}</span>
                  <ChevronDown size={15} aria-hidden="true" />
                </button>
              )}
            >
              {(close) => (
                <div className="account-menu">
                  <p>
                    <strong>{session.user.name}</strong>
                    <span>{session.user.email}</span>
                  </p>
                  {session.user.role === 'admin' && (
                    <button
                      onClick={() => {
                        close();
                        onSimulate();
                      }}
                    >
                      <Radio size={17} aria-hidden="true" /> Bowl a ball now
                    </button>
                  )}
                  <button
                    onClick={() => {
                      close();
                      onSignOut();
                    }}
                  >
                    <LogOut size={17} aria-hidden="true" /> Sign out
                  </button>
                </div>
              )}
            </Popover>
          ) : (
            <button className="button small" onClick={onSignIn}>
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
