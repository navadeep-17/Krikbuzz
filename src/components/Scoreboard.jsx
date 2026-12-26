import React from 'react';

import { BallChip } from './BallChip.jsx';
export function Scoreboard({ match, balls, connection }) {
  const s = match.state,
    team = match.teams[s.batting],
    other = match.teams[1 - s.batting];
  const current = balls
    .filter((b) => b.innings === s.innings && b.over === (balls.at(-1)?.over || 1))
    .slice(-8);
  const active = [s.striker, s.nonStriker]
    .map((index) => team.players[index])
    .filter(Boolean)
    .map((name) => s.batters[name] || { name, runs: 0, balls: 0 });
  const bowler = balls.at(-1)?.bowler;
  return (
    <section tabIndex={-1} className="scoreboard" id="live-score" aria-label="Live scoreboard">
      <span className="sr-only" role="status" aria-atomic="true">
        {connection === 'live' &&
          `${team.name}, ${s.runs} for ${s.wickets} after ${s.overs} overs.`}
      </span>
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
