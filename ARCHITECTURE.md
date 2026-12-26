# Architecture

One rule explains most of the design: **PostgreSQL holds the truth, and everything else is allowed to fail.** Redis makes delivery fast, the AI makes the words better, the browser cache makes offline work. Losing any of them costs speed or polish, never a ball.

## System

```mermaid
flowchart LR
    F[Browser: React, service worker] -->|HTTP| A[Node process]
    A -->|WebSocket| F
    F -.->|or| B[Another Node process]
    A <-->|row lock, balls, picks, jobs| P[(PostgreSQL)]
    B <-->|same| P
    A <-->|pub/sub, limits| R[(Redis)]
    B <-->|same| R
    A -->|query plans, moderation, wording| L[Gemini or compatible]
    A -->|encrypted wicket alerts| W[Browser push services]
```

Each process serves the client, API and socket, runs the simulator timer, and runs the AI and push workers. There is no leader.

## Data model

| Table                               | Key                                   | Holds                                                 |
| ----------------------------------- | ------------------------------------- | ----------------------------------------------------- |
| `matches`                           | `id`                                  | Current `seq`, score state, `next_ball_at`            |
| `balls`                             | `(match_id, seq)`                     | Every delivery with the full score after it           |
| `predictions`                       | unique `(match, user, innings, over)` | Bucket, points, actual runs, `cancelled`              |
| `chat`, `users`, `sessions`         | `id`, `id`, token digest              | Messages, accounts, revocable logins                  |
| `summaries`                         | `(match_id, innings)`                 | Headline and exactly three highlights                 |
| `ai_jobs`                           | `(match_id, seq, kind)`               | Durable work with lease, owner and attempts           |
| `commentary_templates`              | situation and text                    | AI-written wording, reused across balls and restarts  |
| `push_subscriptions`, `push_events` | endpoint; `(match_id, seq)`           | Who wants alerts, and which wickets have been claimed |
| `app_settings`                      | `key`                                 | Generated VAPID keys                                  |

Schema changes are numbered files in `server/migrations`, applied once under an advisory lock. The first is the original schema unchanged, so existing databases upgrade in place and keep all their data.

Innings numbers rise forever. Odd is a first innings, even is the chase, and the match number is `ceil(innings / 2)`. That keeps predictions unique for the life of the demo without a new column.

## Bowling a ball

One transaction: lock the match row, check `next_ball_at` against the database clock, work out the next state, insert the ball, settle or void predictions if the over or innings ended, queue AI and push work, commit. Then broadcast.

Every process runs the timer. Only one can hold the row lock, and the next sees the deadline has moved. So two processes cannot bowl twice, and if one dies the other carries on at the next tick. The interval is capped at 2.9 seconds to leave room for jitter inside the three-second requirement.

If a process dies between commit and broadcast, the ball is in the log and the recovery poll below finds it.

## Realtime and reconnection

```mermaid
sequenceDiagram
    participant C as Browser (cursor 120)
    participant H as Hub
    participant P as PostgreSQL
    participant R as Redis
    C->>H: /ws?since=120
    H-->>C: connected, latestSeq 180
    H->>P: balls after 120, in batches
    Note over H: Ball 181 arrives: mark socket dirty, do not send
    P-->>H: 121…180
    H-->>C: 121…180, marked replay
    H->>P: dirty, so read again after 180
    H-->>C: 181
    H-->>C: replay_complete
    R->>H: ball 182
    H-->>C: 182, exactly cursor + 1, sent directly
```

Each socket has a cursor and at most one pump reading the log. A live ball is sent directly only when it is exactly `cursor + 1`. Older ones are dropped, and anything else marks the socket dirty so the pump reads the log. No path can skip, repeat or reorder a ball.

- **Slow clients:** the pump waits for the socket to drain, so a long replay is paced instead of cut off.
- **Lost notifications:** every 500 ms the hub compares sockets with the stored sequence and restarts the pump for any that are behind. This is what covers a Redis outage.
- **Client:** it applies only `cursor + 1`. A gap makes it reconnect from the cursor. Backoff has full jitter, silence for 12 seconds counts as a dead connection, and the cursor is saved so a reload resumes too.
- **Redis returns:** `resync` tells clients to refetch chat and standings, which are not in the ball log.

## Predictions

```mermaid
stateDiagram-v2
    [*] --> Open: previous over starts
    Open --> Picked: insert under the match lock
    Picked --> Settled: over ends, 10 / 3 / 0
    Picked --> Void: innings ends first
    Open --> Closed: first ball of the over, extras included
```

A pick takes the same row lock as a ball, so it lands wholly before or wholly after the ball that closes the over. The unique constraint settles two picks racing each other. `shared/predictions.js` works out the open over for the server, the simulator and the browser alike.

Points are never stored as a running total. The leaderboard sums settled picks, cached for a second, and is sent inside the end-of-over event so a crowd does not all refetch it at once. Order is points, exact calls, then fewer settled picks; equal fans share a rank.

## AI

The model is never trusted with a fact.

| Feature        | Model produces                                 | Code guarantees                                                                  | If the model is down                     |
| -------------- | ---------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------- |
| Commentary     | Sentences with placeholders such as `{batter}` | Digits, names, shots and claims outside the brief are rejected; code fills facts | Our own templates, labelled              |
| Ask            | A plan: intent, player, innings, over          | The plan may use only what the question contains; code runs the query            | A deterministic parser handles most      |
| Moderation     | Allow or deny, with a category                 | Local screen first; only an explicit allow is posted                             | Nothing is posted (503)                  |
| Innings report | Three numbers choosing from computed facts     | Exactly three different facts                                                    | The three strongest facts by our ranking |

**Commentary** ships inside the ball event, so nobody waits for a model. The model writes eight lines at a time for each situation (four through a zone, wicket caught, and so on); valid lines are stored and reused. Wickets and innings endings get their own request afterwards and patch the ball.

**Ask** tries the parser first. For informal wording, a model proposal must match a supported cricket expression in full, including its intent and parameters. `guardPlan` drops any plan that adds a player, over or number the fan did not write, or a question about the future or another match. The answer is computed from one snapshot and carries its `asOfSeq`. No SQL is ever generated.

**Budget:** interactive and background work have separate circuit breakers. Commentary may use at most 70% of the daily limit, so it can never starve moderation. Jobs are leased with `SKIP LOCKED`, retried with backoff and given up after five attempts.

## Wicket alerts

The alert is queued in the ball's transaction. A worker claims it before sending, so a crash can lose an alert but never repeat one; the notification tag also replaces duplicates on the device. Endpoints must belong to a known browser push service, which stops the server being pointed at internal addresses. Expired endpoints are deleted.

## Failure recovery

| Failure         | What fans notice                                                                          | Tested by                        |
| --------------- | ----------------------------------------------------------------------------------------- | -------------------------------- |
| Process killed  | A reconnect, then the missed balls                                                        | `cluster.test.js`                |
| Redis down      | Nothing on the score. Chat on another replica arrives after recovery. Limits become local | `cluster.test.js`                |
| PostgreSQL down | Score pauses, `/api/health` is 503, play resumes at the next sequence                     | `cluster.test.js`                |
| AI down         | Plain commentary, Ask still works for common questions, chat closed, signup open          | `ai.test.js`, `platform.test.js` |
| Phone offline   | Saved score with its time, then replay                                                    | `match.spec.js`                  |

If the name check is unavailable at signup, the account works but shows as "Cricket fan" until the name is approved at a later sign-in.

## Security

Passwords use scrypt (N=32768) through a short queue, and older hashes upgrade at login. Tokens are 256-bit and stored as digests. There is a per-account login limit as well as a per-address one. The content policy allows no inline script or style. SQL is parameterised, bodies are capped at 8 KB, and the socket is read-only. Details and gaps are in [docs/SECURITY.md](docs/SECURITY.md).

## Scaling

Measured: 600 sockets on one laptop process, every ball to every fan, 28 ms at worst. That says nothing about the internet or about 100,000 fans.

What gives first, in order:

1. **Outgoing bandwidth.** Each ball carries the whole score, about 2.4 KB. For 100,000 fans at one ball per 2.5 seconds that is roughly 100 MB a second. Send a delta and enable compression.
2. **Sockets per process.** Capped at 10,000. Run more hub processes behind a connection-aware balancer, and separate them from the simulator.
3. **Reconnect storms.** Identical cursors already share one database read. Next, keep recent balls in Redis Streams or memory.
4. **The leaderboard**, which aggregates all picks. Move to an incrementally updated table.

At a million fans, publish balls to a broadcast network or CDN at the edge and keep this service as the source of truth and replay.

## Trade-offs

- **Full score in every ball:** simple replay and answers as of any ball, at about 2.1 KB of storage each.
- **Polling twice a second:** a small constant cost for never depending on Redis for correctness.
- **Placeholders over free prose:** less colourful commentary that cannot be wrong.
- **At-most-once alerts:** a missed buzz is better than a repeated one.
- **Unpaged `since`:** the contract asks for every ball, so the response is streamed instead. The interface uses bounded pages.

## Details worth knowing

- **Very old cursors.** The server always replays everything after `since`. The browser processes every contiguous event in batches, retaining the most recent 60 deliveries for display. Older commentary loads on demand.
- **Bursts of AI work.** Chat, name and question checks wait up to 5 seconds for one of `AI_MAX_CONCURRENT` slots (at most 200 waiting per process). Background commentary uses at most half the slots and never joins that line.
- **Named teams and players.** Ask reads the innings in which that side batted or bowled. If the wording is familiar but its meaning is not supported, such as "most sixes" or "top scorer of the match", it refuses rather than answering a different question.
