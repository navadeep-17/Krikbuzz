import React from 'react';

import { Trophy } from 'lucide-react';

import { ResourceNotice } from './ResourceNotice.jsx';
export function Leaderboard({ rows, user, error, loading, retry }) {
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
