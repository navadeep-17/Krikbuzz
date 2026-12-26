import React from 'react';
import { inningsName } from '../config.js';

export function InningsPicker({ current, value, onChange, id }) {
  const options = Array.from({ length: Math.min(6, current) }, (_, i) => current - i);
  return (
    <div className="innings-picker">
      <label htmlFor={id}>Innings</label>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((n) => (
          <option key={n} value={n}>
            {inningsName(n)}
            {n === current ? ' (now)' : ''}
          </option>
        ))}
      </select>
    </div>
  );
}
