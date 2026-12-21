# Verification log

## 21 December 2026 — local development

Environment: Node v26.15.0, npm 11.21.3, macOS. Production image targets Node 24. Docker/PostgreSQL/Redis executables are not installed locally. Default tests use PostgreSQL compiled to WASM through PGlite, with the production schema and bound SQL queries. This validates SQL and behavior but does not substitute for a real multi-connection PostgreSQL/Redis run.

### Initial milestone results

- `npm ci` / dependency installation: no vulnerabilities reported at install time.
- `npm run build`: production Vite build succeeds, self-hosted fonts included.
- `npm test`: 11 tests pass, 0 failures.
- `npm run test:load` against a running autonomous local demo: 50 clients, 6 deliveries per fan over 15 seconds, identical final cursors, maximum observed latency **6 ms**, p95 **5 ms**. This is a same-machine measurement, not a public-network SLA.

The test suite covers:

1. Gemini request formatting, server-side key transport, structured JSON output and response caching.
2. One retry on transient provider failure, then circuit-breaker protection.
3. Groq/OpenAI-compatible provider switching.
4. Invalid model output cannot introduce commentary facts, unsupported intent handlers or summary statistics.
5. Provider outage preserves factual commentary and summaries; moderation fails closed.
6. API auth/roles, prediction uniqueness/scoring/boundaries, chat moderation/rate limits, stored-data answers, ordered replay, 50-client fan-out, live arrivals during replay and recovery after a deliberately suppressed publish.
7. Extras do not count as legal balls; score, overs and run rate remain correct.
8. Strike rotation and wicket replacement.
9. Bucket boundaries and adjacent-bucket scoring.
10. All-out in a partial final over.
11. Innings rollover, persistent global sequence, restart continuation and autonomous simulator ticks while AI is unavailable.

### Not yet executed

- Docker Compose startup, Docker image build and Node 24 runtime check: Docker unavailable locally; CI is configured to run image build.
- Real PostgreSQL multi-connection contention and Redis pub/sub across two app instances: conditional integration path is implemented; CI services are configured but CI has not been run yet.
- Real Gemini provider/model/quota behavior: no key supplied. Production startup rejects absent provider configuration.
- Desktop/mobile visual inspection and browser interaction checks: browser automation host unavailable. Client build passes; visual verification remains required.
- Public-link 50-client latency test, incognito acceptance and offline/notification/voice browser checks: pending deployment.
- Production uptime monitoring, billing and backups through 31 January 2027: pending owner-approved Railway provisioning.

Record subsequent actual outcomes here. Do not mark pending checks as passed merely because their configuration or code exists.

## Follow-up improvement pass — 21 December 2026

- `npm test`: **22 tests passed**, including additional recovery/provider/prediction checks and client API transport coverage.
- `npm run build` and `npm run verify:build`: passed. The generated offline manifest covers **13 assets**, including the HTML entrypoint, JavaScript, CSS and fonts. This checks artifact coverage; browser offline reload remains a separate acceptance check.
- Updated `npm run test:load`: **50 clients**, **10 intentionally disconnected/reconnected**, six deliveries per fan, every ball received by every fan, all caught up; **5 ms max live latency and 5 ms p95** on this machine. Replay latency is excluded from live-latency statistics.
- `npm run check:live`: passed. The stored demo cursor advanced from **788 to 789** and readiness reported fresh deliveries. This local preview uses embedded PostgreSQL without Redis or an AI key.

New assertions cover durable AI jobs after restart, stale lease-owner protection, early all-out cancellation, persisted summaries, next-innings prediction windows, one-time replica bootstrap, request coalescing, bounded concurrency, daily budgets and UTC rollover, validation before caching, real abort deadlines, protected diagnostics, stale-demo readiness and client timeout/error handling.

CI now also starts the full Compose stack and runs readiness plus reconnect/load smoke checks. Real Redis atomic-budget and cross-replica checks remain conditional on `TEST_REDIS_URL`. The workflow is configured, not claimed to have run. The outstanding credential, Docker, browser and production checks above still apply.

## Grounding and accessibility pass — 21 December 2026

Added regression coverage for unrelated/out-of-scope questions containing cricket keywords and for reconciliation of batter runs plus extras with the total. Commentary no longer asserts unrecorded shot placement or timing. The scorecard shows wide/no-ball totals; older stored innings retain unclassified historical extras. Tabs support arrow keys/Home/End and roving focus, plus a skip-to-content link. Browser verification remains pending.
