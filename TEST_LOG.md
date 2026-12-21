# Verification log

## 21 December 2026 — local development

Environment: Node v26.15.0, npm 11.21.3, macOS. Production image targets Node 24. Docker/PostgreSQL/Redis executables are not installed locally. Default tests use PostgreSQL compiled to WASM through PGlite, with the production schema and bound SQL queries. This validates SQL and behavior but does not substitute for a real multi-connection PostgreSQL/Redis run.

### Executed successfully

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
