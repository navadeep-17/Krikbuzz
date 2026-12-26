# Krikbuzz Live

**Every ball. Every emotion.** A mobile-first cricket match centre with durable ball replay, over predictions, fan chat and grounded match intelligence.

Built with React 19, Node 24, Express, native WebSockets (`ws`), PostgreSQL and Redis. The frontend and backend share one service and one origin to keep hosting and operational costs down. Gemini is the primary AI provider; Groq and other OpenAI-compatible providers are configurable.

> Local implementation is complete. The public repository is https://github.com/navadeep-17/Krikbuzz. No production service has been provisioned. Real Gemini verification and Railway deployment require credentials. No paid resources have been provisioned.

## Run locally with Docker Compose

Prerequisites: Docker Engine/Desktop with Compose v2.24+, or newer.

```sh
cp .env.example .env
# Set GEMINI_API_KEY in .env to exercise real AI.
docker compose up --build
```

Open **http://localhost:3000**. PostgreSQL and Redis use persistent named volumes. The demo match `demo` starts automatically, produces a delivery every 2.5 seconds, alternates teams after each 20-over/all-out innings, and keeps sequence numbers increasing forever. It is a clearly labeled simulated exhibition, not a real international fixture. Completed innings remain in the ball log. A fresh database is seeded with 42 deliveries for an immediately useful scorecard.

Without an AI key, **local development only** uses explicitly labeled factual fallbacks and a limited local moderation guard. This is not a mock LLM. Production startup requires a real AI API key and Redis URL. During provider outages, commentary and Q&A have grounded fallbacks; chat fails closed if an AI moderation decision cannot be obtained. The simulator never waits for AI.

```sh
docker compose stop       # preserves data
# Restart the existing services:
docker compose up -d
```

Do not run `docker compose down -v` against data you want to keep; it removes database volumes.

### Native development

Use Node **24+** and npm. Start the dependencies with Compose:

```sh
docker compose up -d postgres redis
npm ci
npm run build
npm run dev
```

For frontend hot reload, run `npm run client` in another terminal and open http://localhost:5173. Vite proxies `/api` and `/ws` to port 3000. `.env` is loaded by `server/index.js`; rebuilding the client is only necessary when using the single-port production-style server.

If Docker is unavailable, `npm ci && npm run build && npm run preview:local` runs a **local-only embedded PostgreSQL (PGlite)** preview at port 3000. It persists in `data/preview`, uses the same schema and SQL, and does not exercise Redis. It is never used by the production entrypoint. Preview AI configuration can be passed through environment variables; the preview does not automatically load `.env`.

## Test logins

Sign up in the UI for a normal fan account. Optional local accounts can be enabled with `SEED_DEMO_USERS=true` when using the standard server/Compose:

| Role  | Email                  | Local test password |
| ----- | ---------------------- | ------------------- |
| Fan   | `fan@krikbuzz.local`   | `CricketFan!2026`   |
| Admin | `admin@krikbuzz.local` | `CricketAdmin!2026` |

These accounts are **never seeded in production**. Set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` (12+ characters) for first-run production admin provisioning, then remove the provisioning variables. Changing these variables does not change an existing account. Client-supplied roles are ignored; every signup becomes a fan.

## Required API contract

All routes use JSON. Mutations require `Authorization: Bearer <token>` except signup and login. Reads are public unless specified. Errors use `{ "error": "..." }` and a suitable status code.

| Method | Path                                 | Request / response                                                   |
| ------ | ------------------------------------ | -------------------------------------------------------------------- |
| GET    | `/api/health`                        | `{ "status": "ok" }` after a successful DB check                     |
| POST   | `/api/auth/signup`                   | `{email,password,name}` → `{token,user}`                             |
| POST   | `/api/auth/login`                    | `{email,password}` → `{token,user}`                                  |
| GET    | `/api/matches`                       | `{matches:[...]}`                                                    |
| GET    | `/api/matches/:id/balls?since=<seq>` | `{balls:[...]}`, all deliveries strictly after the cursor, ascending |
| WS     | `/ws?matchId=<id>&since=<seq>`       | Every delivery has `type:"ball"`, increasing integer `seq`           |
| POST   | `/api/matches/:id/predictions`       | `{innings,over,bucket}`, bucket `0-5`, `6-10`, `11+`                 |
| GET    | `/api/matches/:id/leaderboard`       | `{leaderboard:[{rank,id,name,points,correct}]}`                      |
| POST   | `/api/matches/:id/chat`              | `{text}`; abuse → 422, >5 messages/10s → 429                         |
| POST   | `/api/matches/:id/ask`               | `{question}` → `{answer,source,asOfSeq,innings}`                     |
| POST   | `/api/matches/:id/simulate`          | Admin only; advances one random delivery                             |

Operational routes: `/api/readiness` checks demo freshness and Redis separately from the exact `/api/health` contract; `/api/admin/diagnostics` exposes protected AI budget/job counters to admins. `npm run check:live` verifies freshness and sequence advancement without creating traffic or model calls.

Additional routes: `/api/auth/me`, `/api/auth/logout`, `/api/status`, `/api/matches/:id`, `/api/matches/:id/chat` (GET history), `/api/matches/:id/predictions` (GET own predictions, authenticated), `/api/matches/:id/summaries`.

The UI requests `GET /api/matches/:id?recent=1` on first load. It returns the regular match snapshot plus up to 60 recent deliveries in ascending order ending at the snapshot sequence. Each recent delivery carries only runs and wickets in its nested state. The full replay endpoint remains unchanged.

A ball includes `seq`, `innings`, `over` (1-based), `label` (`0.1`, `0.1wd`), `runs` (total delivery runs), `extra`, `wicket`, `legal`, `batter`, `bowler`, `overComplete`, `inningsComplete`, `state`, `commentary`, `commentarySource`, and `createdAt`. `state.legalBalls` is the source of overs and run rate; extras never advance it.

WebSocket control messages: `connected`, `commentary` (patch by seq), `chat`, `leaderboard` (invalidation) and `summary` and `replay_complete`. Replayed balls carry `replay:true`; only `ball` messages advance the client's cursor. Consumers must ignore unknown event types. No token is needed for this read-only socket; all chat and prediction writes go through authenticated HTTP routes.

## Predictions

Fans may select the **next unopened over**. The current over locks on its first delivery, including a wide or no-ball. Once that happens, the following over opens for predictions. Over numbers run from 1 to 20; innings identifiers increase across the looping demo. A unique database constraint enforces one prediction per user/match/innings/over. Match-row locking serializes predictions with deliveries, eliminating boundary races. The API publishes a shared `state.predictionWindow`, so the client never guesses which over is open. The next innings’ first over opens as soon as the final over starts. Picks for overs that never happen after an early all-out are marked `cancelled`, with no points awarded; recent picks and their actual runs/results appear in the UI. Points settle in one set-based SQL update after a completed over, including a partial final over at all-out: 10 for the right bucket, 3 for an adjacent bucket, 0 otherwise.

## AI behavior and configuration

```dotenv
AI_PROVIDER=gemini
GEMINI_API_KEY=<set privately>
AI_MODEL=gemini-2.5-flash-lite
```

To switch to Groq, set `AI_PROVIDER=groq`, `AI_API_KEY` and an available Groq `AI_MODEL`. For OpenRouter use `AI_PROVIDER=openrouter`; for another OpenAI-compatible service also set `AI_BASE_URL`. Keys are server-only and never bundled into the client. Confirm current model availability in your provider account.

- **Commentary:** a factual sentence is available immediately. The LLM chooses a ball-appropriate phrase from a bounded vocabulary, which is combined with that sentence and patched asynchronously. Invalid output or a timeout preserves the original sentence. This is constrained AI-assisted composition, deliberately trading creative freedom for strict grounding. Only a phrase index is cached. The client sees figures calculated from the current delivery’s stored state, including batter figures, over totals or the innings result.
- **Ask the match:** the LLM classifies the question into a supported intent. Application code computes all numbers from a fresh stored snapshot, never from model-generated statistics. Unknown intents and unsupported questions get a refusal. During an outage a conservative local intent matcher answers supported questions or refuses. Answers are labeled with their exact sequence snapshot.
- **Moderation:** a local abuse guard runs first, then real AI moderation. Only a validated boolean decision allows posting. Provider failures return 503; disallowed content returns 422. The exact sliding rate limit is enforced in PostgreSQL after moderation and a user-row lock.
- **Innings summary:** the LLM selects three distinct highlights from factually computed candidates. Invalid selections fall back to three stored-data highlights.
- **Durable AI work:** commentary and summary jobs are inserted in the ball transaction. Workers claim them with `FOR UPDATE SKIP LOCKED`, expiring leases and ownership checks. Interrupted jobs can be reclaimed without overwriting a newer result. Provider fallbacks retry with backoff up to five job attempts; factual commentary and summaries remain available immediately.
- **Cost controls:** six-hour caches for commentary outcome classes and 10-minute caches for moderation text/question intents; identical concurrent requests share one provider call. `AI_MAX_CONCURRENT=8` bounds requests per process and `AI_DAILY_REQUEST_LIMIT=5000` caps actual attempts across replicas through Redis. Cached requests do not consume budget. Preview without Redis uses a process-local counter. At most two provider attempts use a 2.5-second deadline, followed by a 15-second circuit breaker. Invalid schemas are never cached. No external AI calls occur in automated tests.

## Verification

```sh
npm ci
npm test
npm run build
npm run verify:build
# Against an already running server, optionally BASE_URL=https://your-live-domain:
npm run test:load
npm run check:live
```

Tests use isolated embedded PostgreSQL by default. To verify real PostgreSQL/Redis, supply a **dedicated disposable test database**, because the integration test truncates its tables:

```sh
TEST_DATABASE_URL=postgres://user:password@localhost:5432/krikbuzz_test \
TEST_REDIS_URL=redis://localhost:6379 npm test
```

CI provisions PostgreSQL 17 and Redis 7, runs the same tests (including conditional two-instance pub/sub and shared-budget checks), builds the frontend, verifies offline asset coverage, and starts the complete Docker Compose stack for readiness and 50-client reconnect smoke tests. See [TEST_LOG.md](TEST_LOG.md) for what has actually run locally and what remains unverified.

## Feature status

| Requirement          | Implementation                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| M1 Auth + roles      | Salted scrypt passwords, expiring opaque bearer sessions stored as digests; fan/admin enforced server-side             |
| M2 Feed + scorecard  | Transactional persisted per-match sequence; legal-ball overs, run rate, batting/bowling tables                         |
| M3 Realtime + replay | WebSocket fan-out, ordered replay, cursor deduplication, PostgreSQL recovery poll, slow-client limits                  |
| M4 Predictions       | Transactional locking, unique picks, scoring, live leaderboard                                                         |
| M5 Chat              | Persistent history, realtime fan-out, exact sliding rate limit, provider-backed moderation                             |
| M6 AI                | Gemini adapter, constrained commentary, grounded intent-based Q&A, explicit fallbacks                                  |
| M7 UX                | Responsive layout, loading/empty/error states, form labels, native modal focus trap, keyboard controls, reduced motion |
| G1 Two instances     | Redis pub/sub, DB-coordinated simulator; real two-instance execution pending CI/deployment                             |
| G2 Summary           | Three grounded highlights selected with AI, fallback on provider errors                                                |
| Offline/PWA          | Install manifest, complete build-generated asset precache, saved score and 60 recent deliveries with offline indicator |
| Wicket alerts        | Browser notifications while the app is running, with explicit permission; not server Web Push                          |
| Voice Ask            | Speech input on supported browsers; browser permission required                                                        |

## Deployment and submission

Follow [DEPLOYMENT.md](DEPLOYMENT.md) for Railway setup, cost approval gates, private service references, uptime settings, rollback, backup and acceptance checks. [ARCHITECTURE.md](ARCHITECTURE.md) covers replay ordering, grounding, the data model and the 100,000-fan discussion.

Suggested submission description (three lines):

> Krikbuzz Live is a mobile-first cricket centre with an always-running demo, sequenced WebSocket replay and a persistent scorecard.  
> Fans predict overs, climb a live leaderboard and chat with AI moderation; Gemini provides constrained commentary and grounded match Q&A.  
> PostgreSQL transactions protect match and prediction correctness, Redis connects replicas, and Docker Compose plus contract tests make it reproducible.

The Git history contains real milestone commits from this build. No dates are fabricated. Continue making genuine improvements across the remaining days. The submission's authorship checkbox must be answered honestly: this implementation was produced with AI coding assistance. See [AI_USAGE.md](AI_USAGE.md).

## Production-hardening milestone evidence

Public repository: [navadeep-17/Krikbuzz](https://github.com/navadeep-17/Krikbuzz).
Verified GitHub Actions [run 50803656844](https://github.com/navadeep-17/Krikbuzz/actions/runs/50803656844) for commit `58c19a0a3ad7323cd6f8f78604efea69e20fd333`: both jobs succeeded. The test job log records 25 passing tests; the Compose smoke log records 50 clients, 10 reconnects, every ball received, five deliveries per fan and 5 ms maximum/p95 live latency. This supersedes earlier notes that these checks had not run. Those earlier load metrics excluded server-marked replay and are not evidence for the newly strengthened latency rule.

New local verification: 32 backend tests and four Playwright desktop/mobile scenarios passed during implementation. Browser coverage includes signup/logout, predictions, chat moderation, actual socket closure/replay and offline reload. The new CI includes a 120-second load run, Compose application/Redis fault recovery and browser artifacts. These new CI jobs have not yet been run on GitHub; do not confuse them with the successful previous run.

See [storage analysis](docs/STORAGE.md), [security review](docs/SECURITY.md) and [provider/deployment verification checklist](docs/VERIFICATION.md). Real Gemini integration and Railway rollout remain pending credentials and resource approval.

Additional Ask examples: “Rohit Sharma strike rate”, “Pat Cummins economy”, “How many extras?”, “Highest-scoring over”, “Summarize the last 6 deliveries”, and “What is the score in the previous innings?”. Named-player and historical answers use recorded snapshots; unsupported players/scopes are refused. Recent analysis is bounded to 30 deliveries.

New engineering commands: `npm run test:browser`, `npm run test:load:extended`, `npm run bench:storage`. Run `ALLOW_COMPOSE_FAULTS=true npm run test:resilience` only against a disposable Compose stack; it deliberately restarts the app and Redis.

Release owner instructions, resource estimates and monitoring plan: [docs/RELEASE.md](docs/RELEASE.md). New accounts have moderated display names; legacy unreviewed names are publicly masked. Configure your private Gemini key locally, then explicitly run `REAL_AI_ACCEPTANCE=true npm run accept:gemini` for genuine provider acceptance. This has not been run with real credentials yet.
