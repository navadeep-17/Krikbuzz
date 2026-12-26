import React, { useEffect, useState } from 'react';
import { Check, LoaderCircle, Lock } from 'lucide-react';
import { predictionWindow } from '../../shared/predictions.js';
import { api } from '../api.js';
import { apiRoot, bucketLabel, inningsName, plural } from '../config.js';
import { Notice } from './Bits.jsx';

const BUCKETS = ['0-5', '6-10', '11+'];

export function Prediction({ match, session, requireAuth, onExpired, picks, available, toast }) {
  const s = match.state;
  const { innings, over } = s.predictionWindow || predictionWindow(s);
  const mine = picks.items;
  const chosen = mine.find((p) => p.innings === innings && p.over === over);
  const live = mine.find((p) => p.status === 'pending' && p !== chosen);
  const settled = mine.filter((p) => p !== chosen && p !== live);
  const [selected, setSelected] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    setSelected(null);
    setError('');
  }, [over, innings]);
  const blocked = busy || !!picks.error || !!chosen || !available;

  const submit = async (event) => {
    event.preventDefault();
    if (blocked) return;
    if (!session) return requireAuth('Create an account to lock in your call.');
    if (!selected) return;
    setBusy(true);
    setError('');
    try {
      await api(`${apiRoot}/predictions`, {
        token: session.token,
        body: { innings, over, bucket: selected },
      });
      await picks.reload();
      toast(`Locked in: ${bucketLabel(selected)} runs from over ${over}.`);
    } catch (failure) {
      if (failure.status === 401) return onExpired();
      if (failure.status === 409) await picks.reload();
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  };
  const nextInnings = innings !== s.innings;
  const left = 6 - (s.legalBalls % 6);
  const locksWhen = nextInnings
    ? 'Locks when the next innings starts.'
    : s.legalBalls % 6
      ? `Locks after ${plural(left, 'more legal ball')}, when over ${over} starts.`
      : `Locks on the first ball of over ${over}.`;

  return (
    <section
      tabIndex={-1}
      className="prediction panel"
      id="predictions"
      aria-labelledby="predict-title"
    >
      <h2 id="predict-title">
        {nextInnings ? 'Over 1, next innings' : `Over ${over}`}
        <span>How many runs will it go for?</span>
      </h2>
      <form onSubmit={submit}>
        <div className="buckets" role="group" aria-label="Predicted runs">
          {BUCKETS.map((bucket) => (
            <button
              type="button"
              key={bucket}
              disabled={blocked}
              aria-pressed={(chosen?.bucket || selected) === bucket}
              onClick={() => setSelected(bucket)}
            >
              <strong>{bucketLabel(bucket)}</strong> <span>runs</span>
            </button>
          ))}
        </div>
        <button
          className="button prediction-submit"
          type="submit"
          disabled={blocked || (!!session && !selected)}
        >
          {busy && <LoaderCircle size={17} className="spin" aria-hidden="true" />}
          {chosen && <Lock size={16} aria-hidden="true" />}
          {chosen
            ? 'Prediction locked in'
            : !available
              ? 'Waiting for live score'
              : !session
                ? 'Sign in to predict'
                : 'Lock my prediction'}
        </button>
      </form>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <p className="quiet-text">
        {chosen ? 'One call per over, and it cannot be changed.' : locksWhen}
      </p>
      {live && (
        <p className="in-play">
          <strong>Over {live.over} is being bowled.</strong> You said {bucketLabel(live.bucket)}
          {live.innings === s.innings && live.over === s.deliveryOver
            ? `, and it has gone for ${s.overRuns} so far.`
            : '.'}
        </p>
      )}
      <dl className="points">
        <div>
          <dt>Right range</dt>
          <dd>10 points</dd>
        </div>
        <div>
          <dt>Next range along</dt>
          <dd>3 points</dd>
        </div>
        <div>
          <dt>Opposite end</dt>
          <dd>0</dd>
        </div>
      </dl>
      {picks.error && <Notice error={picks.error} retry={picks.reload} />}
      {session && !picks.error && (
        <div className="picks">
          <h3>Your recent calls</h3>
          {picks.standing && (
            <p className="standing">
              <strong>{plural(picks.standing.points, 'point')}</strong>, {picks.standing.correct}{' '}
              exact from {picks.standing.settled} settled, ranked {picks.standing.rank} of{' '}
              {picks.players}
            </p>
          )}
          {mine.length ? (
            <ol>
              {[chosen, live, ...settled]
                .filter(Boolean)
                .slice(0, 8)
                .map((p) => (
                  <li key={p.id} className={`pick pick-${p.points ?? p.status}`}>
                    <span>
                      <strong>Over {p.over}</strong>
                      <small>{inningsName(p.innings)}</small>
                    </span>
                    <span>
                      {bucketLabel(p.bucket)}
                      <small>
                        {p.cancelled
                          ? 'over not bowled'
                          : p.actualRuns != null
                            ? `went for ${p.actualRuns}`
                            : 'waiting'}
                      </small>
                    </span>
                    <span className="pick-points">
                      {p.points === 10 && <Check size={15} aria-hidden="true" />}
                      {p.cancelled ? 'Void' : p.points === null ? 'Open' : `+${p.points}`}
                    </span>
                  </li>
                ))}
            </ol>
          ) : (
            <p className="quiet-text">Your first call will show here with its result.</p>
          )}
        </div>
      )}
    </section>
  );
}
