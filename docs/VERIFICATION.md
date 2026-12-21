# Genuine Gemini and Railway acceptance checklist

Record date, commit SHA, provider/model, environment, commands, outputs and failures. Never log keys, passwords or bearer tokens.

## Gemini

- Supply GEMINI_API_KEY privately; use the intended model and a low approved request budget. Confirm production rejects an absent key.
- With real credentials, record successful commentary job transitions and `ai-assisted` patches. Compare every factual sentence against its ball. Verify wickets, dots, boundaries and extras.
- Ask current and previous innings questions: top scorer, named batter strike rate, bowler economy, extras, highest over and last 3/6/30 deliveries. Compare with stored snapshots and asOfSeq; verify zero denominators, ties, unavailable players, invalid innings and future/external questions are refused.
- Check ordinary rivalry, targeted abuse, slurs, threats, Unicode/zero-width variants and Hindi/English mixed chat. Allowed messages persist once; blocked messages return 422. Do not use automated mock outcomes as evidence here.
- Inject an invalid key, exhausted budget and provider timeout in a disposable environment. Balls continue within cadence; commentary falls back; chat returns 503; supported Ask fallback remains factual. Restore service and check bounded job retry/lease recovery.
- Confirm cache/coalescing and daily budget metrics, no secrets in browser bundles/network payloads, and shared limits across two replicas. Record actual model costs and quota.

## Railway (only after explicit resource/cost approval)

- Review current service plan, limits, volumes, backups and projected spend through 31 January 2027. Approve concrete resources before provisioning.
- Run passing CI for the exact deployment SHA, including new browser, extended load and Compose resilience jobs. Run full-size storage benchmark on a dedicated database.
- Configure private PostgreSQL/Redis links, persistent storage, real Gemini, PUBLIC_ORIGIN, suitable WS_MAX_PER_IP for proxy topology, no sleep, restart policy and readiness monitoring. Prebuild new indexes concurrently on populated tables.
- Verify /api/health exact contract and /api/readiness freshness. Open the public link in incognito on desktop/mobile, create a fan and check admin-only simulate returns 403. Verify separate admin access.
- Run 50-client load for at least two minutes from a synchronized-clock machine; replay flags cannot bypass latency assertions for continuously connected fans. Require complete ordered history and <1 second delivery latency; record p95/max and test region.
- On disposable staging, run ALLOW_COMPOSE_FAULTS=true npm run test:resilience (Compose only), then equivalent controlled Railway replica restart/Redis recovery checks. Never point fault scripts at production without a maintenance plan.
- Verify signup/login/logout, unique predictions at over boundaries including extras, score settlement, chat rates/moderation, grounded answers, phone overflow, keyboard focus, real offline reload and reconnect replay.
- Verify backups with an isolated restore, alert delivery for stale demo and dependency failure, and spending/uptime ownership through the required date. Record live URL and final results; do not claim guaranteed uptime from configuration alone.
