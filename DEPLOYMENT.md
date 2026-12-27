# Deployment and operations

## Active AWS EC2 deployment — 27 December 2026

- Public application: https://krikbuzz-13-202-116-101.sslip.io
- Public repository: https://github.com/navadeep-17/Krikbuzz
- Deployed source commit: `9240a0a635aa6e04013f6189c6ae2d7fa0aaf747` (CI [run 52064374638](https://github.com/navadeep-17/Krikbuzz/actions/runs/52064374638)).
- Host: Ubuntu 24.04 ARM64, EC2 t4g.small in Mumbai (ap-south-1), 2 GiB RAM, 30 GiB gp3 root storage and 2 GiB swap.
- Docker Compose runs the app, PostgreSQL and Redis on one host. Caddy terminates HTTPS and proxies the same-origin HTTP API and WebSocket to the app. The public address is an associated Elastic IP.
- Production uses genuine Gemini with `AI_DAILY_REQUEST_LIMIT=100` and `SEED_DEMO_USERS=false`. This initial cap is intentionally lower than the historical Railway plan; sustained quota and billing have not been established.

### Reproduce the deployment

On a configured Ubuntu server with Docker Engine, Compose and Caddy, clone the public repository and check out the deployed commit. Create a host-local `.env` from `.env.example` (do not overwrite an existing one); set a unique database password, session secret and server-side Gemini key, use private service connection URLs, and keep the file private and out of Git. Set these non-secret production settings:

```dotenv
NODE_ENV=production
AI_PROVIDER=gemini
AI_MODEL=gemini-3.5-flash-lite
AI_DAILY_REQUEST_LIMIT=100
DB_POOL_MAX=8
SIM_INTERVAL_MS=2500
SEED_DEMO_USERS=false
TRUST_PROXY=true
PUBLIC_ORIGIN=https://krikbuzz-13-202-116-101.sslip.io
```

For a separate deployment, replace `PUBLIC_ORIGIN` and the Caddy hostname with your own HTTPS domain. The host uses a local, untracked `compose.production.yaml` override to ensure the database and Redis ports are not published:

```yaml
services:
  app:
    environment:
      NODE_ENV: production
    ports: !override
      - '127.0.0.1:3000:3000'
  postgres:
    ports: !reset []
  redis:
    ports: !reset []
```

Start the stack and check the services:

```sh
sudo docker compose -f compose.yaml -f compose.production.yaml up -d --build
sudo docker compose -f compose.yaml -f compose.production.yaml ps
curl -fsS http://127.0.0.1:3000/api/health
```

The Caddy site configuration on the host is:

```caddyfile
krikbuzz-13-202-116-101.sslip.io {
    reverse_proxy 127.0.0.1:3000
}
```

Expose only HTTP and HTTPS publicly; restrict SSH to the operator's current trusted IPv4 address. Keep the EC2 instance running and the Elastic IP associated. Use the public endpoints to check both process health and simulator readiness:

```sh
curl -fsS https://krikbuzz-13-202-116-101.sslip.io/api/health
curl -fsS https://krikbuzz-13-202-116-101.sslip.io/api/readiness
```

Initial verification is recorded in [TEST_LOG.md](TEST_LOG.md). The host-local override is intentionally not committed as a root file; the complete configuration is documented above.

### Operations and credit safeguards

The owner is using existing AWS promotional credits, not the proposed Railway plan below. Check the account's remaining credits, account-plan expiry and actual usage regularly, including compute, EBS and public IPv4 charges. Verify the account can remain active through 31 January 2027 without upgrading to paid resources; a credit balance or a free-tier eligibility label alone does not guarantee this. Review Gemini quota and billing separately. The application is single-host, not highly available, and physical-device testing, public load testing, backups and sustained uptime are not yet verified.

Do not stop or terminate this host, release/change the Elastic IP, or remove persistent volumes while the submission is being evaluated. Monitor disk space, memory, Docker service status, health and sequence freshness. Back up PostgreSQL securely. Do not run the automated test suite against the live database.

## Historical Railway proposal (not the active deployment)

## Historical Railway gate

The public repository is https://github.com/navadeep-17/Krikbuzz. No Railway project, database, Redis service or public app domain has been provisioned. **Do not provision paid resources until the owner approves a concrete Railway plan.** The owner will provide deployment access and the Gemini API key. Never paste secrets into Git commits or client configuration.

The Dockerfile, `railway.json`, Compose definition and CI workflow are ready for review. Local Docker execution is pending because the Docker daemon was not running in the development environment. Run CI before deploying; confirm the configured model is available with the real key.

## Historical Railway cost estimate to 31 January 2027

These are planning figures, not measurements of a deployment. Check current prices before approving anything.

| Item                           | Basis                                                                                                                                                                  | Rough cost        |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Hosting on Railway             | About 1.75 GB memory, 0.2 vCPU, 10 GB volume at the resource rates noted in [docs/RELEASE.md](docs/RELEASE.md)                                                         | $25–50 a month    |
| Commentary and reports         | About 2,200 requests a day (1,640 wickets, 280 innings endings, 280 reports) at roughly 450 tokens in and 60 out, `gemini-3.5-flash-lite` at $0.30 / $2.50 per million | About $0.60 a day |
| Chat, names, unusual questions | About $0.0002–0.0003 a request                                                                                                                                         | $0.25 per 1,000   |

Thinking tokens would add to the AI figures, so check the token counts in `/api/admin/diagnostics` after the first day. `AI_DAILY_REQUEST_LIMIT=5000` is a hard stop: at these sizes it caps AI spending near $1.50 a day. A busy chat will need a higher limit, because messages are refused with 503 once it is reached.

Storage grows by about 2.1 KB a ball, or 75 MB a day: around 2.7 GB by the end of January before write-ahead log and backups.

## Proposed service layout

- **One persistent app service**: Docker image containing frontend, API, `/ws` and autonomous simulator. One replica initially; two replicas are supported through Redis and the shared PostgreSQL match lock.
- **PostgreSQL service**: private connection URL, persistent volume, configured backups.
- **Redis service**: private connection URL; pub/sub and request-limit counters. Ball durability is in PostgreSQL, not Redis.
- **One public HTTPS domain** on the app service. Clients derive WSS from that same origin. PostgreSQL and Redis do not need public domains or exposed TCP endpoints.

Keeping the frontend and backend together avoids a second always-on app service and removes cross-origin authentication and WebSocket configuration. Separate frontend hosting can be added if later needed.

## Owner approval checklist

Before creating anything, review the proposed Railway project, selected plan, service memory/CPU limits, database/Redis storage sizes, estimated cost from Railway's current pricing, and billing/usage alerts. Confirm the project remains funded through **31 January 2027**. The estimate above is for planning only, so check usage and plan terms at deployment time.

Approval authorizes the specific agreed resources, not unlimited scaling. Two replicas are an optional validation step, not the starting paid configuration.

## Deployment steps after approval

1. Create a public GitHub repository and push the existing real milestone history. Confirm creation-date eligibility with the submission organizer; do not backdate commits. Run CI on the public repository and resolve any real-service failures.
2. Create the approved Railway project. Add PostgreSQL and Redis using Railway's maintained templates, with durable storage/backups for PostgreSQL.
3. Add an app service from the repository. The root Dockerfile builds the frontend and server. Railway reads `railway.json`. Keep one replica initially and disable any application-sleep/serverless feature so the simulator runs without visitors.
4. Set app variables using Railway service references (replace service names if different):

   ```dotenv
   NODE_ENV=production
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   REDIS_URL=${{Redis.REDIS_URL}}
   AI_PROVIDER=gemini
   GEMINI_API_KEY=<secret from owner>
   AI_MODEL=gemini-3.5-flash-lite
   AI_TIMEOUT_MS=2500
   AI_MAX_CONCURRENT=8
   AI_DAILY_REQUEST_LIMIT=5000
   SIM_INTERVAL_MS=2500
   PUBLIC_ORIGIN=https://<your public domain>
   ADMIN_EMAIL=<owner-chosen admin address>
   ADMIN_PASSWORD=<unique password of at least 12 characters>
   SEED_DEMO_USERS=false
   ```

   Railway supplies `PORT`; the server binds to `0.0.0.0`. Do not set test database variables. Never use the Compose development database password in production. For a non-Gemini provider set `AI_API_KEY`, `AI_PROVIDER`, `AI_MODEL` and optionally `AI_BASE_URL` instead.

5. Deploy. Confirm schema migration and startup complete and `/api/health` returns exactly `{ "status": "ok" }`. Remove admin provisioning variables after first successful provisioning. They are not used as a continuing password override.
6. Generate the app's public HTTPS domain. Open it in an incognito window and verify HTTP requests and the `/ws` upgrade. No sticky session configuration is needed because tokens/state are shared and a new socket can replay from any replica.
7. Confirm the production feature gates: `/api/status` reports AI enabled; real Gemini moderation/intent/commentary calls succeed; a provider failure leaves deliveries updating; fan accounts receive 403 on `/simulate`.
8. Run the public-link acceptance checks below. Record actual results in `TEST_LOG.md`, then commit any verified fixes.

Railway references: [Docker Compose migration guide](https://railway.com/guides/docker-compose), [healthchecks](https://docs.railway.com/deployments/healthchecks), [Redis](https://docs.railway.com/databases/redis), [services](https://docs.railway.com/services). Service settings and pricing should be checked again at deployment time.

## Public-link acceptance (applicable to any host)

```sh
BASE_URL=https://krikbuzz-13-202-116-101.sslip.io CLIENTS=50 DURATION_MS=30000 npm run test:load
BASE_URL=https://krikbuzz-13-202-116-101.sslip.io npm run check:live
```

The load script opens 50 real sockets, deliberately disconnects ten of them, reconnects at their saved cursors, and verifies every delivery through a final stored watermark. It reports live delivery latency separately from historical replay. Server/client clocks must be synchronized for absolute network latency measurements. Run it from the evaluator's likely region and record p95/max values. Startup replay latency is included, so begin the test with a current cursor.

Also verify manually:

- Signup, login, logout, and server-side fan/admin permissions in fresh browser sessions.
- Legal overs and run rate after an extra; all-out and 20-over rollover without a sequence reset.
- Disconnect one fan, wait several deliveries, reconnect with its last seq, and compare ordered replay to the HTTP endpoint.
- Submit duplicate and boundary-racing predictions; verify locking on an extra and settlement after an over.
- Five chat messages in a sliding 10-second window; the sixth gets 429. Blocked abuse gets 422. Only a successful AI moderation decision allows a production message.
- Ask for current top scorer/run rate and verify against the same stored sequence. Unsupported questions and prompt injections cannot invent statistics.
- Turn off network after an initial successful load; verify the cached shell and saved score, then restore network and observe catch-up.
- Phone widths, keyboard navigation, modal focus, visible errors and screen-reader labels.

For the optional two-replica check, use a dedicated test database/Redis and `TEST_DATABASE_URL=... TEST_REDIS_URL=... npm test` before scaling production. The suite conditionally starts two hubs and verifies cross-replica chat and delivery transport. Obtain approval for the additional production replica before paying for it. Scale back after validation if one replica meets the demo load.

## Staying online through 31 January 2027

A repository cannot guarantee uptime by itself. The following operational work is required after deployment:

- Keep billing funded and the active host running; use the configured container restart policy and healthcheck.
- Configure an uptime monitor at a suitable interval for `/api/health` and `/api/readiness`, plus the `npm run check:live` stale-sequence check on your approved monitoring host. A healthy HTTP process alone does not establish a healthy simulator.
- Monitor PostgreSQL storage, connections, backup status; Redis availability; application restarts and memory; Gemini error/quota metrics and spend.
- Set provider and hosting budget alerts. Avoid per-fan commentary generation: it is produced once per ball and shared.
- Check the public link daily and after any deploy. Retain a known-good image/commit for rollback.
- Test a database restore into a separate environment and document the recovery process. Do not delete historical ball data needed for reconnect replay.
- Make genuine follow-up commits as issues are found. No fabricated multi-day history.

The AWS live URL is active as documented above. Continuous monitoring, scheduled external checks, backup recovery and a funded hosting period still require the owner's ongoing operational oversight.

## Rollback and incidents

**Bad application deploy:** redeploy the last passing image/commit. Migrations so far only add tables and indexes and the authoritative score remains in PostgreSQL. Back up before future destructive schema changes.

**AI outage:** score delivery continues. Persisted jobs retry automatically, with expiring leases for crash recovery and a maximum of five attempts. Admin diagnostics show pending/running/failed counts and shared budget use. After fixing a sustained outage, an operator can deliberately requeue failed jobs in a controlled batch; do not clear the shared budget automatically. Commentary/summary use stored-data fallbacks. Supported Ask queries use deterministic grounding; chat fails closed with 503 until moderation recovers. Check quota/key/model/provider status. Never route unmoderated production chat around this failure.

**Redis outage:** scores continue on every replica through PostgreSQL recovery polling. Reads, sign-in and chat continue with per-process rate limits, and each process may make up to `AI_REDIS_OUTAGE_ALLOWANCE` AI requests. Chat reaches other replicas once Redis returns. Restore Redis and verify cross-replica traffic. The simulator never waits on Redis publish acknowledgments.

**PostgreSQL outage:** healthcheck returns 503; simulator ticks fail safely without creating unpersisted events. Restore database service, verify latest sequence and let the timer resume. Reconnecting clients replay stored deliveries.

**Slow-client burst:** replay waits for each socket to drain. Investigate process resources/reconnect load before increasing limits.

## Requeueing AI failures after an incident

Use an approved administrative PostgreSQL session after confirming provider health and remaining budget. This transaction requeues at most 100 failed jobs for the demo; the worker resumes them automatically. It never changes ball sequences or score state.

```sql
WITH retry AS (
  SELECT match_id, seq, kind FROM ai_jobs
  WHERE status = 'failed' AND match_id = 'demo'
  ORDER BY seq DESC LIMIT 100 FOR UPDATE SKIP LOCKED
)
UPDATE ai_jobs j SET status = 'pending', attempts = 0,
  available_at = 0, lease_until = 0, owner = NULL
FROM retry r WHERE j.match_id = r.match_id AND j.seq = r.seq AND j.kind = r.kind;
```

Review `/api/admin/diagnostics` between batches. The daily API budget remains in Redis across app restarts and is shared by replicas; it resets on the next UTC day. A local preview without Redis reports its weaker process-local scope explicitly.

## Production-hardening milestone evidence

Public repository: [navadeep-17/Krikbuzz](https://github.com/navadeep-17/Krikbuzz).
Verified GitHub Actions [run 50803656844](https://github.com/navadeep-17/Krikbuzz/actions/runs/50803656844) for commit `58c19a0a3ad7323cd6f8f78604efea69e20fd333`: both jobs succeeded. The test job log records 25 passing tests; the Compose smoke log records 50 clients, 10 reconnects, every ball received, five deliveries per fan and 5 ms maximum/p95 live latency. This supersedes earlier notes that these checks had not run. Those earlier load metrics excluded server-marked replay and are not evidence for the newly strengthened latency rule.

New local verification: 32 backend tests and four Playwright desktop/mobile scenarios passed during implementation. Browser coverage includes signup/logout, predictions, chat moderation, actual socket closure/replay and offline reload. The new CI includes a 120-second load run, Compose application/Redis fault recovery and browser artifacts. These new CI jobs have not yet been run on GitHub; do not confuse them with the successful previous run.

See [storage analysis](docs/STORAGE.md), [security review](docs/SECURITY.md) and [provider/deployment verification checklist](docs/VERIFICATION.md). At that milestone, real Gemini integration and Railway rollout remained pending. See the current AWS deployment and TEST_LOG.md for subsequent results.

## Release preparation update

All jobs in [run 50848073014](https://github.com/navadeep-17/Krikbuzz/actions/runs/50848073014) succeeded, including extended load and Docker Redis/application recovery. This supersedes the pending-CI statement above for commit ac6a237. See [release instructions](docs/RELEASE.md) for genuine Gemini setup, Railway resource/storage estimates, monitoring through January 31, 2027, and remaining manual acceptance. At that historical Railway milestone, no paid resources had been provisioned.
