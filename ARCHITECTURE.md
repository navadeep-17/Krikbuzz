# Architecture

## System layout

```mermaid
flowchart TD
    F[React mobile web client / offline shell]
    A[Node HTTP API + WebSocket hub]
    B[Second Node replica, optional]
    P[(PostgreSQL: durable source of truth)]
    R[(Redis: pub/sub + request limits)]
    S[Timer on each replica]
    W[Leased AI job workers in each app replica]
    L[AI provider adapter: Gemini / Groq / compatible]
    F -->|Bearer-authenticated writes + public reads| A
    A -->|Ordered delivery stream + commentary patches| F
    F -.->|Load balanced sockets| B
    A <-->|Transactions + replay| P
    B <-->|Transactions + replay| P
    A <-->|Live notifications| R
    B <-->|Live notifications| R
    S -->|Row lock + persisted next_ball_at| P
    P <-->|Persisted jobs / SKIP LOCKED claims| W
    W -->|Async commentary and summary| L
    A -->|Bounded intent and moderation calls| L
```

One Docker image serves the compiled frontend, API and WebSocket endpoint, keeping everything on a single origin. PostgreSQL and Redis run as separate services. Every application replica has a timer; a locked match row and the persisted next-delivery deadline determine which timer may produce the next ball. There is no per-replica simulator ownership that could create duplicate deliveries. A replica crash does not leave a simulator leader lease that must expire. An atomic bootstrap flag ensures concurrent starts seed the demo only once.

## Data model

| Table         | Key / fields                                                       | Purpose                                                                                      |
| ------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `users`       | `id`, unique `email`, `name`, salted password hash, checked `role` | Accounts and server-authoritative roles                                                      |
| `sessions`    | digest of random bearer token, `user_id`, expiry                   | Revocable, 7-day login sessions; no raw tokens in DB                                         |
| `matches`     | `id`, `seq`, JSONB score state, `next_ball_at`                     | Authoritative match snapshot and simulator coordination                                      |
| `balls`       | composite `(match_id,seq)`, innings, over, JSONB payload           | Immutable delivery identity and replayable score snapshots; commentary fields may be patched |
| `predictions` | `id`, match/user/innings/over, bucket, actual, points              | Unique `(match,user,innings,over)` prevents duplicate picks                                  |
| `chat`        | `id`, match/user, text, timestamp                                  | Moderated messages, history, indexed sliding rate checks                                     |
| `summaries`   | `(match_id,innings)`, JSONB summary                                | Three persisted highlights per completed innings                                             |

`ai_jobs` stores `(match_id,seq,kind)`, status, attempt count, availability, lease expiry and owner. Jobs reference stored balls and are inserted in the same transaction, with indexed ready-job lookup. Predictions also store `cancelled` and `actual_runs`; the match row holds a one-time bootstrap claim.

All queries use bound parameters. Schema creation runs in a transaction guarded by a PostgreSQL advisory lock so concurrent replica starts do not race migrations. Future schema evolution should use explicit versioned migrations before changes are deployed to a populated database.

The state holds total runs, wickets, legal deliveries, striker/non-striker indices, batter totals, bowler figures and current-over runs. Only legal deliveries increment legal-ball counts; `overs = floor(n/6) + '.' + n%6`, and `runRate = runs * 6 / n`. A wide/no-ball contributes an extra run and a delivery event with a new sequence, without consuming a legal ball. The deliberately limited simulator generates wides/no-balls only as one-run extras with no bat runs or wickets; it does not claim a complete cricket scoring rules engine (e.g. byes, run-outs, free-hit dismissals, DLS). Its generated outcomes have internally consistent scores.

The demo alternates batting teams after 120 legal balls or 10 wickets, increments `innings`, and retains the per-match sequence. These are continuing exhibition innings, not independent scored games with chase targets or declared winners. Seed deliveries are simulated historical events, not fabricated fan chat, users or leaderboard results.

## Delivery transaction

1. Lock the match row with `SELECT ... FOR UPDATE`.
2. For timer-driven calls, verify `next_ball_at` has passed. Admin calls explicitly advance one delivery.
3. Start a new innings if the previous one ended, derive the next legal score state, and assign `seq + 1`.
4. Insert the delivery and update the authoritative snapshot/deadline in one transaction.
5. If an over ended, settle matching unscored predictions inside that transaction.
6. Insert durable AI jobs and, on innings completion, an immediate factual summary; cancel picks for unplayed overs. Commit, then broadcast locally and notify Redis without waiting for a Redis acknowledgment.
7. Independently claim queued AI work with expiring leases, request bounded commentary/summary decisions, and transactionally patch the stored result plus job status. Publish patches after commit.

A failed transaction broadcasts nothing. A process that dies after commit but before publish leaves a valid ball in PostgreSQL. Hub polling discovers it. Slow or broken AI never appears on the critical score path. PostgreSQL outages stop progression rather than inventing unpersisted deliveries; the health route returns 503.

## Reconnection and ordering

The client stores the latest applied ball sequence and reconnects to `/ws?matchId=demo&since=N`. On first load, an optional `recent=1` query returns the last 60 deliveries at or before the match snapshot sequence. This avoids a second, potentially unbounded HTTP replay request on startup. The browser saves the score and compact feed together for offline reload. After repeated connection failures it checks the server sequence again. Only a lower server sequence replaces the saved cursor, allowing recovery after a database reset. A valid saved cursor always resumes contiguous replay.

Each socket has a cursor and a single replay pump. Replay queries `(match_id, seq > cursor)` in ascending batches of 500. While that pump is active, incoming live notifications mark it dirty instead of sending balls around it. The pump keeps draining the database until caught up. Identical concurrent replay cursors share one database batch read and serialization. Live messages are serialized once per fan-out. When idle, the hub sends a live ball directly only when its sequence is exactly `cursor + 1`. Older/duplicate events are ignored; a future sequence triggers replay. This means live notifications can never jump ahead of a missed delivery.

The transition out of the replay pump happens synchronously without an intervening await after its final dirty check, so there is no asynchronous subscribe/replay gap. Every committed ball discovered during or after replay is either in the current query result, triggers a dirty pass, or is found by recovery polling.

Redis pub/sub is an acceleration path rather than the durable event log. A 500 ms PostgreSQL recovery poll checks active sockets against persisted match cursors and repairs missed notifications. Pub/sub events carry an origin identifier to avoid repeating local broadcasts. Socket buffers over 1 MiB are closed with 1013 so a slow client reconnects and replays rather than consuming unlimited process memory. Ping/pong heartbeats remove dead sockets. The server permits at most 10,000 sockets per instance and rejects invalid/forward cursors.

A `replay_complete` control message moves the client from “Catching up” to “Live”; replayed deliveries are labeled so they do not trigger old wicket notifications. Online/offline listeners, jittered reconnect backoff and a stalled-stream watchdog drive recovery. The client advances its cursor only on a new contiguous `ball`; commentary, chat and invalidations do not advance it. The UI keeps the most recent 60 deliveries for memory control; the HTTP endpoint and server replay retain the complete ball history. On a reconnect the client refreshes persisted chat history and leaderboard/prediction state.

## Prediction locking and scoring

A prediction takes the same match-row lock as a simulator tick. If the first ball wins the lock, the prediction sees the persisted delivery and receives 409. If the prediction wins, it commits before that delivery. The unique constraint prevents two concurrent submissions by the same fan.

The lock is about **any delivery**, including extras; legal-ball counts alone cannot tell whether an over has started. At an over boundary the API checks whether an extra has already started the next over, then opens the following one. A shared pure function produces the prediction window for the API, each ball state and the UI. Once the twentieth over starts, fans can predict over one of the next innings. An early all-out explicitly cancels pending picks for unplayed overs. The scorer includes extras in over runs and handles a final partial over at all-out. Scoring is 10, 3 or 0 based on bucket distance, computed by one set-based SQL update instead of a query per fan. Leaderboard scores are summed from settled predictions, avoiding mutable user point balances that could drift or double increment.

## AI grounding and failure boundaries

A provider adapter sends real server-side Gemini REST calls, or OpenAI-compatible requests for Groq/OpenRouter. JSON output is validated by application code. Requests have a finite deadline, one transient retry and a short circuit breaker. Output caches are bounded and expiring; schema validation happens before caching. A single-flight map coalesces identical concurrent calls. Provider-wide concurrency is bounded, and a Redis atomic counter caps daily real request attempts across replicas and app restarts. A 500 ms deadline bounds shared admission; uncached AI calls fail closed when admission cannot be obtained. Commentary choices cache for six hours; text moderation and question intents cache for ten minutes.

**Commentary** uses the delivery's batter, bowler and outcome to compose a factual base sentence. The model selects from an allowlisted vocabulary appropriate to that outcome; it cannot write arbitrary numbers or claims into the stream. Successful composition is labeled `ai-assisted`; fallback commentary is labeled `template`. The cache key includes the outcome, phase and rotation. The cached index selects a phrase rebuilt from the current delivery’s score, over and player figures. Commentary depends only on that delivery, not on web facts or speculative player knowledge.

**Q&A** never returns a free-form model answer. The model selects a supported intent. Code computes the response from a fresh match snapshot, then labels it with `asOfSeq` and innings. The allowlist covers current score, run rate, wickets, top scorer (including ties), boundaries, last ball and prediction rules. Unknown questions, future outcomes and external facts are refused. A failed provider uses a conservative local intent matcher and factual templates. A prompt injection can at most induce a supported intent; it cannot inject numerical output or database queries.

**Moderation** runs a local abuse screen followed by model classification. A successful, strictly boolean allow decision is required when a provider is configured. An invalid result or provider outage returns 503 without inserting a message. A deny decision returns 422. Five accepted messages per 10 seconds is checked under a locked user row after moderation, making it exact across replicas and all matches. Redis limits calls before expensive work; Ask has a separate per-user request limit.

**Summary** candidates are computed from stored final-innings state, including score, leading batter, boundaries, leading bowler and last-over runs. The model selects three distinct candidates. It does not generate statistics.

Workers use a 15-second lease, two claims per batch per process, and `SKIP LOCKED` so replicas can process different jobs. A result is committed only while the job is still owned by that worker; an expired worker cannot overwrite a replacement’s answer. Fallback results remain readable and are retried after 30, 60, 120 and 240 seconds, with at most five job attempts. Terminal failures are visible in admin diagnostics. No-key local development marks deterministic work complete without making model calls.

The architecture deliberately prioritizes testable factual guarantees over open-ended prose. It cannot answer player biographies or arbitrary analytical questions until new database-backed intents are explicitly implemented.

## Security and privacy

- Random 256-bit bearer tokens, digested in storage; passwords use salted scrypt and timing-safe verification.
- No default production admin, no client role assignment, no hard-coded API keys. Admin provisioning only inserts a previously absent account.
- No raw passwords or bearer tokens in logs. AI receives only delivery outcomes, moderation text or the question being classified; no emails, password material or tokens.
- JSON body and text length limits, API rate limits, parameterized SQL, safe React text rendering, restrictive same-origin CSP and no arbitrary client-side HTML.
- Browser session tokens are in localStorage for this single-origin demo. This makes XSS prevention essential. A hardened consumer deployment should consider an HttpOnly cookie/BFF design with CSRF protection instead.
- Railway provides HTTPS/WSS termination. Use private PostgreSQL/Redis networking, external secret variables, database backups and provider budget limits.

## What breaks first at 100,000 fans?

This build is **not a claim of validated 100,000-client capacity**. Its local 50-client check establishes correctness under a small load, not Internet latency or production throughput.

The first likely constraints are file descriptors, TLS/socket memory, outgoing bandwidth, and the event-loop time spent serializing/sending full score snapshots. A reconnect storm with many distinct cursors still adds PostgreSQL replay reads, despite coalescing identical batches. The app has an intentional 10,000-socket guard per instance, so many hubs are needed even before these bottlenecks are measured.

A next-stage design would separate one match-ingestion worker from stateless hub nodes, encode each live event once, keep a short shared replay cache/Redis Stream, batch database replay reads, paginate very old HTTP catch-ups, compress historical payloads and shard hubs by match. Put static assets behind a CDN and use connection-aware load balancing. Preserve the PostgreSQL sequence and replay contract. Protect chat/moderation with global provider budgets and tighter concurrency/admission limits. Benchmark connection churn, hot-match fan-out and regional network latency before promising an SLA.

Current trade-offs: synchronous JS score calculation is tiny; database operations are asynchronous. A JSONB state snapshot on every ball makes replay simple and costs storage. The all-history HTTP endpoint deliberately has no pagination because the required contract expects every ball after `since`; this needs an extension for a very long-running production history. Pub/sub is not durable, so recovery polling is mandatory. Chat reconnect recovers only the latest 50 messages, unlike the complete delivery replay contract. AI work is durably queued, but after five failed job attempts a stored factual template remains until an operator deliberately requeues failed work. None of these compromise the stored score or delivery sequence.

## Operational checks

`/api/health` retains the exact required liveness contract. `/api/readiness` separately checks the persisted demo’s delivery age (within three cadence intervals, at least seven seconds) and Redis availability; a stale demo returns 503 even if PostgreSQL still accepts queries. `/api/admin/diagnostics` requires server-verified admin authorization and exposes connection counts, job states and aggregate provider admission/cache counters, never question text or keys. PostgreSQL connection, statement and client-query deadlines bound stalled operations. The recovery poll skips overlapping runs during an outage.
