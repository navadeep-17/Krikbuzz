# AI usage log

## Development assistance — 21 December 2026

The project was implemented with an AI coding assistant from the supplied problem statement and the owner's additional architecture requirements. Assistance covered the API, cricket reducer, PostgreSQL/Redis coordination, React UI, AI adapter/guardrails, tests and documentation. The owner must review and understand the implementation and describe this assistance honestly in any submission or interview.

No real provider credentials were supplied during development. No live Gemini or Groq request has been claimed as tested. Automated provider tests use explicitly isolated mock HTTP responses; these mocks are not part of production code.

## Runtime AI integration

| Feature         | Data sent                                      | Model decision            | Grounding / failure behavior                                                                     |
| --------------- | ---------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------ |
| Commentary      | Delivery outcome and allowed phrase candidates | A validated phrase index  | Factual base sentence comes from the delivery; timeout/invalid index uses labeled template       |
| Ask the match   | Question and supported intent list             | One allowlisted intent    | Code computes fresh stored numbers; unsupported requests refused; outage matcher is conservative |
| Chat moderation | Message text                                   | Strict boolean allow/deny | Local abuse guard first; deny → 422; provider failure → 503 without insertion                    |
| Innings summary | Computed factual highlight candidates          | Three distinct indices    | Only supplied facts can appear; outage chooses first three candidates                            |

The primary provider is Gemini, configured server-side through environment variables. Groq, OpenRouter and compatible APIs can be substituted. Provider caching, finite timeouts, one transient retry, a short circuit breaker and bounded commentary concurrency reduce latency and cost. Commentary and summaries run after ball commit/broadcast.

## Verification record

- Provider request-format, cache, retry, circuit breaker and invalid-output tests: passed with automated mocks.
- Real Gemini key, real moderation decisions, model availability/quota and deployment behavior: pending credentials and approved deployment.
- No user account secrets, bearer tokens or password material are sent to the model.
- No invented users, chat conversations or prediction standings are seeded into the product.

## Follow-up reliability improvements — 21 December 2026

Further AI coding assistance added durable leased commentary/summary work, stale-owner protection, bounded job retries, single-flight requests, validated caches and a shared Redis daily request budget. Automated tests cover interrupted work, stale worker ownership, provider deadlines, invalid schemas, concurrency and budget exhaustion. Real model validation remains pending credentials. Development also added prediction cancellation/history, a shared prediction window, complete offline asset precaching, readiness diagnostics and reconnect load checks.

## Production engineering milestone

AI coding assistance implemented streamed replay, load-test latency classification, restart/fault test harnesses, stored-data analytics, bounded admission controls, retention and frontend module extraction. Playwright uses an explicitly test-only AI adapter. Public GitHub Actions evidence was retrieved from run 50803656844 and its logs rather than inferred. No real Gemini results or paid deployment outcomes are claimed.

## Release preparation

AI coding assistance corrected persisted-cursor reload recovery, added display-name moderation/public masking and a deterministic scope gate for Ask. Audits and CI status were checked with actual tool output. The genuine-Gemini acceptance runner is opt-in and has not been executed with a real key. Resource estimates are documented assumptions, not deployment measurements.

## 26 December 2026 review

Codex assisted with the mobile layout and navigation, offline history, WebSocket recovery, constrained commentary, regression tests and documentation. Commentary now offers the provider delivery-specific context such as the batter's figures or completed over total. A cached choice stores only the validated phrase index, and the application renders it against the current ball. Local checks used test adapters. No real provider calls were made during this review.
