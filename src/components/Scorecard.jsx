import React, { useMemo } from 'react';
import { analyse } from '../../shared/analysis.js';
import { overLabel, plural } from '../config.js';
import { Crest, Notice, Skeleton } from './Bits.jsx';
import { InningsReport } from './Commentary.jsx';

const EXTRA_NAMES = { wide: 'wide', noBall: 'no-ball', bye: 'bye', legBye: 'leg bye' };

export function Scorecard({ match, innings, report }) {
  const { data, error, retry } = innings;
  const facts = useMemo(() => (data ? analyse(data.deliveries) : null), [data]);
  // The live state alone is enough for both tables; the delivery log adds the rest.
  const s = data?.state || (innings.live ? match.state : null);
  if (!s)
    return error ? (
      <Notice error={error} retry={retry} />
    ) : (
      <Skeleton rows={8} label="Loading scorecard" />
    );
  const team = match.teams[s.batting],
    fielding = match.teams[1 - s.batting];
  const over = s.wickets >= 10 || s.legalBalls >= 120 || !!s.result;
  const batted = team.players.filter((name) => s.batters[name]);
  const atCrease = over ? [] : [s.striker, s.nonStriker].map((i) => team.players[i]);
  for (const name of atCrease) if (name && !batted.includes(name)) batted.push(name);
  const waiting = team.players.filter((name) => !batted.includes(name));
  const extras = Object.entries(s.extras || {}).filter(([, n]) => n);
  const total = extras.reduce((sum, [, n]) => sum + n, 0);
  const maidens = Object.values(s.bowlers).some((b) => b.maidens !== undefined);

  return (
    <div className="scorecard">
      <h2 className="card-head">
        <Crest code={team.code} size={24} />
        <span>{team.name}</span>
        <span className="card-total">
          {s.runs}/{s.wickets} <small>({overLabel(s.legalBalls)} overs)</small>
        </span>
      </h2>
      {s.result && <p className="card-result">{s.result.text}</p>}
      <div className="table-scroll" tabIndex={0} role="region" aria-label={`${team.name} batting`}>
        <table className="stats">
          <thead>
            <tr>
              <th scope="col">Batter</th>
              <th scope="col">Runs</th>
              <th scope="col">Balls</th>
              <th scope="col">4s</th>
              <th scope="col">6s</th>
              <th scope="col">SR</th>
            </tr>
          </thead>
          <tbody>
            {batted.map((name) => {
              const p = s.batters[name] || { runs: 0, balls: 0, fours: 0, sixes: 0 };
              return (
                <tr key={name}>
                  <th scope="row">
                    {name}
                    <small>{p.out ? p.how || 'out' : 'not out'}</small>
                  </th>
                  <td className="strong">{p.runs}</td>
                  <td>{p.balls}</td>
                  <td>{p.fours}</td>
                  <td>{p.sixes}</td>
                  <td>{p.balls ? ((p.runs * 100) / p.balls).toFixed(1) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">
                <span>Extras</span>
                <small>
                  {extras.length
                    ? extras.map(([key, n]) => plural(n, EXTRA_NAMES[key] || key)).join(', ')
                    : 'none'}
                </small>
              </th>
              <td className="strong">{total}</td>
              <td colSpan={4} />
            </tr>
            <tr>
              <th scope="row">Total</th>
              <td className="strong">{s.runs}</td>
              <td colSpan={4}>
                {plural(s.wickets, 'wicket')}, {overLabel(s.legalBalls)} overs
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {waiting.length > 0 && (
        <p className="yet">
          <strong>{over ? 'Did not bat' : 'Yet to bat'}</strong> {waiting.join(', ')}
        </p>
      )}
      <div
        className="table-scroll"
        tabIndex={0}
        role="region"
        aria-label={`${fielding.name} bowling`}
      >
        <table className="stats">
          <thead>
            <tr>
              <th scope="col">Bowler</th>
              <th scope="col">Overs</th>
              {maidens && <th scope="col">Mdns</th>}
              <th scope="col">Runs</th>
              <th scope="col">Wkts</th>
              <th scope="col">Econ</th>
            </tr>
          </thead>
          <tbody>
            {Object.values(s.bowlers).map((b) => (
              <tr key={b.name}>
                <th scope="row">{b.name}</th>
                <td>{overLabel(b.legalBalls)}</td>
                {maidens && <td>{b.maidens || 0}</td>}
                <td>{b.runs}</td>
                <td className="strong">{b.wickets}</td>
                <td>{b.legalBalls ? ((b.runs * 6) / b.legalBalls).toFixed(2) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!facts ? (
        error ? (
          <Notice error={error} retry={retry} />
        ) : (
          <Skeleton rows={3} label="Loading fall of wickets" />
        )
      ) : (
        <div className="card-pair">
          <section>
            <h3>Fall of wickets</h3>
            {facts.fallOfWickets.length ? (
              <ol className="falls">
                {facts.fallOfWickets.map((w) => (
                  <li key={w.seq}>
                    <strong>
                      {w.runs}/{w.wicket}
                    </strong>
                    <span>{w.batter}</span>
                    <span>{w.overs}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="quiet-text">No wickets have fallen.</p>
            )}
          </section>
          <section>
            <h3>Partnerships</h3>
            <ol className="falls">
              {facts.partnerships.map((p) => (
                <li key={p.wicket}>
                  <strong>{p.runs}</strong>
                  <span>
                    {Object.entries(p.batters)
                      .map(([name, runs]) => `${name.split(' ').at(-1)} ${runs}`)
                      .join(', ')}
                  </span>
                  <span>
                    {plural(p.balls, 'ball')}
                    {p.unbroken && !over ? ', unbroken' : ''}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
      <InningsReport report={report} open />
    </div>
  );
}
