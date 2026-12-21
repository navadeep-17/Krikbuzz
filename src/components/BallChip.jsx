import React from 'react';

export function BallChip({ ball, small = false }) {
  const label = ball.wicket ? 'W' : ball.extra ? (ball.extra === 'wide' ? 'wd' : 'nb') : ball.runs;
  return (
    <span
      className={`ball-chip ${small ? 'small' : ''} ${ball.wicket ? 'wicket' : ball.runs >= 4 ? 'boundary' : ball.extra ? 'extra' : ''}`}
      title={`${ball.label}: ${ball.commentary}`}
    >
      {label}
    </span>
  );
}
