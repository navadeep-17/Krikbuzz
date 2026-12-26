import React from 'react';
import { Trophy } from 'lucide-react';
import { plural } from '../config.js';
import { Notice, Skeleton } from './Bits.jsx';

function Row({ row, mine, place }) {
  return (
    <tr className={`${mine ? 'mine' : ''} ${place ? `place-${place}` : ''}`}>
      <td className="rank">{row.rank}</td>
      <th scope="row">
        {row.name}
        {mine && <small>you</small>}
      </th>
      <td className="strong">{row.points}</td>
      <td>{row.correct}</td>
      <td className="wide-only">{row.settled}</td>
      <td>{row.accuracy === null ? '–' : `${row.accuracy}%`}</td>
    </tr>
  );
}

export function Leaderboard({ board, user, standing, players, onPredict }) {
  const { rows, error, loading, retry } = board;
  if (!rows.length) {
    if (error) return <Notice error={error} retry={retry} />;
    if (loading) return <Skeleton rows={6} label="Loading leaderboard" />;
    return (
      <div className="empty">
        <Trophy size={26} aria-hidden="true" />
        <h2>No one has called an over yet</h2>
        <p>Predict the next over and yours is the first name on the board.</p>
        <button className="button" onClick={onPredict}>
          Predict an over
        </button>
      </div>
    );
  }
  const visible = user && rows.some((r) => r.id === user.id);
  return (
    <div className="leaderboard">
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Fan leaderboard">
        <table className="stats ranks">
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Fan</th>
              <th scope="col">Points</th>
              <th scope="col">Exact</th>
              <th scope="col" className="wide-only">
                Settled
              </th>
              <th scope="col">Accuracy</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <Row key={row.id} row={row} mine={row.id === user?.id} place={i < 3 && i + 1} />
            ))}
          </tbody>
          {user && standing && !visible && (
            <tfoot>
              <Row row={standing} mine />
            </tfoot>
          )}
        </table>
      </div>
      <p className="quiet-text">
        {players > rows.length
          ? `Showing the top ${rows.length} of ${plural(players, 'fan')}. `
          : ''}
        Ranked by points, then exact calls, then fewer settled picks. Fans level on all three share
        a rank.
      </p>
      {error && <Notice error={error} retry={retry} />}
    </div>
  );
}
