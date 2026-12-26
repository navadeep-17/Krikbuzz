import React from 'react';
import { clock, outcomeOf, overLabel, plural } from '../config.js';
import { BallChip, Crest } from './Bits.jsx';

export const STATUS = {
  live: 'Live updates',
  connecting: 'Connecting…',
  syncing: 'Catching up…',
  offline: 'Offline · saved score',
  reconnecting: 'Reconnecting…',
};
export function Connection({ connection }) {
  return (
    <span className={`connection is-${connection}`}>
      <span className="lamp" aria-hidden="true" />
      <span>{STATUS[connection]}</span>
    </span>
  );
}

/** One painted number plate per digit. Only the plate whose digit changed drops into place. */
function Plates({ value, slots }) {
  const digits = String(value).padStart(slots, ' ').split('');
  return (
    <span className="plates" aria-hidden="true">
      {digits.map((digit, index) => (
        <span className="plate" key={index}>
          <span key={digit}>{digit}</span>
        </span>
      ))}
    </span>
  );
}

export function situation(match) {
  const s = match.state;
  const batting = match.teams[s.batting];
  if (s.result) return s.result.text;
  if (s.required?.runs > 0)
    return `${batting.name} need ${plural(s.required.runs, 'run')} from ${plural(s.required.balls, 'ball')}`;
  if (s.wickets >= 10 || s.legalBalls >= 120)
    return `${batting.name} finish on ${s.runs}. ${match.teams[1 - s.batting].name} will need ${s.runs + 1} to win`;
  return s.leg === 1 ? `${batting.name} are batting first` : `${batting.name} are batting`;
}

function Batter({ name, s, onStrike }) {
  const p = s.batters[name] || { runs: 0, balls: 0, fours: 0, sixes: 0 };
  return (
    <tr>
      <th scope="row">
        <span className={onStrike ? 'strike' : 'strike off'} aria-hidden="true" />
        {name}
        {onStrike && <span className="sr-only"> (on strike)</span>}
        {p.out && <span className="board-dim"> out</span>}
      </th>
      <td className="strong">{p.runs}</td>
      <td>{p.balls}</td>
      <td className="wide-only">{p.fours}</td>
      <td className="wide-only">{p.sixes}</td>
      <td>{p.balls ? ((p.runs * 100) / p.balls).toFixed(0) : '–'}</td>
    </tr>
  );
}

export function Scoreboard({ match, balls, connection, savedAt }) {
  const s = match.state;
  const team = match.teams[s.batting],
    other = match.teams[1 - s.batting];
  const last = balls.at(-1);
  const finished = s.wickets >= 10 || s.legalBalls >= 120 || !!s.result;
  const over = balls.filter((b) => b.innings === s.innings && b.over === last?.over);
  const bowler = last && last.innings === s.innings ? s.bowlers[last.bowler] : null;
  const order = team.players;
  const pair = finished
    ? []
    : [order[s.striker], order[s.nonStriker]]
        .filter(Boolean)
        .sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const rate = s.legalBalls ? ((s.runs * 6) / s.legalBalls).toFixed(2) : '0.00';
  const extras = Object.values(s.extras || {}).reduce((sum, n) => sum + n, 0);
  const outcome = last && outcomeOf(last);
  const facts = [
    ['Run rate', rate],
    s.required && !finished && ['Required', s.required.balls ? s.required.rate.toFixed(2) : '–'],
    s.target && ['Target', s.target],
    s.partnership && !finished && ['Partnership', `${s.partnership.runs} (${s.partnership.balls})`],
    s.lastOver && ['Last over', plural(s.lastOver.runs, 'run')],
    ['In extras', extras],
  ].filter(Boolean);

  return (
    <section
      className="board"
      id="live-score"
      tabIndex={-1}
      aria-label="Live scoreboard"
      data-outcome={connection === 'live' ? outcome?.kind : undefined}
    >
      <div className="board-top">
        <p className="fixture">
          <strong>India v Australia</strong>
          <span>
            {match.format} match {s.matchNo || Math.ceil(s.innings / 2)}, simulated
          </span>
          <span className="wide-only">{match.venue}</span>
        </p>
        <Connection connection={connection} />
      </div>
      <div className="board-main">
        <div className="tally">
          <h1>
            <Crest code={team.code} size={30} />
            <span>{team.name}</span>
            <span className="board-dim innings-tag">
              {(s.leg || (s.innings % 2 ? 1 : 2)) === 1 ? '1st innings' : '2nd innings'}
            </span>
          </h1>
          <p className="score">
            <span className="sr-only">
              {s.runs} for {s.wickets} after {overLabel(s.legalBalls)} overs
            </span>
            <Plates value={s.runs} slots={3} />
            <span className="for" aria-hidden="true">
              for
            </span>
            <Plates value={s.wickets} slots={s.wickets >= 10 ? 2 : 1} />
            <span className="overs" aria-hidden="true">
              <strong>{overLabel(s.legalBalls)}</strong>
              <span>of 20 overs</span>
            </span>
          </p>
          <p className="situation">{situation(match)}</p>
        </div>
        <div className="crease">
          {pair.length ? (
            <table>
              <caption className="sr-only">Batters at the crease</caption>
              <thead>
                <tr>
                  <th scope="col">Batting</th>
                  <th scope="col">Runs</th>
                  <th scope="col">Balls</th>
                  <th scope="col" className="wide-only">
                    4s
                  </th>
                  <th scope="col" className="wide-only">
                    6s
                  </th>
                  <th scope="col">SR</th>
                </tr>
              </thead>
              <tbody>
                {pair.map((name) => (
                  <Batter key={name} name={name} s={s} onStrike={name === order[s.striker]} />
                ))}
              </tbody>
            </table>
          ) : (
            <p className="innings-over">
              {s.result ? 'The next match starts in a moment.' : `${other.name} are about to bat.`}
            </p>
          )}
          <dl className="crease-notes">
            <div>
              <dt>Bowling</dt>
              <dd>
                {bowler ? (
                  <>
                    <strong>{bowler.name}</strong> {bowler.wickets}/{bowler.runs} in{' '}
                    {overLabel(bowler.legalBalls)}
                  </>
                ) : (
                  'Next over to come'
                )}
              </dd>
            </div>
            <div>
              <dt>Last wicket</dt>
              <dd>
                {s.lastWicket ? (
                  <>
                    {s.lastWicket.name} {s.lastWicket.runs} ({s.lastWicket.balls}), at{' '}
                    {s.lastWicket.score}
                  </>
                ) : s.wickets ? (
                  'Not recorded'
                ) : (
                  'None yet'
                )}
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <div className="board-over">
        <h2>{last ? `Over ${last.over}` : 'First over'}</h2>
        <ol aria-label="Balls this over">
          {over.map((ball) => (
            <li key={ball.seq}>
              <BallChip ball={ball} />
            </li>
          ))}
        </ol>
        <p className="latest-line">{last?.commentary || 'Waiting for the first ball.'}</p>
      </div>
      <dl className="facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {connection !== 'live' && savedAt && (
        <p className="board-stale" role="status">
          {connection === 'offline'
            ? `You are offline. This score was saved at ${clock(savedAt)}.`
            : `Last updated at ${clock(savedAt)}. Missed balls will replay in order.`}
        </p>
      )}
    </section>
  );
}

/** The score, always in reach on phones while another section is open. */
export function MiniScore({ match, connection, onOpen }) {
  const s = match.state;
  const team = match.teams[s.batting];
  return (
    <button className="mini-score" onClick={onOpen} aria-label="Back to the scoreboard">
      <Crest code={team.code} size={20} />
      <strong>
        {s.runs}/{s.wickets}
      </strong>
      <span>{overLabel(s.legalBalls)} overs</span>
      <span className="mini-situation">
        {connection === 'live'
          ? situation(match)
          : connection === 'offline'
            ? 'You are offline'
            : STATUS[connection]}
      </span>
    </button>
  );
}
