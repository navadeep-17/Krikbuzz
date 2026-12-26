import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { inningsName, outcomeOf, plural } from '../config.js';
import { FILTERS, useFeed } from '../hooks/useFeed.js';
import { BallChip, Notice, Skeleton } from './Bits.jsx';

const NAMES = { all: 'All balls', wickets: 'Wickets', boundaries: 'Boundaries', extras: 'Extras' };
const EMPTY = {
  all: 'The first ball will appear here as soon as it is bowled.',
  wickets: 'No wickets have fallen in the stored innings yet.',
  boundaries: 'No boundaries yet.',
  extras: 'No extras yet.',
};

export function InningsReport({ report, open = false }) {
  if (!report) return null;
  return (
    <details className="report" open={open}>
      <summary>
        <span>
          <strong>{report.headline || `${inningsName(report.innings)} report`}</strong>
          {report.headline && <span>{inningsName(report.innings)}</span>}
        </span>
      </summary>
      <ul>
        {report.highlights.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="source">
        {report.source === 'ai-assisted'
          ? 'Chosen by AI from recorded facts'
          : 'Written from recorded facts'}
      </p>
    </details>
  );
}

function OverEnd({ ball, entries }) {
  const over = entries.filter((b) => b.innings === ball.innings && b.over === ball.over);
  const whole = over[0]?.label?.endsWith('.1') && over[0].seq > entries[0].seq;
  return (
    <li className="over-end">
      <strong>{ball.inningsComplete ? 'End of the innings' : `End of over ${ball.over}`}</strong>
      <span>
        {whole &&
          `${plural(
            over.reduce((n, b) => n + b.runs, 0),
            'run',
          )} off ${ball.bowler}`}
      </span>
      <span className="over-score">
        {ball.score.runs}/{ball.score.wickets}
      </span>
    </li>
  );
}

export function Commentary({ balls, report, connection }) {
  const [filter, setFilter] = useState('all');
  const [heldAt, setHeldAt] = useState(null);
  const top = useRef(null);
  const latest = balls.at(-1)?.seq || 0;
  const latestRef = useRef(latest);
  latestRef.current = latest;

  // While someone is reading further down, new balls wait behind a button so the text under
  // their eyes never moves.
  useEffect(() => {
    const check = () => {
      const away = top.current && top.current.getBoundingClientRect().top < -160;
      setHeldAt((held) => (away ? (held ?? latestRef.current) : null));
    };
    window.addEventListener('scroll', check, { passive: true });
    return () => window.removeEventListener('scroll', check);
  }, []);
  const { entries, older, busy, more, error } = useFeed(filter, balls, heldAt !== null);
  const shown = heldAt === null ? entries : entries.filter((b) => b.seq <= heldAt);
  const waiting = entries.length - shown.length;
  const jump = () => {
    setHeldAt(null);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    top.current.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  };

  return (
    <div className="commentary">
      <InningsReport report={report} />
      <div className="feed-controls" ref={top} role="group" aria-label="Filter commentary">
        {Object.keys(FILTERS).map((key) => (
          <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {NAMES[key]}
          </button>
        ))}
      </div>
      {waiting > 0 && (
        <button className="new-balls" onClick={jump}>
          <ArrowUp size={16} aria-hidden="true" /> {plural(waiting, 'new ball')}
        </button>
      )}
      {shown.length ? (
        <ol className="feed">
          {[...shown].reverse().map((ball) => {
            const { kind, word } = outcomeOf(ball);
            const newest = ball.seq === latest;
            return (
              <React.Fragment key={ball.seq}>
                {filter === 'all' && (ball.overComplete || ball.inningsComplete) && (
                  <OverEnd ball={ball} entries={shown} />
                )}
                <li className={`feed-entry entry-${kind}${newest ? ' newest' : ''}`}>
                  <span className="ball-no">{ball.label}</span>
                  <BallChip ball={ball} />
                  <div>
                    <p className="who">
                      <strong>{word}</strong>
                      <span>
                        {ball.bowler} to {ball.batter}
                      </span>
                      <span className="after">
                        {ball.score.runs}/{ball.score.wickets}
                      </span>
                    </p>
                    <p>{ball.commentary}</p>
                    {ball.commentarySource === 'ai-assisted' && (
                      <p className="source">AI wording, recorded facts</p>
                    )}
                  </div>
                </li>
              </React.Fragment>
            );
          })}
        </ol>
      ) : busy ? (
        <Skeleton rows={6} label="Loading commentary" />
      ) : (
        !error && <Notice>{EMPTY[filter]}</Notice>
      )}
      {error && <Notice error={error} retry={older} />}
      {shown.length > 0 && more && !error && (
        <button
          className="button quiet load-older"
          onClick={older}
          disabled={busy || connection === 'offline'}
        >
          {busy ? 'Loading…' : 'Load older balls'}
        </button>
      )}
    </div>
  );
}
