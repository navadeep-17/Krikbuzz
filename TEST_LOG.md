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

### Outstanding at the initial milestone (superseded where noted below)

- Docker Compose startup, Docker image build and Node 24 runtime check: Docker unavailable locally; CI is configured to run image build.
- Real PostgreSQL multi-connection contention and Redis pub/sub across two app instances: conditional integration path is implemented; subsequently passed in GitHub Actions run 50803656844.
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

CI now also starts the full Compose stack and runs readiness plus reconnect/load smoke checks. Real Redis atomic-budget and cross-replica checks remain conditional on `TEST_REDIS_URL`. This workflow subsequently passed in run 50803656844. The later production-hardening workflow adds new fault scenarios whose GitHub execution is still pending.

## Grounding and accessibility pass — 21 December 2026

Added regression coverage for unrelated/out-of-scope questions containing cricket keywords and for reconciliation of batter runs plus extras with the total. Commentary no longer asserts unrecorded shot placement or timing. The scorecard shows wide/no-ball totals; older stored innings retain unclassified historical extras. Tabs support arrow keys/Home/End and roving focus, plus a skip-to-content link. Browser verification remains pending.

## Production-hardening milestone evidence

Public repository: [navadeep-17/Krikbuzz](https://github.com/navadeep-17/Krikbuzz).
Verified GitHub Actions [run 50803656844](https://github.com/navadeep-17/Krikbuzz/actions/runs/50803656844) for commit `58c19a0a3ad7323cd6f8f78604efea69e20fd333`: both jobs succeeded. The test job log records 25 passing tests; the Compose smoke log records 50 clients, 10 reconnects, every ball received, five deliveries per fan and 5 ms maximum/p95 live latency. This supersedes earlier notes that these checks had not run. Those earlier load metrics excluded server-marked replay and are not evidence for the newly strengthened latency rule.

New local verification: 32 backend tests and four Playwright desktop/mobile scenarios passed during implementation. Browser coverage includes signup/logout, predictions, chat moderation, actual socket closure/replay and offline reload. The new CI includes a 120-second load run, Compose application/Redis fault recovery and browser artifacts. These new CI jobs have not yet been run on GitHub; do not confuse them with the successful previous run.

See [storage analysis](docs/STORAGE.md), [security review](docs/SECURITY.md) and [provider/deployment verification checklist](docs/VERIFICATION.md). Real Gemini integration and Railway rollout remain pending credentials and resource approval.

Final local extended-load result for this milestone: 120 seconds, 50 clients, ten concurrently reconnecting clients, sequences 4133–4180, 47 deliveries per fan, every delivery received by every fan and all caught up. Maximum measured continuously-connected delivery latency was 8 ms, p95 6 ms. This measurement includes replay-marked deliveries generated while that client was connected; it excludes only deliveries generated before the client's current connection opened. Same-machine clocks and embedded PostgreSQL apply. Final backend suite: 32/32 passed; browser suite: 4/4 passed, including login after logout; build, offline verification and formatting passed.

Not executed locally: the new Docker Redis/app fault scenario (Docker executable absent), the 1.4-million-row real PostgreSQL benchmark, new GitHub CI jobs, genuine Gemini calls and Railway acceptance. The 100,000-row embedded benchmark is recorded separately and extrapolation is explicitly labeled.

## Release preparation

Verified all jobs completed successfully in GitHub run 50848073014, including the extended-load and Redis/app recovery steps. Local dependency audit reports zero known vulnerabilities. The full reachable-history pattern scan inspected 183 blobs with no credential-pattern findings; limitations and known test fixtures are described in docs/RELEASE.md. Release-preparation backend suite passed 34 tests; desktop/mobile Playwright suite passed four scenarios including offline reload replay. Final long-gap browser scenario uses 90 seeded deliveries and rewinds the persisted cursor by 65 to verify recovery beyond the visible 60-item feed. Real Gemini and Railway checks remain pending owner credentials/approval.

## 26 December 2026 — local release review

- All 35 Node tests passed, including API snapshot consistency, current-ball commentary figures, 50-client fan-out and restart replay.
- All six Playwright cases passed across desktop Chrome and emulated Pixel 7. Checks include a 360 CSS pixel viewport, shortcut navigation, offline reload with 60 feed entries, disabled offline predictions, recovery across a 65-delivery gap and a saved cursor deliberately set ahead of the server.
- Production build, offline manifest verification (13 assets), Prettier and Git whitespace checks passed.
- These runs used local embedded storage and provider test doubles. Real Gemini, public network latency, device notifications and production uptime remain unverified.
