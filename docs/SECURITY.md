# Security review

Reviewed authentication, roles, predictions, moderation, admission controls, replay and WebSockets for this milestone.

- Auth: salted scrypt, random bearer sessions stored as digests, seven-day expiry and server-side role lookup remain. Eight concurrent auth requests bound scrypt pressure. Signup ignores supplied role. Logout deletes its session. Tokens remain in localStorage: XSS remains a material risk; keep CSP and React text rendering intact. No password reset/email verification is implemented.
- Predictions: match-row locking serializes submissions against first delivery; uniqueness prevents duplicates. Set-based settlement and explicit cancellation retain atomicity. Existing concurrency tests cover these paths.
- Rate limiting: local fallback expires entries instead of clearing active counters on capacity. With Redis configured, its outage fails closed rather than allowing each replica a new local budget. Fixed-window limits may permit bursts at boundaries; accepted chat retains an exact PostgreSQL sliding limit. Proxy trust is one hop; validate Railway forwarding behavior before release. Shared NAT users can share IP quotas.
- Moderation: zero-width characters are removed and compatibility Unicode normalized before the local guard. Real AI moderation still decides other language/evasion cases. Posting requires literal boolean true. Production without a provider fails closed. Local guards are not claimed to detect every abusive expression; genuine provider red-team review remains required.
- Replay/reads: match reads have IP admission limits; full HTTP replay has separate admission and concurrency limits, bounded batches and transfer deadlines. Unauthenticated expensive reads are not unlimited.
- WebSockets: validate cursor/path length before DB access, cap concurrent handshakes at 64, cap per-process sockets and per-network-peer sockets, bound handshake duration and output buffers, yield between replay batches and close sockets that attempt writes. PUBLIC_ORIGIN optionally pins browser origins; native evaluator clients without Origin remain allowed. WS_MAX_PER_IP defaults to 200 and uses the network peer, not untrusted forwarded headers. Behind a shared proxy it may cap the entire service; choose an appropriate value and configure edge admission before deployment. No claim of DDoS resistance.
- AI: bounded concurrency, real-request daily budget, schema validation, leased jobs and grounded renderers remain. User-supplied names in questions resolve only to recorded roster names; unavailable statistics are refused.

Remaining release checks: real provider moderation across languages and obfuscations; TLS/proxy/origin settings; secret scanning of the public history; operational budgets/alerts; full-volume real PostgreSQL and Redis-outage execution. No credentials or paid resources were created during this review.

## Update, 26 December 2026

This supersedes the points above where they differ.

- Password hashing uses scrypt N=32768 with the cost stored in the hash; older hashes upgrade at the next login. Hashing is queued four at a time, so a burst waits instead of being refused.
- Each account allows ten login attempts a minute, besides the per-address limit. Response time does not reveal whether an account exists.
- If Redis is unavailable, limits are enforced per process. This is looser than before for the length of the outage and was chosen because refusing all reads and logins was the larger harm. The chat limit is in PostgreSQL and stays exact.
- `WS_MAX_PER_IP` (default 1,000) uses the visitor address from the host's proxy in production. Set `TRUST_PROXY=false` if the app is exposed directly, or that header could be forged.
- The content policy no longer allows inline styles. The microphone is allowed for this origin only.
- Push endpoints must be HTTPS on a known browser push service, which prevents requests to internal addresses. An endpoint works as its own credential.
- Signing out can end every session with `{ "everywhere": true }`.
- Still missing: email verification, password reset and an HttpOnly cookie session.
