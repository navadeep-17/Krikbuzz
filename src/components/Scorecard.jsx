import React from 'react';

import { overLabel } from '../config.js';
export function Scorecard({ match }) {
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
