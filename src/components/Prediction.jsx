import { api } from '../api.js';
import { predictionWindow } from '../../shared/predictions.js';
import React, { useState, useEffect } from 'react';

import { ArrowRight, Check, CircleHelp, Zap, Clock3, LoaderCircle, Target } from 'lucide-react';

import { apiRoot } from '../config.js';
import { ResourceNotice } from './ResourceNotice.jsx';
export function Prediction({
  match,
  balls,
  session,
  requireAuth,
  predictions,
  reload,
  toast,
  loadError,
  loading,
  available,
}) {
  const s = match.state;
  const window = s.predictionWindow || predictionWindow(s, balls.at(-1)?.over || 0);
  const { innings, over } = window;
  const chosen = predictions.find((p) => p.innings === innings && p.over === over);
  const [selected, setSelected] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    setSelected(null);
    setError('');
  }, [over, innings]);
  const submit = async () => {
    if (!available || busy) return;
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
      await reload();
      toast('Your prediction is in. Let the over decide!');
    } catch (e) {
      if (e.status === 409) await reload();
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section tabIndex={-1} className="prediction panel" id="predictions">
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
            ? 'Waiting for live score'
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
