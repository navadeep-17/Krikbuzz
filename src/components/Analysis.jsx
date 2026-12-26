import React, { useMemo, useState } from 'react';
import { analyse, recentForm } from '../../shared/analysis.js';
import { plural, surname } from '../config.js';
import { Notice, Skeleton } from './Bits.jsx';

const W = 640,
  H = 220,
  PAD = { left: 34, right: 14, top: 18, bottom: 26 };
const x = (over) => PAD.left + (over / 20) * (W - PAD.left - PAD.right);
const niceMax = (value, step) => Math.max(step * 2, Math.ceil(value / step) * step);
const yScale = (max) => (value) => H - PAD.bottom - (value / max) * (H - PAD.top - PAD.bottom);
const OVERS = [5, 10, 15, 20];

function Axis({ max, step, y, centred }) {
  return (
    <g className="axis" aria-hidden="true">
      {Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step).map((v) => (
        <g key={v}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
          <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      {OVERS.map((over) => (
        <text key={over} x={x(over - (centred ? 0.5 : 0))} y={H - 8} textAnchor="middle">
          {over}
        </text>
      ))}
    </g>
  );
}

function Figure({ title, note, children, readout, table }) {
  return (
    <figure className="figure">
      <figcaption>
        <h3>{title}</h3>
        <p>{readout || note}</p>
      </figcaption>
      {children}
      {table && (
        <details className="figure-table">
          <summary>View as a table</summary>
          <table className="stats">
            <thead>
              <tr>
                {table.head.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map(([first, ...rest]) => (
                <tr key={first}>
                  <th scope="row">{first}</th>
                  {rest.map((cell, i) => (
                    <td key={i}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </figure>
  );
}

function RunsPerOver({ overs, team }) {
  const [active, setActive] = useState(null);
  const max = niceMax(Math.max(...overs.map((o) => o.runs)), 5);
  const y = yScale(max);
  const over = overs.find((o) => o.over === active);
  const width = x(1) - x(0);
  return (
    <Figure
      title="Runs per over"
      note="Red markers are wickets. Point at an over for its figures."
      readout={
        over &&
        `Over ${over.over}, ${over.bowler}: ${plural(over.runs, 'run')}, ${plural(over.wickets, 'wicket')}${over.complete ? '' : ' so far'}.`
      }
      table={{
        head: ['Over', 'Bowler', 'Runs', 'Wickets', 'Total'],
        rows: overs.map((o) => [
          o.over,
          o.bowler,
          o.runs,
          o.wickets,
          `${o.total}/${o.wicketsTotal}`,
        ]),
      }}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Runs in each of ${overs.length} overs`}
        onPointerLeave={() => setActive(null)}
      >
        <Axis max={max} step={max > 20 ? 10 : 5} y={y} centred />
        {overs.map((o) => {
          const top = y(o.runs),
            left = x(o.over - 1) + 3,
            w = width - 6,
            r = Math.min(4, H - PAD.bottom - top);
          return (
            <g
              key={o.over}
              onPointerEnter={() => setActive(o.over)}
              onPointerDown={() => setActive(o.over)}
            >
              <rect
                x={x(o.over - 1)}
                y={PAD.top}
                width={width}
                height={H - PAD.top - PAD.bottom}
                fill="transparent"
              />
              <path
                className={`fill-${team.code}${active && active !== o.over ? ' faded' : ''}`}
                d={`M${left} ${H - PAD.bottom}V${top + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${H - PAD.bottom}z`}
              />
              {Array.from({ length: o.wickets }, (_, i) => (
                <circle
                  key={i}
                  className="wicket-dot"
                  cx={left + w / 2}
                  cy={top - 8 - i * 11}
                  r="4.500"
                />
              ))}
            </g>
          );
        })}
      </svg>
    </Figure>
  );
}

function Worm({ series }) {
  const [active, setActive] = useState(null);
  const max = niceMax(Math.max(...series.map((s) => s.facts.runs)), 50);
  const y = yScale(max);
  const locate = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * W;
    setActive(
      Math.max(1, Math.min(20, Math.round(((at - PAD.left) / (W - PAD.left - PAD.right)) * 20))),
    );
  };
  const readout =
    active &&
    series
      .map(({ team, facts }) => {
        const over = facts.overs.find((o) => o.over === active);
        return over && `${team.name} ${over.total}/${over.wicketsTotal}`;
      })
      .filter(Boolean)
      .join(', ');
  return (
    <Figure
      title={series.length > 1 ? 'How the innings compare' : 'Total by over'}
      note="Cumulative runs. Dots are wickets."
      readout={readout && `After over ${active}: ${readout}.`}
      table={{
        head: ['Over', ...series.map((s) => s.team.name)],
        rows: series[0].facts.overs
          .concat(series[1]?.facts.overs.slice(series[0].facts.overs.length) || [])
          .map(({ over }) => [
            over,
            ...series.map((s) => {
              const o = s.facts.overs.find((item) => item.over === over);
              return o ? `${o.total}/${o.wicketsTotal}` : '–';
            }),
          ]),
      }}
    >
      {series.length > 1 && (
        <ul className="legend">
          {series.map(({ team }) => (
            <li key={team.code}>
              <span className={`key bg-${team.code}`} /> {team.name}
            </li>
          ))}
        </ul>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Cumulative runs by over"
        onPointerMove={locate}
        onPointerDown={locate}
        onPointerLeave={() => setActive(null)}
      >
        <Axis max={max} step={max > 150 ? 50 : 25} y={y} />
        {active && (
          <line
            className="crosshair"
            x1={x(active)}
            x2={x(active)}
            y1={PAD.top}
            y2={H - PAD.bottom}
          />
        )}
        {series.map(({ team, facts }) => {
          const at = (o) =>
            o.complete
              ? o.over
              : o.over -
                1 +
                o.balls.filter((b) => b.extra !== 'wide' && b.extra !== 'no-ball').length / 6;
          return (
            <g key={team.code}>
              <polyline
                className={`line-${team.code}`}
                points={[
                  `${x(0)},${y(0)}`,
                  ...facts.overs.map((o) => `${x(at(o))},${y(o.total)}`),
                ].join(' ')}
              />
              {facts.fallOfWickets.map((w) => {
                const [whole, part] = w.overs.split('.').map(Number);
                return (
                  <circle
                    key={w.seq}
                    className={`fill-${team.code} ring`}
                    cx={x(whole + part / 6)}
                    cy={y(w.runs)}
                    r="4.500"
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
    </Figure>
  );
}

/** Labelled horizontal bars. The value is always printed, so nothing depends on colour. */
function Bars({ title, note, rows, fill }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Figure title={title} note={note}>
      <ul className="bars">
        {rows.map((row) => (
          <li key={row.key ?? row.label}>
            <span className="bar-label">{row.label}</span>
            <span className="bar-track" aria-hidden="true">
              <span className={fill} style={{ width: `${(row.value / max) * 100}%` }} />
            </span>
            <span className="bar-value">{row.text ?? row.value}</span>
          </li>
        ))}
      </ul>
    </Figure>
  );
}

export function Analysis({ match, innings, first }) {
  const { data, error, retry } = innings;
  const facts = useMemo(() => (data ? analyse(data.deliveries) : null), [data]);
  const firstFacts = useMemo(
    () => (first?.data ? analyse(first.data.deliveries) : null),
    [first?.data],
  );
  if (!facts)
    return error ? (
      <Notice error={error} retry={retry} />
    ) : (
      <Skeleton rows={8} label="Loading analysis" />
    );
  if (!facts.overs.length) return <Notice>Charts appear once the first ball is bowled.</Notice>;
  const s = data.state;
  const team = match.teams[s.batting];
  const recent = recentForm(data.deliveries, 12);
  const overall = facts.legalBalls ? (facts.runs * 6) / facts.legalBalls : 0;
  const series = [{ team, facts }];
  if (firstFacts?.overs.length)
    series.unshift({ team: match.teams[first.data.state.batting], facts: firstFacts });
  const SHOTS = {
    dot: 'Dot balls',
    one: 'Singles',
    two: 'Twos',
    three: 'Threes',
    four: 'Fours',
    six: 'Sixes',
    extras: 'Extras',
  };
  return (
    <div className="analysis">
      <p className="form-guide">
        <strong>Last {plural(recent.legalBalls, 'ball')}</strong> {plural(recent.runs, 'run')} for{' '}
        {plural(recent.wickets, 'wicket')}, going at {recent.rate.toFixed(1)} an over against{' '}
        {overall.toFixed(1)} across the innings.
      </p>
      <RunsPerOver overs={facts.overs} team={team} />
      <Worm series={series} />
      <Bars
        title="Who made the runs"
        note="Runs off the bat, with balls faced."
        fill={`bg-${team.code}`}
        rows={Object.values(s.batters)
          .filter((p) => p.balls)
          .sort((a, b) => b.runs - a.runs)
          .map((p) => ({ label: p.name, value: p.runs, text: `${p.runs} (${p.balls})` }))}
      />
      <Bars
        title="Partnerships"
        note="Runs added for each wicket, extras included."
        fill={`bg-${team.code}`}
        rows={facts.partnerships.map((p) => ({
          key: p.wicket,
          label: Object.keys(p.batters).map(surname).join(' and '),
          value: p.runs,
          text: `${p.runs} (${p.balls})`,
        }))}
      />
      <Bars
        title="How the balls were scored"
        note="Number of deliveries of each kind."
        fill="bg-neutral"
        rows={Object.entries(facts.scoring).map(([key, value]) => ({ label: SHOTS[key], value }))}
      />
    </div>
  );
}
