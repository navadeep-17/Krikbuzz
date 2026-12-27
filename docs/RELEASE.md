# Release preparation — evidence and owner actions

## Verified status

GitHub Actions run [50848073014](https://github.com/navadeep-17/Krikbuzz/actions/runs/50848073014) at commit ac6a237 completed successfully: backend, browser, extended 120-second load, and Docker Redis/application restart recovery all passed. This is evidence for that commit, not automatic evidence for later release-preparation changes.

Local release changes: persisted cursor is reused on reload rather than skipped to a recent snapshot; every subsequent delivery is processed sequentially, while only the last 60 are retained for display. Public display names require moderation approval at signup; existing unreviewed names appear as “Cricket fan” in chat/leaderboard until reviewed. Questions must pass a local supported-scope grammar before model classification can participate. The model cannot broaden a rejected question to a score response.

The history pattern scan covered 183 reachable Git blobs at release-fix commit eef6cc4 with no matches for private keys and common Google/GitHub/AWS/provider/Slack tokens. `docs/secret-scan.json` stores the result without secret values. Known local fixture passwords and CI database passwords are documented test values, not production credentials. A pattern scan is not proof against every arbitrary secret format. Repeat after adding final commits: `python3 scripts/scan-history.py`. npm audit reported zero known vulnerabilities across 160 resolved dependency entries (including optional/platform packages). Repeat before deployment because advisories change.

## Configure genuine Gemini locally

1. Create a key in your own [Google AI Studio](https://aistudio.google.com/apikey) account, enable only the intended API/project and set billing/quota alerts. Use a dedicated project/key. Keep it server-side; [Google's key-security guidance](https://cloud.google.com/blog/topics/developers-practitioners/api-keys-are-open-secrets) explains restrictions. Do not paste the key into chat or Git.
2. Run `cp .env.example .env` only if `.env` does not already exist. Edit it locally: `AI_PROVIDER=gemini`, `GEMINI_API_KEY=<your private value>`, `AI_MODEL=gemini-3.5-flash-lite`. Confirm the model is available in your account. Set `AI_DAILY_REQUEST_LIMIT=100` for initial testing.
3. Check `git check-ignore .env` returns `.env`. Do not put secrets in any `VITE_` variable. Install dependencies with `npm ci`.
4. Execute `REAL_AI_ACCEPTANCE=true npm run accept:gemini`. This explicitly makes real provider calls (up to 60 attempts including retries), may incur charges, rejects missing credentials and reports failures instead of accepting fallbacks as success. Save its sanitized output and actual model/date. This is a provider smoke test, not complete production acceptance.
5. With Docker available run `docker compose up --build`. Compose reads `.env`. Sign up and verify actual name moderation, chat posting/422, commentary patches and recorded-data Ask responses. The embedded preview does not automatically load `.env`; prefer Compose for genuine integration.
6. Complete every scenario in `docs/VERIFICATION.md`, especially Hindi/English abuse, obfuscated names, unknown players, past/future scope, prompt injection, provider outage and budget exhaustion. Record the snapshot sequence for numerical checks. Never replace production AI with the automated-test adapter.

See [TEST_LOG.md](../TEST_LOG.md) for the local Gemini results. Each run writes its report to the ignored file `data/gemini-acceptance.json`. Each rerun uses additional quota.

## Proposed Railway configuration — approval required

Use one app replica serving frontend/API/WebSockets, private PostgreSQL and private Redis. Keep all services always running and disable sleep. Dockerfile/railway.json already bind the supplied PORT and check `/api/health`; externally monitor `/api/readiness` too. Set NODE_ENV=production, service-reference DATABASE_URL/REDIS_URL, Gemini variables, PUBLIC_ORIGIN to the exact HTTPS domain, and tune WS_MAX_PER_IP for Railway's shared proxy. Provision a unique admin once and then remove its provisioning password variables. Review old display names before granting name_approved; do not bulk approve unknown names.

Planning envelope (not measured Railway usage): app 0.5 GiB, PostgreSQL 1 GiB, Redis 0.25 GiB; provision CPU headroom of 0.5–1 vCPU per app/database and measure actual sustained usage. At 2.5 seconds per ball, 41 days produces about 1.417 million deliveries. Sample projection is ~2.78 GB live table/index data; reserve at least 10 GB PostgreSQL volume for growth, updates and WAL, with backups separately accounted for. Full-size real PostgreSQL performance remains unmeasured.

At the [published Railway resource rates](https://docs.railway.com/pricing/plans), the above average 1.75 GB RAM is ~$17.50/month; assumed aggregate 0.2 vCPU average adds ~$4/month; 10 GB volume ~$1.50/month. Egress, backups, Gemini and taxes are extra. This gives an illustrative ~$23/month resource subtotal, subject to plan minimum and actual usage. Pro's $20 minimum counts toward usage; budget roughly $25–50/month initially, then revise from real metrics. Forty-one days at that budget is roughly $34–68 before extras. Confirm plan volume limits and current price in your account before approving; the required 10 GB volume may exceed Hobby's documented default. No resources or spending commitments have been made.

## Uptime ownership through January 31, 2027

- Owner must approve resources and keep billing/API quota funded through the end of January 31 IST; schedule teardown only after this requirement is met.
- External monitor every minute: health + readiness. Alert after two failures or stale sequence >10 seconds to an owner-selected destination. `BASE_URL=https://... npm run check:live` provides a non-AI progression probe. Monitoring has not been provisioned.
- Daily check: public incognito login, demo progress, provider quota, failed jobs, disk/WAL growth, Redis and app restarts. Alert disk at 60/75/85%, memory at 80%, provider error bursts and budget exhaustion; alert delivery must itself be tested.
- Enable daily PostgreSQL backups, seven-day retention minimum, and test an isolated restore. Keep a known-good deployment and written rollback steps. Never delete balls to relieve disk pressure; grow storage after approval.
- Run the exact release SHA through CI again before deploy, then public-region 50-client latency and reconnect checks. The localhost/CI measurements do not establish public Internet latency or guaranteed availability.
