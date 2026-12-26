import React from 'react';
import { outcomeOf } from '../config.js';

const CRESTS = {
  IND: { field: '#1f63c4', band: '#f0913a', ink: '#ffffff' },
  AUS: { field: '#e3a82b', band: '#0f6b45', ink: '#14261d' },
};
/** Original marks drawn for this project; not the emblem of any cricket board. */
export function Crest({ code, size = 28 }) {
  const c = CRESTS[code] || CRESTS.IND;
  return (
    <svg className="crest" width={size} height={size * 1.15} viewBox="0 0 40 46" aria-hidden="true">
      <path d="M3 3h34v22c0 9-7 14.500-17 18.500C10 39.500 3 34 3 25z" fill={c.field} />
      <path d="M3 29.500 37 15v7.500L5.600 35.800C4 33.600 3 31.600 3 29.500z" fill={c.band} />
      <text x="20" y="16" textAnchor="middle" fill={c.ink} className="crest-code">
        {code}
      </text>
    </svg>
  );
}

export function BallChip({ ball, large = false }) {
  const { kind, word, chip } = outcomeOf(ball);
  return (
    <span className={`chip chip-${kind}${large ? ' chip-large' : ''}`}>
      <span aria-hidden="true">{chip}</span>
      <span className="sr-only">{word}</span>
    </span>
  );
}

export function Notice({ error, retry, children }) {
  return (
    <div className="notice" role={error ? 'status' : undefined}>
      <p>{error || children}</p>
      {retry && (
        <button className="button quiet" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Skeleton({ rows = 4, label = 'Loading' }) {
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} aria-hidden="true" />
      ))}
    </div>
  );
}

/** Arrow-key tablist shared by the match views and the side rail. */
export function Tabs({ label, items, value, onChange, prefix, panel }) {
  const move = (event) => {
    const keys = items.map(([key]) => key);
    const index = keys.indexOf(value);
    const next = {
      ArrowRight: keys[(index + 1) % keys.length],
      ArrowLeft: keys[(index + keys.length - 1) % keys.length],
      Home: keys[0],
      End: keys.at(-1),
    }[event.key];
    if (!next) return;
    event.preventDefault();
    onChange(next);
    document.getElementById(`${prefix}-${next}`)?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={move}>
      {items.map(([key, name]) => (
        <button
          key={key}
          id={`${prefix}-${key}`}
          role="tab"
          aria-selected={value === key}
          aria-controls={typeof panel === 'function' ? panel(key) : panel}
          tabIndex={value === key ? 0 : -1}
          onClick={() => onChange(key)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
