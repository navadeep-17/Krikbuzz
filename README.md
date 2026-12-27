# Krikbuzz Live

A live cricket match centre. A simulated India v Australia T20 runs around the clock; fans follow it ball by ball, predict what the next over will go for, chat, and ask questions that are answered from the scorebook.

![Match centre on a desktop](docs/screenshots/after-desktop.png)

| Score on a phone                           | Predict                                              | Ask the match                                |
| ------------------------------------------ | ---------------------------------------------------- | -------------------------------------------- |
| ![Score](docs/screenshots/after-phone.png) | ![Predict](docs/screenshots/after-phone-predict.png) | ![Ask](docs/screenshots/after-phone-ask.png) |

The match is simulated and the site says so on the board, in the footer and in every alert. Player names are real; every ball, score and result is generated.

> **Live demo:** https://krikbuzz-13-202-116-101.sslip.io — deployed on AWS EC2 on 27 December 2026. The public HTTPS health check and advancing live score were verified. See [the test log](TEST_LOG.md) and [remaining checks](#not-verified-yet).

## What it does

- **Live score:** a ball every 2.5 seconds, forever. Two-innings T20 matches with targets, results, extras, free hits, bowling quotas and dismissals. Sequence numbers never reset.
- **Replay:** a phone that drops off gets every missed ball, in order, exactly once, before live play resumes.
- **Commentary, scorecard, analysis:** filters and history paging; full batting and bowling cards, fall of wickets, partnerships; runs per over and innings comparison charts for the last six innings.
- **Predictions:** call the next over as 0–5, 6–10 or 11+. Locked by its first ball. 10 points for the right range, 3 for the one next to it. Live leaderboard with shared ranks for ties.
- **Fan chat:** AI moderated in English, Hindi, Hinglish and Telugu, five messages per ten seconds.
- **Ask the match:** typed or spoken questions with follow-ups. The model only decides _what to look up_; code reads the number from the database, or says it does not have it.
- **Installable and offline:** the last score, recent balls and scorecard open without a connection, with the time they were saved.
- **Wicket alerts:** real Web Push that arrives with the app closed, for this match or every match.

## Run it

With Docker (Compose 2.24+):

```sh
cp .env.example .env      # add GEMINI_API_KEY to use real AI
docker compose up --build
```

Then open http://localhost:3000. `docker compose stop` keeps your data; `down -v` deletes it.

Without Docker, using Node 24+ and your own PostgreSQL and Redis:

```sh
npm ci && npm run build
cp .env.example .env      # set DATABASE_URL and REDIS_URL
npm start
```

For a quick look with neither, `npm run preview:local` uses an embedded PostgreSQL and no Redis. For client work, run `npm run dev` and `npm run client` and open port 5173.

Without an AI key, local development uses factual templates and a word-list chat filter, both labelled as such. Production refuses to start without an AI key and Redis.

### Test accounts

`SEED_DEMO_USERS=true` creates these locally. They are never created in production.

| Role  | Email                  | Password            |
| ----- | ---------------------- | ------------------- |
| Fan   | `fan@krikbuzz.local`   | `CricketFan!2026`   |
| Admin | `admin@krikbuzz.local` | `CricketAdmin!2026` |

For the hosted demo, open the live link and sign up with a new fan account. The local test credentials above are not enabled on the host. No public admin account is provided.

In production set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters) for the first start only. Signing up always creates a fan, whatever role the request asks for.

## Stack

React 19 and Vite, Node 24, Express 5, `ws`, PostgreSQL, Redis, Gemini (or any OpenAI-compatible provider), Playwright, Docker. One service serves the client, API and WebSocket from one origin.

```
shared/    rules used by both sides: innings end, prediction window, innings analysis
server/    app.js wires it together; routes/ is HTTP; engine.js bowls; hub.js fans out;
           ask.js + intents.js answer; commentary.js + ai.js write; push.js alerts
src/       App.jsx, components/, hooks/ (useLive.js owns the socket and the cursor)
public/    service worker, manifest, icons, font
tests/     node tests, tests/browser for Playwright, tests/load.js
```

[ARCHITECTURE.md](ARCHITECTURE.md) explains how it holds together.

## API

JSON everywhere. Errors are `{ "error": "..." }`. Send `Authorization: Bearer <token>` where a token is needed.

| Method | Path                             | Token | Notes                                                                     |
| ------ | -------------------------------- | ----- | ------------------------------------------------------------------------- |
| GET    | `/api/health`                    |       | `{ "status": "ok" }`                                                      |
| POST   | `/api/auth/signup`               |       | `{email,password,name}` → `{token,user}`                                  |
| POST   | `/api/auth/login`                |       | `{email,password}` → `{token,user}`                                       |
| GET    | `/api/matches`                   |       | `{matches:[...]}`                                                         |
| GET    | `/api/matches/:id/balls?since=N` |       | `{balls:[...]}`, every ball after `N`, ascending                          |
| WS     | `/ws?matchId=ID&since=N`         |       | `{type:"ball",seq,...}`, strictly increasing                              |
| POST   | `/api/matches/:id/predictions`   | fan   | `{innings,over,bucket}`; 409 if locked or already picked                  |
| GET    | `/api/matches/:id/leaderboard`   |       | Top 50                                                                    |
| POST   | `/api/matches/:id/chat`          | fan   | `{text}`; 422 abuse, 429 too fast, 503 if moderation is unavailable       |
| POST   | `/api/matches/:id/ask`           | fan   | `{question}` → `{answer,refused,source,asOfSeq,innings,plan,suggestions}` |
| POST   | `/api/matches/:id/simulate`      | admin | Bowls one extra ball                                                      |

Also available: `GET /api/matches/:id` (add `?recent=1` for the last 60 balls), `/commentary?before&limit&filter`, `/innings/:n`, `/summaries`, `/chat`, `/predictions` (your own, with your rank), `/api/auth/me`, `/api/auth/logout`, `/api/push/key`, `POST` and `DELETE /api/matches/:id/push`, `/api/status`, `/api/readiness`, and `/api/admin/diagnostics` for admins.

Other socket messages are `connected`, `replay_complete`, `resync`, `commentary`, `chat`, `leaderboard` and `summary`. Only `ball` moves the cursor. `replay_complete` is sent once per connection, after the first catch-up. Ignore types you do not know.

## Configuration

[.env.example](.env.example) lists every variable. The ones that matter in production:

| Variable                        | Purpose                                                                   |
| ------------------------------- | ------------------------------------------------------------------------- |
| `DATABASE_URL`, `REDIS_URL`     | Required                                                                  |
| `GEMINI_API_KEY`                | Required for `AI_PROVIDER=gemini`; use `AI_API_KEY` for other providers   |
| `AI_MODEL`, `AI_FALLBACK_MODEL` | Default `gemini-3.5-flash-lite`; the fallback is used on a 403 or 404     |
| `AI_DAILY_REQUEST_LIMIT`        | Hard cap across all replicas, default 5,000. Commentary may use 70% of it |
| `PUBLIC_ORIGIN`                 | Your `https://` address; blocks sockets opened from other sites           |
| `VAPID_*`                       | Optional. A key pair is generated and stored if you leave them empty      |

## Tests

```sh
npm test                 # embedded PostgreSQL; add the two variables below for the real thing
npm run build && npm run verify:build
npm run test:browser     # desktop and phone, side by side
npm run test:load        # needs a running server; CLIENTS and DURATION_MS are optional
```

`TEST_DATABASE_URL` and `TEST_REDIS_URL` switch on real PostgreSQL and Redis, plus tests that run two server processes and cut each dependency. **Use a database you can throw away: the tests truncate its tables.** Results are in [TEST_LOG.md](TEST_LOG.md).

## Requirements

Implemented and tested locally unless the last column says otherwise.

| Requirement                 | How                                                                   | Still to verify                    |
| --------------------------- | --------------------------------------------------------------------- | ---------------------------------- |
| Auth and roles              | scrypt, revocable sessions stored as digests, roles set by the server |                                    |
| Live feed and data model    | One transaction per ball; laws checked over thousands of balls        |                                    |
| Realtime and replay         | Cursor per socket, database as the log, Redis as the fast path        | Latency over the public internet   |
| Predictions and leaderboard | Same row lock as the ball that closes the over, unique constraint     |                                    |
| Fan chat                    | Local screen, AI review, exact sliding limit                          | Production moderation quality      |
| AI commentary and Ask       | Placeholders and query plans; the model never supplies a number       | Real model quality, cost and quota |
| G1 two instances            | Two processes, one killed mid-match, fans moved across                | Two hosted replicas                |
| G2 innings report           | Exactly three stored facts, broadcast and kept                        | Hosted summary delivery            |
| Offline PWA                 | Versioned shell; API responses are never cached                       | Install on a physical phone        |
| Wicket push                 | Encrypted Web Push, sent at most once                                 | Delivery to a physical phone       |
| Voice Ask                   | Editable transcript, stop, read aloud, typed fallback                 | A real microphone                  |

## Not verified yet

- Sustained Gemini quota, cost and reliability under production traffic. The opt-in [Gemini check](docs/RELEASE.md#configure-genuine-gemini-locally) uses a separate local database.
- Sustained public-network latency, full authenticated feature acceptance on the hosted instance, and uptime through 31 January 2027. The initial public deployment is verified; [DEPLOYMENT.md](DEPLOYMENT.md) records its setup and ongoing checks.
- Push, voice and installation on physical devices. iPhones only allow push after adding the site to the Home Screen.
- Docker on the original development machine (its daemon was not running). CI and the AWS host both built and started the full stack.

Known limits: no email verification or password reset, the session token is in `localStorage`, and full history from `since=0` is a large download by design.

## How it was built

With AI coding assistance, described in [AI_USAGE.md](AI_USAGE.md). Answer the submission's authorship question accordingly. [INTERVIEW_PREP.md](INTERVIEW_PREP.md) covers the design questions.
