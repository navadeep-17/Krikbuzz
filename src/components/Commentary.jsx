import React, { useState } from 'react';

import { ChevronDown, Sparkles, ShieldCheck, Activity } from 'lucide-react';

import { BallChip } from './BallChip.jsx';
export function Commentary({ balls, match }) {
  const s = match.state;
  const over = balls.at(-1)?.over || 1;
  const current = balls.filter((b) => b.innings === s.innings && b.over === over);
  const [filter, setFilter] = useState('all');
  const visible = [...balls]
    .reverse()
    .filter((b) => filter === 'all' || (filter === 'wickets' ? b.wicket : b.runs >= 4 && !b.extra));
  return (
    <div className="commentary">
      <div className="feed-title">
        <h2>The match, as it happens</h2>
        <div className="filter-control">
          <label className="sr-only" htmlFor="feed-filter">
            Filter commentary
          </label>
          <select id="feed-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All balls</option>
            <option value="boundaries">Boundaries</option>
            <option value="wickets">Wickets</option>
          </select>
          <ChevronDown size={12} />
        </div>
      </div>
      <div className="over-summary">
        <div>
          <span className="over-summary-label">OVER {over}</span>
          <strong>{balls.at(-1)?.completedOverRuns ?? s.overRuns} runs</strong>
        </div>
        <div className="over-balls">
          {current.map((b) => (
            <BallChip key={b.seq} ball={b} small />
          ))}
        </div>
        <span className="over-summary-score">
          {s.runs}/{s.wickets}
        </span>
      </div>
      <div className="feed-entries">
        {visible.length ? (
          visible.map((b, i) => (
            <article className={`feed-entry ${i === 0 ? 'latest' : ''}`} key={b.seq}>
              <div className="delivery-time">
                <strong>{b.label}</strong>
                <span>INN {b.innings}</span>
              </div>
              <BallChip ball={b} />
              <div className="delivery-copy">
                <div className="delivery-head">
                  <strong>
                    {b.wicket
                      ? 'WICKET!'
                      : b.extra
                        ? `${b.extra === 'wide' ? 'Wide' : 'No ball'}`
                        : b.runs === 6
                          ? 'SIX!'
                          : b.runs === 4
                            ? 'FOUR!'
                            : b.runs === 0
                              ? 'Dot ball'
                              : `${b.runs} ${b.runs === 1 ? 'run' : 'runs'}`}
                  </strong>
                  {i === 0 && filter === 'all' && <span className="new-label">LATEST</span>}
                  <span className="delivery-score">
                    {b.state.runs}/{b.state.wickets}
                  </span>
                </div>
                <p>{b.commentary}</p>
                <span className="commentary-source">
                  {b.commentarySource === 'ai-assisted' ? (
                    <>
                      <Sparkles size={10} /> AI-assisted commentary
                    </>
                  ) : (
                    <>
                      <Activity size={10} /> Ball data commentary
                    </>
                  )}
                </span>
              </div>
            </article>
          ))
        ) : (
          <div className="empty-state">
            <Activity size={26} />
            <h3>
              {filter === 'all' ? 'The next chapter is on its way' : 'No matching deliveries yet'}
            </h3>
            <p>
              {filter === 'all' ? 'The first ball will appear here.' : 'Try viewing all balls.'}
            </p>
          </div>
        )}
      </div>
      <div className="feed-footnote">
        <ShieldCheck size={12} /> Commentary grounded in each delivery. No made-up stats.
      </div>
    </div>
  );
}
