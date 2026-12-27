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

## 26 December 2026 — match centre v2

Run on one Mac with Node, real PostgreSQL 19 and real Redis unless stated. Local figures are not public-network results.

| Check                                                   | Result                                                                  |
| ------------------------------------------------------- | ----------------------------------------------------------------------- |
| Backend tests, real PostgreSQL and Redis                | 65 passed, 0 failed, 0 skipped                                          |
| Backend tests, embedded PostgreSQL                      | 62 passed, 0 failed, 3 skipped (they need real services)                |
| Browser tests, desktop Chrome and emulated Pixel 7      | 8 of 8 passed, including WCAG scans in both themes                      |
| Build and offline manifest                              | Passed, 12 assets                                                       |
| Formatting, `npm audit`                                 | Clean, 0 known vulnerabilities                                          |
| 50 clients, 10 reconnecting                             | Every ball to every fan; p95 7 ms, p99 8 ms, maximum 8 ms               |
| 600 clients, 120 reconnecting (before the review fixes) | Every ball to every fan; p50 15 ms, p95 25 ms, p99 27 ms, maximum 28 ms |
| Storage                                                 | 719 balls took 1,523,712 bytes, about 2,120 bytes a ball                |

The suites include two server processes with one killed, a Redis outage, a PostgreSQL outage, and a fan 3,000 balls behind on a slow link.

### Independent review and what changed

A second reviewer attacked the finished build and found these defects. All are fixed.

1. Losing PostgreSQL in the middle of a transaction crashed the process. Regression test added.
2. Ask answered about the wrong innings when a team was named, and misread questions such as "most sixes" or "last match". It now reads the right innings or refuses. Tests added.
3. More than eight simultaneous AI checks were refused, so a burst of chat got 503. They now queue. Test added.
4. A half-finished innings could be shown as the final scorecard. Fixed; no dedicated test.
5. During a Redis outage every repaired ball made clients refetch everything. Test added.
6. Moderation blocked harmless phrases ("lauded", "murder ur bowling"). Tests added.
7. Moderation missed common abuse and Cyrillic lookalikes. Tests added.
8. Filtered commentary could miss events after a long gap. Fixed; no dedicated test.
9. A very old saved cursor replayed everything. Checked in a browser: 977 balls behind loaded a snapshot, 200 behind replayed every ball.
10. Model-written commentary could contain an invented player name at the start of a sentence. Tests added.

A NUL character in chat, email, path or question now returns 400 instead of 500 (checked by hand). Local word rules still miss some slurs, which are left to the AI model.

### Changed tests

- The old test of cached phrase choices was replaced, because commentary now uses validated templates. Its two score assertions (4/0 and 16/0) went with it.
- "What is Pat Cummins' economy?" used to be expected to refuse. Ask now understands that wording, so the test expects the correct figure, 13.00.
- The restart test waits up to one second instead of a fixed 30 ms.
- `scripts/accept-gemini.js` was updated for the new design and has not been run.

### Not run

Real Gemini calls, a Docker build, GitHub CI for this branch, any public deployment, and physical phones. Push was tested with real encryption and a stand-in push service.

## 27 December 2026 — real Gemini acceptance

The initial local run passed 36 of 39 checks. The revised run on the working tree based on `06db2d4` passed **39 of 39** using `gemini-3.5-flash-lite` with isolated PGlite storage and 48 of 60 allowed attempts. The suite used real provider calls and synthetic match and chat data.

- The informal top-scorer lookup returned Shubman Gill with 10 runs from 3 balls. The forecast refusal was verified against a fresh provider response before the application checked the same question.
- Seven commentary scenarios, multilingual moderation samples, name checks, stored highlights and previous innings queries passed. Eight setup wickets used factual commentary to conserve calls before the final wicket and AI summary.
- The simulator delivered 10 contiguous balls in each fault experiment. The 10 ms deadline triggered two actual timeouts. The missing-model and exhausted-budget scenarios also preserved delivery.
- The main provider recorded three timeouts, two invalid responses and zero quota responses. The acceptance run passed despite these transient failures. This run measured in-process events and did not test public WebSocket latency.
- Local Node suite passed 64 tests with three external infrastructure scenarios skipped. Formatting and whitespace checks passed.

## 27 December 2026 — AWS production smoke verification

Deployed source: `9240a0a635aa6e04013f6189c6ae2d7fa0aaf747`. GitHub Actions [run 52064374638](https://github.com/navadeep-17/Krikbuzz/actions/runs/52064374638) succeeded in all three jobs (backend, browser and Compose smoke).

- Ubuntu ARM64 EC2 host: Docker image built and Compose brought up the app, PostgreSQL and Redis. Local readiness indicated a fresh simulator sequence, available Redis and configured AI.
- Public HTTPS endpoint: https://krikbuzz-13-202-116-101.sslip.io. The host operator ran `curl -fsS` on the public `/api/health` endpoint and received `{"status":"ok"}`.
- Independent public browser smoke check: live score moved from 163/3 at 14.0 overs to 165/3 at 14.3 overs without a page reload; the live updates indicator, AI commentary text, scorecard and analysis were visible. This is evidence of the initial deployment, not a complete test of every feature or network latency.
- Operator ran `python3 scripts/scan-history.py` at the deployed commit: 333 locally reachable Git blobs, zero pattern findings. The untracked `compose.production.yaml` is a host-local networking override. The scan finds known credential patterns, not every possible secret format.
- Production demo accounts are not seeded. Hosted fan signup/login, prediction scoring, chat moderation, Ask, offline/reconnect, physical-device push/voice and sustained public load have not been independently re-tested as part of this smoke check. The prior CI and real-Gemini results remain separate evidence.
- The 100-request daily AI cap is an initial quota safeguard, not a guarantee of zero charges or uninterrupted real-AI service. Uptime through 31 January 2027 is an operational target, not a verified outcome.
