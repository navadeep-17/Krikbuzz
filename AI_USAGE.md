# AI usage log

## Development assistance — 21 December 2026

The project was implemented with an AI coding assistant from the supplied problem statement and the owner's additional architecture requirements. Assistance covered the API, cricket reducer, PostgreSQL/Redis coordination, React UI, AI adapter/guardrails, tests and documentation. The owner must review and understand the implementation and describe this assistance honestly in any submission or interview.

The initial development checks ran without provider credentials. See the verification record below for subsequent Gemini checks. Automated provider tests use explicitly isolated mock HTTP responses; these mocks are not part of production code.

## Runtime AI integration

| Feature                  | Data sent                                                                    | Model output                   | Grounding and failure behaviour                                                                    |
| ------------------------ | ---------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| Commentary               | A description of the situation and the allowed placeholders. No player names | Sentences with placeholders    | Digits, names and unsupported claims rejected; code fills the facts; labelled templates on failure |
| Ask the match            | The question, supported lookups and the two squads                           | A query plan                   | Plan checked against the question's own words; code computes the answer or refuses                 |
| Chat and name moderation | The text only                                                                | Allow or deny, with a category | Local screen first; an outage posts nothing                                                        |
| Innings report           | Computed facts                                                               | Three positions in the list    | Only those facts can appear; first three used on failure                                           |

The primary provider is Gemini, configured server-side through environment variables. Groq, OpenRouter and compatible APIs can be substituted. Provider caching, finite timeouts, one transient retry, a short circuit breaker and bounded commentary concurrency reduce latency and cost. Commentary and summaries run after ball commit/broadcast.

## Verification record

- Provider request-format, cache, retry, circuit breaker and invalid-output tests: passed with automated mocks.
- The 27 December local acceptance run used Gemini with synthetic inputs. [TEST_LOG.md](TEST_LOG.md) records the results. Production quota and deployed behavior remain unverified.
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

## 26 December 2026: match centre rebuild

Claude Code (Claude Opus 5.6) carried out this pass from the owner's written brief: the interface redesign, two-innings match engine, reworked hub, push alerts, commentary and Ask pipelines, tests and documentation. A separate AI agent then reviewed the change as an evaluator would; its findings are in TEST_LOG.md.

The typeface is Archivo (SIL Open Font License, licence included). The crests, ball mark and icons are original drawings.

No real Gemini request was made. Automated tests use stand-in providers that production code never loads. The current model name and prices came from Google's public documentation and need confirming in the owner's account.

Submitted work should be described as built with AI coding assistance.

## Match centre integration — 26 December 2026

Claude assisted with the match centre redesign and backend updates in the fork. Codex reviewed the integration, removed the browser replay cutoff, restricted model-proposed lookups to supported wording and added regression coverage for long offline gaps and misclassified questions. These tests use isolated model adapters.
